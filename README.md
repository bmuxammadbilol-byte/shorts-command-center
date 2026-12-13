# Shorts command center

A phone-friendly planner for a 30-day YouTube Shorts sprint: **90 Top 5 ranking Shorts, 3 a day, from 25 Dec 2026 to 23 Jan 2027**.

Live app: https://claude.ai/artifact/LkkeKXH7HTYiSc77sm3MVW

## What it does

- **Today**: shows the day's 3 Shorts. Each one moves through the stages Idea → Script → Clips → Edited → Posted. Before the sprint starts, it shows a countdown and lets you work ahead on Day 1.
- **Calendar**: all 30 days with 3 color-coded slots each. Tap a slot to edit its ranking topic, title, hook line, the #5 to #1 items with their on-screen labels, and notes. **Copy brief** copies the whole video plan as text.
- **Idea bank**: ranking topics waiting for a slot. Use **Next empty slot** or **Choose slot**, or on a computer drag an idea onto an empty calendar slot. A slot can be sent back to the bank.
- **Header**: shows Shorts posted out of 90, the streak of days with all 3 posted, and how many Shorts are edited and ready. Marking a Short as posted sets off confetti.

## How it's built

- One self-contained file, `index.html`, with plain HTML, CSS and JavaScript. It has no build step.
- It runs as a Claude artifact and saves data with the artifact `db` capability (`claude.use("db")`). Outside Claude the page still renders, but saving is off.

### Data model

| Collection | Doc id | Fields |
|---|---|---|
| `videos` | `dNN-S` (day 01–30, slot 1–3) | `day`, `slot`, `date`, `stage` (0 Idea … 4 Posted), `topic`, `title`, `hook`, `items` (5 × `{name, label}`, index 0 = #1), `notes`, `ideaId?`, `postedAt?`, `updatedAt` |
| `ideas` | any id | `topic`, `hook`, `tag`, `title?`, `items?`, `createdAt`, `usedIn?` (slot id) |

A missing `videos` doc means the slot is empty.

## Updating the live app

Edit `index.html`, then republish it to the artifact (slug `9ff9834b-ad05-48d9-b384-c39fb67e4715`). Saved data lives in the artifact's database, separate from the page, so republishing keeps everything you've entered.
