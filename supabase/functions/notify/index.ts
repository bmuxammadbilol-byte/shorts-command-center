// Supabase Edge Function "notify": sends Web Push reminders for the Shorts sprint.
// Runs every 5 minutes from pg_cron (see ../../push.sql). Only secret to set: GOOGLE_CLIENT_SECRET.
// The cron password and the push (VAPID) keys live in public.app_config; the keys are made on first use.
// Turn OFF "Verify JWT" for this function: it checks the cron password or the signed-in user itself.
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2.119.2";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const sb = createClient(URL_, KEY, { auth: { persistSession: false } });
const GOOGLE_ID = Deno.env.get("GOOGLE_CLIENT_ID") || "363613974903-k6a5tvmtj14f6167nohv6fc8aa71o9fe.apps.googleusercontent.com";

async function conf(key: string) {
  const { data } = await sb.from("app_config").select("value").eq("key", key).maybeSingle();
  return data?.value as string | undefined;
}
let vapidPub = "";
async function vapid() {
  if (vapidPub) return vapidPub;
  let pub = await conf("vapid_public"), priv = await conf("vapid_private");
  if (!pub || !priv) {
    const k = webpush.generateVAPIDKeys();
    await sb.from("app_config").upsert([{ key: "vapid_public", value: k.publicKey }, { key: "vapid_private", value: k.privateKey }], { onConflict: "key", ignoreDuplicates: true });
    pub = await conf("vapid_public"); priv = await conf("vapid_private");
  }
  webpush.setVapidDetails("https://bmuxammadbilol-byte.github.io/shorts-command-center/", pub!, priv!);
  return (vapidPub = pub!);
}

const DAYS = 40; // 23 Dec 2026 to 31 Jan 2027
// Day 1: 3 Shorts on Your Dude Ranks. From Day 2: 4 a day, slots 1 and 3 Ranks, 2 and 4 Reacts (v.channel overrides).
const slotsOf = (d: number) => d === 1 ? [1, 2, 3] : [1, 2, 3, 4];
const CH: Record<string, string> = { ranks: "Ranks", reacts: "Reacts" };
const chOf = (v: any, d: number, s: number) => CH[v?.channel] ? v.channel : (d === 1 || s % 2 ? "ranks" : "reacts");
const TZ = 3; // Istanbul, UTC+3
const STAGES = ["Idea", "Script", "Clips", "Edited", "Posted"];
const pad = (n: number) => String(n).padStart(2, "0");
const sid = (d: number, s: number) => `d${pad(d)}-${s}`;
const hhmm = (t: number) => { const x = new Date(t + TZ * 36e5); return `${pad(x.getUTCHours())}:${pad(x.getUTCMinutes())}`; };
function sched(day: number, slot: number, st: any) {
  const h = ((((+st.start || 0) + day * (+st.shift || 0) + (slot - 1) * (day === 1 ? 8 : 6)) % 24) + 24) % 24;
  return Date.UTC(2026, 11, 22 + day, h - TZ, 0, 0);
}
const dayStart = (day: number) => Date.UTC(2026, 11, 22 + day, -TZ, 0, 0); // 00:00 Istanbul
const WINDOW = 15 * 60e3;

type Msg = { key: string; title: string; body: string; url?: string; tag?: string };

// AKI sleeps 01:00 to 09:00 Istanbul: nothing is sent then, and Shorts timed inside it get one reminder at 22:00 the evening before.
const istH = (t: number) => new Date(t + TZ * 36e5).getUTCHours();
const quiet = (t: number) => { const h = istH(t); return h >= 1 && h < 9; };
const istMidnight = (t: number) => Math.floor((t + TZ * 36e5) / 864e5) * 864e5 - TZ * 36e5;

function plan(rows: { id: string; data: any }[], now: number): Msg[] {
  const V: Record<string, any> = {};
  for (const r of rows) V[r.id] = r.data;
  const st = V.settings || { start: 0, shift: 1 };
  const out: Msg[] = [];
  if (quiet(now)) return out;
  const due = (t: number) => now >= t && now - t < WINDOW;
  const nights: Record<number, string[]> = {}; // evening (22:00) time -> lines
  for (let d = 1; d <= DAYS; d++) {
    // Morning summary at 09:00 Istanbul
    const am = dayStart(d) + 9 * 36e5;
    if (due(am)) {
      let posted = 0, ready = 0, todo = 0; const times: string[] = [];
      for (const s of slotsOf(d)) {
        const v = V[sid(d, s)]; const t = v?.publishAt ? Date.parse(v.publishAt) : sched(d, s, st);
        times.push(hhmm(t));
        const stage = v && (v.topic || v.title) ? (v.stage | 0) : -1;
        if (stage === 4 || v?.yt?.id) posted++; else if (stage === 3 || v?.final) ready++; else todo++;
      }
      out.push({ key: `am:${d}`, title: `Day ${d} of ${DAYS}`, tag: `am-${d}`,
        body: `Today's Shorts go out at ${times.join(", ")}. ${posted} posted, ${ready} ready, ${todo} still to finish.`, url: "./#today" });
    }
    for (const s of slotsOf(d)) {
      const id = sid(d, s), v = V[id];
      const t = v?.publishAt ? Date.parse(v.publishAt) : sched(d, s, st);
      const ch = CH[chOf(v, d, s)];
      const name = v?.title || v?.topic || `Day ${d}, Short ${s}`;
      const stage = v && (v.topic || v.title) ? (v.stage | 0) : -1;
      const done = stage === 4 || !!v?.yt?.id, ready = stage === 3 || !!v?.final;
      if (done) continue;
      if (quiet(t)) {
        const eve = istMidnight(t) - 2 * 36e5;
        (nights[eve] = nights[eve] || []).push(`${hhmm(t)} ${ch}: ${ready ? `"${name}"` : `${name} (not finished yet)`}`);
        continue;
      }
      if (due(t - 60 * 60e3) && !ready) {
        const body = stage < 0 ? `${name} posts at ${hhmm(t)} and isn't planned yet.`
          : `"${name}" posts at ${hhmm(t)} and is still at ${STAGES[stage]}. Time to finish it!`;
        out.push({ key: `rem:${id}`, title: `1 hour to go (${ch})`, body, url: `./#post=${id}`, tag: `rem-${id}` });
      }
      if (due(t)) {
        out.push({ key: `post:${id}`, title: `Time to post on Your Dude ${ch}`, tag: `post-${id}`, url: `./#post=${id}`,
          body: ready ? `"${name}" is due now. Tap for the video, title and description, then post it in the YouTube app.`
            : `${name} was due at ${hhmm(t)} but isn't finished. Tap to open it.` });
      }
    }
  }
  for (const [eve, lines] of Object.entries(nights)) {
    if (!due(+eve)) continue;
    out.push({ key: `night:${eve}`, title: `Schedule tonight's ${lines.length > 1 ? lines.length + " Shorts" : "Short"} before bed`, tag: `night-${eve}`, url: "./#today",
      body: `You'll be asleep when ${lines.length > 1 ? "these go" : "this goes"} out. In the YouTube app, upload and set Visibility → Schedule: ${lines.join("; ")}.` });
  }
  return out;
}

// Fresh YouTube access for an owner from the stored long-lived key
async function ytAccess(owner: string) {
  const { data: tok } = await sb.from("google_tokens").select("refresh_token,last").eq("owner", owner).eq("kind", "yt").maybeSingle();
  if (!tok) return null;
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: GOOGLE_ID, client_secret: Deno.env.get("GOOGLE_CLIENT_SECRET")!, refresh_token: tok.refresh_token, grant_type: "refresh_token" }) });
  const t = (await r.json()).access_token; if (!t) return null;
  return { H: { Authorization: "Bearer " + t }, last: (tok.last || {}) as any };
}
const saveLast = (owner: string, last: any) => sb.from("google_tokens").update({ last }).eq("owner", owner).eq("kind", "yt");

// New subscribers: checked once an hour, one note per rise (no spam)
const MILESTONES = [10, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 25000, 50000, 100000, 250000, 500000, 1000000];
async function subsMsg(owner: string, now: number): Promise<Msg | null> {
  if (now % 36e5 >= WINDOW) return null;
  const a = await ytAccess(owner); if (!a) return null;
  const ch = await (await fetch("https://www.googleapis.com/youtube/v3/channels?part=statistics&mine=true", { headers: a.H })).json();
  const cs = ch.items?.[0]?.statistics; if (!cs || cs.hiddenSubscriberCount) return null;
  const subs = +cs.subscriberCount || 0, seen = a.last.subsSeen;
  if (seen !== subs) await saveLast(owner, { ...a.last, subsSeen: subs });
  if (seen == null || subs <= seen) return null;
  const gain = subs - seen, ms = MILESTONES.filter(m => seen < m && subs >= m).pop();
  const title = ms ? `${ms.toLocaleString("en")} subscribers!` : `+${gain.toLocaleString("en")} new subscriber${gain === 1 ? "" : "s"}`;
  return { key: `subs:${subs}`, title, body: `You now have ${subs.toLocaleString("en")} subscribers.`, url: "./#stats", tag: "subs" };
}

// Evening stats summary at 21:00 Istanbul, using the stored YouTube key
async function statsMsg(owner: string, rows: { id: string; data: any }[], now: number): Promise<Msg | null> {
  const today = Math.floor((now + TZ * 36e5) / 864e5); // Istanbul day number
  const at21 = today * 864e5 - TZ * 36e5 + 21 * 36e5;
  if (!(now >= at21 && now - at21 < WINDOW)) return null;
  const a = await ytAccess(owner); if (!a) return null;
  const H = a.H;
  const ch = await (await fetch("https://www.googleapis.com/youtube/v3/channels?part=statistics&mine=true", { headers: H })).json();
  const cs = ch.items?.[0]?.statistics || {};
  const ids = rows.filter(x => x.data?.yt?.id).map(x => x.data.yt.id);
  let total = 0, top: any = null;
  for (let i = 0; i < ids.length; i += 50) {
    const v = await (await fetch("https://www.googleapis.com/youtube/v3/videos?part=statistics,snippet&id=" + ids.slice(i, i + 50).join(","), { headers: H })).json();
    for (const it of v.items || []) { const n = +it.statistics.viewCount || 0; total += n; if (!top || n > top.n) top = { n, title: it.snippet.title }; }
  }
  const last = a.last;
  const subs = +cs.subscriberCount || 0, chViews = +cs.viewCount || 0;
  await saveLast(owner, { ...last, total, subs, chViews, at: now });
  const d = (a: number, b: number | undefined) => b == null ? "" : ` (${a - b >= 0 ? "+" : ""}${(a - b).toLocaleString("en")} today)`;
  const body = `Sprint Shorts: ${total.toLocaleString("en")} views${d(total, last.total)}. Subscribers: ${subs.toLocaleString("en")}${d(subs, last.subs)}.` + (top ? ` Top Short: "${top.title}" with ${top.n.toLocaleString("en")} views.` : "");
  return { key: `stats:${today}`, title: "Today's YouTube stats", body, url: "./#stats", tag: `stats-${today}` };
}

async function sendTo(owner: string, msgs: Msg[]) {
  if (!msgs.length) return 0;
  const { data: subs } = await sb.from("push_subs").select("endpoint,sub").eq("owner", owner);
  let n = 0;
  for (const m of msgs) {
    for (const s of subs || []) {
      try { await webpush.sendNotification(s.sub, JSON.stringify(m), { TTL: 3600, urgency: "high" }); n++; }
      catch (e: any) { if (e?.statusCode === 404 || e?.statusCode === 410) await sb.from("push_subs").delete().eq("endpoint", s.endpoint); }
    }
  }
  return n;
}

Deno.serve(async (req) => {
  const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info", "Content-Type": "application/json" };
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  let body: any = {}; try { body = await req.json(); } catch (_) {}

  const pub = await vapid();
  if (body.vapid) return new Response(JSON.stringify({ key: pub }), { headers: cors });

  // Test push for the signed-in user
  if (body.test) {
    const jwt = (req.headers.get("authorization") || "").replace(/^Bearer /i, "");
    const { data: u } = await sb.auth.getUser(jwt);
    if (!u?.user) return new Response(JSON.stringify({ error: "not signed in" }), { status: 401, headers: cors });
    const n = await sendTo(u.user.id, [{ key: "test", title: "Notifications are on", body: "You'll get posting reminders and your morning summary here. Nothing is sent from 01:00 to 09:00.", url: "./#today" }]);
    return new Response(JSON.stringify({ sent: n }), { headers: cors });
  }

  const cron = await conf("cron_secret");
  if (!cron || req.headers.get("x-cron-secret") !== cron) return new Response("forbidden", { status: 403, headers: cors });
  const now = Date.now();
  const { data: subs } = await sb.from("push_subs").select("owner");
  const owners = [...new Set((subs || []).map((s: any) => s.owner))];
  let sent = 0;
  for (const owner of owners) {
    const { data: rows } = await sb.from("videos").select("id,data").eq("owner", owner);
    const msgs = plan(rows || [], now);
    if (!quiet(now)) try { const sm = await subsMsg(owner, now); if (sm) msgs.push(sm); } catch (_) {}
    try { const sm = await statsMsg(owner, rows || [], now); if (sm) msgs.push(sm); } catch (_) {}
    if (!msgs.length) continue;
    const { data: done } = await sb.from("push_log").select("key").eq("owner", owner).in("key", msgs.map(m => m.key));
    const fresh = msgs.filter(m => !(done || []).some((x: any) => x.key === m.key));
    if (!fresh.length) continue;
    await sb.from("push_log").upsert(fresh.map(m => ({ owner, key: m.key })), { onConflict: "owner,key", ignoreDuplicates: true });
    sent += await sendTo(owner, fresh);
  }
  return new Response(JSON.stringify({ owners: owners.length, sent }), { headers: cors });
});
