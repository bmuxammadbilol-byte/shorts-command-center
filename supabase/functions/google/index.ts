// Supabase Edge Function "google": keeps a long-lived Google key (refresh token) for the signed-in user,
// so the app stays connected to YouTube and Drive after it's closed.
// Secret needed: GOOGLE_CLIENT_SECRET (GOOGLE_CLIENT_ID optional). Leave "Verify JWT" ON.
import { createClient } from "npm:@supabase/supabase-js@2.119.2";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const CID = Deno.env.get("GOOGLE_CLIENT_ID") || "363613974903-k6a5tvmtj14f6167nohv6fc8aa71o9fe.apps.googleusercontent.com", SECRET = Deno.env.get("GOOGLE_CLIENT_SECRET")!;
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info", "Content-Type": "application/json" };
const json = (o: unknown) => new Response(JSON.stringify(o), { headers: cors });

async function googleToken(params: Record<string, string>) {
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: CID, client_secret: SECRET, ...params }),
  });
  return await r.json();
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const jwt = (req.headers.get("authorization") || "").replace(/^Bearer /i, "");
  const { data: u } = await sb.auth.getUser(jwt);
  if (!u?.user) return json({ error: "not signed in" });
  const owner = u.user.id;
  let body: any = {}; try { body = await req.json(); } catch (_) {}
  const kind = body.kind === "drive" ? "drive" : "yt";

  if (body.action === "connect") {
    const j = await googleToken({ code: String(body.code || ""), redirect_uri: "postmessage", grant_type: "authorization_code" });
    if (j.error) return json({ error: j.error_description || j.error });
    if (j.refresh_token) {
      await sb.from("google_tokens").upsert({ owner, kind, refresh_token: j.refresh_token, updated_at: new Date().toISOString() }, { onConflict: "owner,kind" });
    }
    return json({ access_token: j.access_token, expires_in: j.expires_in, remembered: !!j.refresh_token });
  }

  if (body.action === "disconnect") {
    const { data: row } = await sb.from("google_tokens").select("refresh_token").eq("owner", owner).eq("kind", kind).maybeSingle();
    if (row) await fetch("https://oauth2.googleapis.com/revoke?token=" + encodeURIComponent(row.refresh_token), { method: "POST" });
    await sb.from("google_tokens").delete().eq("owner", owner).eq("kind", kind);
    return json({ ok: true });
  }

  // action "token": fresh access token from the stored refresh token
  const { data: row } = await sb.from("google_tokens").select("refresh_token").eq("owner", owner).eq("kind", kind).maybeSingle();
  if (!row) return json({ error: "none" });
  const j = await googleToken({ refresh_token: row.refresh_token, grant_type: "refresh_token" });
  if (j.error) {
    if (j.error === "invalid_grant") await sb.from("google_tokens").delete().eq("owner", owner).eq("kind", kind);
    return json({ error: "reconnect" });
  }
  return json({ access_token: j.access_token, expires_in: j.expires_in });
});
