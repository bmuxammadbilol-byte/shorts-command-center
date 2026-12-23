# Setup: Shorts command center website

This takes about 15 minutes, and everything is free. When you're done, the app runs at
**https://bmuxammadbilol-byte.github.io/shorts-command-center/** and syncs between your phone and computer.

## Part 1: Put the website online (GitHub, 2 min)

1. Open the repo on GitHub, then go to **Settings → General**. Scroll down to **Danger Zone**, click **Change visibility**, and choose **Public**. Free GitHub Pages only works with public repos. The repo contains no passwords or private data.
2. Go to **Settings → Pages**. Under **Build and deployment**, set **Source** to *Deploy from a branch*, choose **Branch** `main` and folder `/ (root)`, then click **Save**.
3. Wait about a minute and open https://bmuxammadbilol-byte.github.io/shorts-command-center/. The page will say saving isn't set up yet. Part 2 fixes that.

## Part 2: Sync with Supabase (free, 7 min)

1. Go to https://supabase.com, click **Start your project**, and sign in with GitHub.
2. Click **New project**. Pick any name (for example `shorts`), set a database password (you won't need it again), and choose a region near you, such as *Central EU (Frankfurt)*. Then click **Create**.
3. When the project is ready, open **SQL Editor → New query**. Paste everything from [`supabase/setup.sql`](supabase/setup.sql) and click **Run**. You should see "Success".
4. Go to **Authentication → Sign In / Providers → Email** and turn **off** "Confirm email", then save. This lets you sign in right away without a confirmation email.
5. Click **Connect**, or go to **Project Settings → API Keys**, and copy two things:
   - the **Project URL** (looks like `https://abcd1234.supabase.co`)
   - the **publishable key** (starts with `sb_publishable_`; older projects call it the `anon` key)
6. Put both into [`config.js`](config.js). You can edit the file on GitHub with the pencil icon, or send them to Claude and Claude will do it. The publishable key is meant to be public, so it's safe to share.
7. Open the website, enter your email and a password, and tap **Create account**. You're in.
8. Back in Supabase, go to **Authentication → Sign In / Providers** and turn **off** "Allow new users to sign up". Now nobody else can make an account on your app.

On your phone, open the site and use **Add to Home Screen** (Safari: Share button, Chrome: ⋮ menu). It will then open like an app.

## Part 3: Connect Google (Drive clips, YouTube uploads, Analytics, all free, about 8 min)

One Google Cloud project switches on three things in the app:
- **Upload clips**: sends raw clips straight into one Drive folder called *Shorts raw clips*. Files get auto-named like `Day 03 Short 2 - clip.mp4`.
- **Upload final video**: sends a finished Short to your YouTube channel, scheduled for that slot's posting time.
- **Analytics tab**: shows channel views, watch hours, subscribers, stats for each Short, and which posting hour works best.

1. Go to https://console.cloud.google.com and sign in with the Google account that owns your YouTube channel and Drive.
2. Open the project picker at the top, click **New project**, name it `Shorts command center`, and click **Create**. Then select that project.
3. Go to **APIs & Services → Library** and **Enable** each of these: **Google Drive API**, **YouTube Data API v3**, and **YouTube Analytics API**.
4. Go to **Google Auth Platform** (or **APIs & Services → OAuth consent screen**) and click **Get started**:
   - App name: `Shorts command center`. Support email: your email.
   - Audience: **External**.
   - Contact email: your email. Agree and click **Create**.
5. In **Audience → Test users**, click **Add users** and add your own Gmail address. Keep the app in "Testing".
6. In **Clients**, click **Create client**, choose **Web application**, and under **Authorized JavaScript origins** add `https://bmuxammadbilol-byte.github.io`. Click **Create**.
7. Copy the **Client ID** (ends in `.apps.googleusercontent.com`) and send it to Claude, or paste it into `config.js` as `googleClientId`.

The first time you tap **Connect Google**, Google warns that the app isn't verified. That's expected for your own private app: click **Continue** and allow access. Drive access is limited to files the app uploaded itself.

### YouTube's "locked private" rule (read this)

Google keeps every video uploaded by a new, unaudited API project **private**, even if it's scheduled to go public. To lift that, apply for Google's free YouTube API audit with the **YouTube API Services – Audit and Quota Extension form** (https://support.google.com/youtube/contact/yt_api_form). Describe the app as a personal tool that uploads and schedules your own channel's Shorts and shows your own analytics. Google doesn't say how long the review takes, so apply now.

Until the audit is approved:
- The app still uploads each Short with its title, description and scheduled time.
- After it uploads, tap **Open in YouTube Studio** on that Short and set the visibility or schedule there. It takes one tap per video.
- If Studio shows the video as locked, you can instead upload in the YouTube app and paste the link into that Short's **Paste a YouTube link** box. Analytics and the best-time chart work the same either way.

Limits: YouTube allows 100 uploads a day per project, and the sprint only needs 3.

### Posting schedule

By default the app staggers posts to find your best time. The sprint runs 23 Dec to 31 Jan (40 days, 159 Shorts). Day 1 posts 3 Shorts at 01:00, 09:00 and 17:00 (Istanbul time). From Day 2 there are 4 a day, 6 hours apart, alternating Your Dude Ranks and Your Dude Reacts (Day 2: 02:00 Ranks, 08:00 Reacts, 14:00 Ranks, 20:00 Reacts). Each day every time moves 1 hour later. After 8 days every hour of the day has been tried once, and the Analytics tab shows which hour gets the most views. You can change the start hour and daily shift at the bottom of the Calendar, or set any single Short's time in its YouTube section.

## Part 4: Stay connected + phone notifications (free, about 10 min)

Without this, Google forgets the YouTube connection whenever the app is closed.

1. Google Cloud → Google Auth Platform → **Audience** → **Publish app** → Confirm. (In "Testing" mode Google expires the connection every 7 days. Unverified is fine for your own use: when you connect, click *Advanced → Go to Shorts command center*.)
2. Google Cloud → **Clients** → your Web client → **Client secrets** → copy the newest secret.
3. Supabase → **SQL Editor** → New query → paste `supabase/push.sql` → Run. Nothing to edit; it makes its own cron password.
4. Supabase → **Edge Functions** → Deploy a new function → Via editor:
   - Name `google`, paste `supabase/functions/google/index.ts`, Deploy. Leave "Verify JWT" on.
   - Name `notify`, paste `supabase/functions/notify/index.ts`, Deploy. Then in its Details turn **Verify JWT off**.
5. Supabase → Edge Functions → **Secrets** → add `GOOGLE_CLIENT_SECRET` = the secret from step 2.
6. In the app: reload, tap **Connect YouTube** once more (it now stays connected), then Calendar → **Phone notifications** → Turn on → Send a test.
   On iPhone, open the app from the Home Screen icon first (iOS 16.4+).

If Connect YouTube still asks every time: remove the app at myaccount.google.com/permissions, then connect again so Google gives a long-lived key.
