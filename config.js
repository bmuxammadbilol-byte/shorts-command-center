// Paste your Supabase project's URL and publishable (anon) key here.
// Find both in Supabase: Project Settings → API (or the "Connect" button).
// The publishable key is safe to put on a public website: row level security
// in supabase/setup.sql makes sure each signed-in user only sees their own data.
window.SHORTS_CONFIG = {
  supabaseUrl: "https://vxvuvodxcxjlescxhfgq.supabase.co",
  supabaseKey: "sb_publishable_nuTg18vGJSX55pyKC1hlcQ_Xq9R08JZ"
};

// Optional: lets you upload clips straight to one Google Drive folder from the app.
// Paste your Google OAuth Client ID here (see SETUP.md, part 3). Leave as is to skip.
window.SHORTS_CONFIG.googleClientId = "363613974903-k6a5tvmtj14f6167nohv6fc8aa71o9fe.apps.googleusercontent.com";
window.SHORTS_CONFIG.driveFolderName = "Shorts raw clips";

// Public key for push notifications (safe to share; the private key lives only in Supabase).
window.SHORTS_CONFIG.vapidPublicKey = "BJxWYxFF1YCy44sA8LRpV1gWs7qCsiEykNfKlxw_drOriOclU-BKPwOAPvNQZbu_FXEijDSKTAWlCBmdR_FaDWA";
