// Supabase Edge Function "notify": sends Web Push reminders for the Shorts sprint.
// Runs every 5 minutes from pg_cron (see ../../push.sql). Secrets needed on the function:
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, CRON_SECRET
// Turn OFF "Verify JWT" for this function: it checks CRON_SECRET or the signed-in user itself.
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2.119.2";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const sb = createClient(URL_, KEY, { auth: { persistSession: false } });
webpush.setVapidDetails("https://bmuxammadbilol-byte.github.io/shorts-command-center/",
  Deno.env.get("VAPID_PUBLIC_KEY")!, Deno.env.get("VAPID_PRIVATE_KEY")!);

const TZ = 3; // Istanbul, UTC+3
const STAGES = ["Idea", "Script", "Clips", "Edited", "Posted"];
const pad = (n: number) => String(n).padStart(2, "0");
const sid = (d: number, s: number) => `d${pad(d)}-${s}`;
const hhmm = (t: number) => { const x = new Date(t + TZ * 36e5); return `${pad(x.getUTCHours())}:${pad(x.getUTCMinutes())}`; };
function sched(day: number, slot: number, st: any) {
  const h = ((((+st.start || 0) + (day - 1) * (+st.shift || 0) + (slot - 1) * 8) % 24) + 24) % 24;
  return Date.UTC(2026, 11, 24 + day, h - TZ, 0, 0);
}
const dayStart = (day: number) => Date.UTC(2026, 11, 24 + day, -TZ, 0, 0); // 00:00 Istanbul
const WINDOW = 15 * 60e3;

type Msg = { key: string; title: string; body: string; url?: string; tag?: string };

function plan(rows: { id: string; data: any }[], now: number): Msg[] {
  const V: Record<string, any> = {};
  for (const r of rows) V[r.id] = r.data;
  const st = V.settings || { start: 0, shift: 1 };
  const out: Msg[] = [];
  const due = (t: number) => now >= t && now - t < WINDOW;
  for (let d = 1; d <= 30; d++) {
    // Morning summary at 09:00 Istanbul
    const am = dayStart(d) + 9 * 36e5;
    if (due(am)) {
      let posted = 0, ready = 0, todo = 0; const times: string[] = [];
      for (let s = 1; s <= 3; s++) {
        const v = V[sid(d, s)]; const t = v?.publishAt ? Date.parse(v.publishAt) : sched(d, s, st);
        times.push(hhmm(t));
        const stage = v && (v.topic || v.title) ? (v.stage | 0) : -1;
        if (stage === 4) posted++; else if (stage === 3 || v?.yt?.id) ready++; else todo++;
      }
      out.push({ key: `am:${d}`, title: `Day ${d} of 30`, tag: `am-${d}`,
        body: `Today's Shorts go out at ${times.join(", ")}. ${posted} posted, ${ready} ready, ${todo} still to finish.`, url: "./#today" });
    }
    for (let s = 1; s <= 3; s++) {
      const id = sid(d, s), v = V[id];
      const t = v?.publishAt ? Date.parse(v.publishAt) : sched(d, s, st);
      const name = v?.title || v?.topic || `Short ${s}`;
      const stage = v && (v.topic || v.title) ? (v.stage | 0) : -1;
      if (due(t - 60 * 60e3) && !v?.yt?.id && stage < 4) {
        const body = stage < 0 ? `Day ${d}, Short ${s} posts at ${hhmm(t)} and isn't planned yet.`
          : stage < 3 ? `"${name}" posts at ${hhmm(t)} and is still at ${STAGES[stage]}. Time to finish it!`
          : `"${name}" is edited. Upload it before ${hhmm(t)}.`;
        out.push({ key: `rem:${id}`, title: "1 hour to go", body, url: "./#today", tag: `rem-${id}` });
      }
      if (due(t) && v?.yt?.id) {
        out.push({ key: `live:${id}`, title: "Your Short is live", body: `"${name}" just went live. Go reply to the first comments!`,
          url: `https://www.youtube.com/shorts/${v.yt.id}`, tag: `live-${id}` });
      }
    }
  }
  return out;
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

  // Test push for the signed-in user
  if (body.test) {
    const jwt = (req.headers.get("authorization") || "").replace(/^Bearer /i, "");
    const { data: u } = await sb.auth.getUser(jwt);
    if (!u?.user) return new Response(JSON.stringify({ error: "not signed in" }), { status: 401, headers: cors });
    const n = await sendTo(u.user.id, [{ key: "test", title: "Notifications are on", body: "You'll get reminders, live alerts and your morning summary here.", url: "./#today" }]);
    return new Response(JSON.stringify({ sent: n }), { headers: cors });
  }

  if (req.headers.get("x-cron-secret") !== Deno.env.get("CRON_SECRET")) return new Response("forbidden", { status: 403, headers: cors });
  const now = Date.now();
  const { data: subs } = await sb.from("push_subs").select("owner");
  const owners = [...new Set((subs || []).map((s: any) => s.owner))];
  let sent = 0;
  for (const owner of owners) {
    const { data: rows } = await sb.from("videos").select("id,data").eq("owner", owner);
    const msgs = plan(rows || [], now);
    if (!msgs.length) continue;
    const { data: done } = await sb.from("push_log").select("key").eq("owner", owner).in("key", msgs.map(m => m.key));
    const fresh = msgs.filter(m => !(done || []).some((x: any) => x.key === m.key));
    if (!fresh.length) continue;
    await sb.from("push_log").upsert(fresh.map(m => ({ owner, key: m.key })), { onConflict: "owner,key", ignoreDuplicates: true });
    sent += await sendTo(owner, fresh);
  }
  return new Response(JSON.stringify({ owners: owners.length, sent }), { headers: cors });
});
