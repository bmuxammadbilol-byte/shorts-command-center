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

## Part 3 (optional): Upload clips to Google Drive from the app (free, 6 min)

Every Short in the app has a **Clips and raw videos** section. You can always paste links there. Once you finish this part, an **Upload clips** button also appears, and it sends files from your phone or computer straight into one Google Drive folder called *Shorts raw clips*. Uploads count against your free 15 GB of Google storage. Files are named like `Day 03 Short 2 - clip.mp4`, so there's one folder and no sorting by hand.

1. Go to https://console.cloud.google.com and sign in with the Google account whose Drive you want to use.
2. Create a project: open the project picker at the top, click **New project**, name it `Shorts command center`, and click **Create**. Then select that project.
3. Go to **APIs & Services → Library**, search for **Google Drive API**, and click **Enable**.
4. Go to **Google Auth Platform** (or **APIs & Services → OAuth consent screen**) and click **Get started**:
   - App name: `Shorts command center`. Support email: your email.
   - Audience: **External**.
   - Contact email: your email. Agree to the terms and click **Create**.
5. In **Audience**, under **Test users**, click **Add users** and add your own Gmail address.
6. In **Clients**, click **Create client**, choose application type **Web application**, and under **Authorized JavaScript origins** add `https://bmuxammadbilol-byte.github.io`. Then click **Create**.
7. Copy the **Client ID** (ends in `.apps.googleusercontent.com`) and put it in `config.js` as `googleClientId`, or send it to Claude.

The first time you upload, the app asks you to **Connect Google Drive**. Google will warn that the app isn't verified. That's expected for your own private app, so click **Continue**. The app can only see files it uploaded itself, never the rest of your Drive.
