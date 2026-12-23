# Shorts command center

A phone-friendly planner for a 40-day YouTube Shorts sprint: **159 funny Shorts on two channels (Your Dude Ranks, Your Dude Reacts): 3 on 23 Dec, then 4 a day (2 per channel), from 23 Dec 2026 to 31 Jan 2027**.

Website: https://bmuxammadbilol-byte.github.io/shorts-command-center/ (setup steps are in [SETUP.md](SETUP.md))

Claude version: https://claude.ai/artifact/LkkeKXH7HTYiSc77sm3MVW

## What it does

- **Today**: shows the day's 3 Shorts. Each one moves through the stages Idea → Script → Clips → Edited → Posted. Before the sprint starts, it shows a countdown and lets you work ahead on Day 1.
- **Calendar**: all 40 days with 3 color-coded slots each. Tap a slot to edit its ranking topic, title, hook line, the #5 to #1 items with their on-screen labels, and notes. **Copy brief** copies the whole video plan as text.
- **Clips**: each Short has a clips list. You can paste links, or on the website upload files straight to one Google Drive folder.
- **YouTube**: uploads the final video to your channel, scheduled on a rotating timetable (every 8 hours, 1 hour later each day, Istanbul time), or links a video you posted yourself.
- **Analytics**: shows 28-day channel stats, stats for each Short, and the best posting hour.
- **Header**: shows Shorts posted out of 123, the streak of days with all 3 posted, and how many Shorts are edited and ready. Marking a Short as posted sets off confetti.

## How it's built

- `index.html` holds the whole app in plain HTML, CSS and JavaScript, with no build step. `config.js` holds your Supabase and Google keys.
- **On the website** (GitHub Pages), saving uses [Supabase](https://supabase.com): email/password sign-in, a `videos` table protected by row level security (`supabase/setup.sql`), and realtime sync between devices. Optional clip uploads go to Google Drive through Google Identity Services with the `drive.file`, `youtube.upload`, `youtube.readonly` and `yt-analytics.readonly` scopes.
- **Inside Claude** (the artifact), the same file saves with the artifact `db` capability instead.

### Data model

One record per slot: id `dNN-S` (day 01–30, Short 1–3). Its data holds `day`, `slot`, `date`, `stage` (0 Idea … 4 Posted), `topic`, `title`, `hook`, `items` (5 × `{name, label}`, index 0 = #1), `clips` (`[{name, url, driveId?, size?}]`), `yt` (`{id, uploadedAt?, publishAt?}`), `publishAt` (custom time, ISO), `notes`, `postedAt?` and `updatedAt`. A missing record means the slot is empty. A record with id `settings` holds `{start, shift}` for the posting schedule.
