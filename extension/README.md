# Soma for Canvas

A Chrome extension (Manifest V3) that brings what the Canvas calendar feed
leaves out into Soma: assignment descriptions, points and group weights,
whether each one was handed in, current grades, and recent announcements —
and Gradescope, where much of that work is actually handed in.

## How it works

```
Canvas tab ── canvas.js ──▶ chrome.storage.local ──▶ bridge.js ── postMessage ──▶ Soma tab
 (student's own session,                               (on somastudy.app)          (saves under the
  same-site GETs to /api/v1)                                                        student's account)
```

- **canvas.js** runs on Canvas pages. When the student is on Canvas it reads
  `/api/v1/courses`, each course's `assignment_groups` and `assignments`
  (with the student's own submission), and the last 30 days of
  `announcements`, then stores one snapshot per Canvas site. On its own it
  syncs on a visit at most every 30 minutes; the popup's **Sync now** syncs
  immediately.
- **background.js** keeps it current without visits: every two hours while
  Chrome is open, and whenever the student opens Soma (if older than 20
  minutes), it re-reads each site they have synced before. The readers run in
  a hidden offscreen page (`offscreen.html`), since a service worker has no
  DOM. The popup can turn this off. Signed out of a site, it records "Sign in
  …" and keeps the last sync. It also turns the extension on for a school's
  own Canvas domain after the student allows it.
- **gradescope.js** runs on `www.gradescope.com`. Gradescope has no student
  API, so it reads the pages the student can open: the course list (newest
  term, student courses only) and each course's assignments table (name, due
  and late due dates, No Submission / Submitted / score). If no table can be
  read it keeps the last good sync instead of storing "nothing due". The app
  joins each Gradescope course to the Canvas course with the same department
  and number; a Canvas entry that links to Gradescope learns it was handed in,
  and Gradescope-only work is added, labelled "Gradescope".
- **webassign.js** runs on `www.webassign.net`. The class home page
  (`/v4cgi/student.pl`) carries the current assignments as JSON in
  `#js-student-myAssignmentsWrapper[data-assignments]` (id, name, due time in
  epoch seconds); each assignment's page gives its progress from the question
  parts (`td.points.questionGrade[id^="dashboard_box"]`, `td.submissions`).
  All parts answered is done, some is in progress. Past assignments are only
  ids there and aren't read. Checked against a real Emory PHYS 151 class.
- **due.js** decides what's due in the next 48 hours and not handed in, from
  all three sites, counting a Canvas entry and its Gradescope or WebAssign
  twin once (done on either clears both) and skipping Canvas work handed in
  on paper. The toolbar badge shows the count; `background.js` sends a
  notification a day before and three hours before each, and the popup lists
  them. Reminders and the badge each have a switch. Notifications are made
  in the browser; nothing about them leaves it.
- **What changed:** `common.js` compares each sync with the last one for that
  site (`diff`): new work (not already handed in), a moved due date, a grade
  posted, a new announcement. Nothing on a site's first sync. Changes ride on
  the snapshot (`changes`, 14 days, newest first), so Soma's Deadlines and
  AI get them through the normal bridge. `background.js` notifies each new
  change once, or one summary when a sync brings more than three; the popup
  lists the last week and has a switch.
- **common.js** is shared by the readers: when to sync and how a read is stored.
- **bridge.js** runs on Soma's pages and hands the snapshot to the app with
  `window.postMessage`. The app (`src/lib/canvasExtension.ts`) validates it
  (`src/lib/canvasDeepSync.ts`), saves it to `canvas_snapshots` under the
  signed-in student, and merges it into the feed's assignments, so Deadlines,
  the dashboard and the AI all see it.
- **popup** shows what synced, turns the extension on for a school whose
  Canvas isn't on `*.instructure.com` (it asks Chrome for that one site only),
  turns grade syncing off, and removes synced data.

- **On Canvas assignment pages** (2026-12-05), `panel.js` adds a card under the title and due date (with Next sitting from Soma's plan, and a fold):
  how long the work will take as a range (`estimator.js`, bundled from the
  app's `src/lib/estimator.ts` by `npm run build:extension-estimator`,
  learning from the student's finished, timed work),
  **Add to Soma** (a task linked by assignment id, `auto_schedule` on, so
  Soma plans sittings before it's due), and Soma's **Focus timer** (the same
  `active_timer` row the app uses; open Soma tabs follow it within five
  seconds; Stop saves to `timer_sessions` under the id the app would use).
  Signed out, it shows no estimate, only **Connect Soma**, which opens
  `somastudy.app/?ref=extension&extension=connect`.
- **Estimates across Canvas** (Stage 2, 2026-12-05), `chips.js`: a small
  time range beside each assignment on the Dashboard To Do sidebar, the List
  View (with each day's total), a course's Assignments page (with the next 7
  days' total) and the Calendar agenda / event details. Signed in only; the
  popup switch "Time estimates on Canvas lists" turns them off. The page is
  used only to find rows (assignment links) and where to put a chip; what an
  assignment is comes from Canvas's API (`canvas-meta.js`: one
  `assignment_groups?include[]=assignments&include[]=submission` read per
  course, cached 5 minutes, 3 courses at a time). The chips ask the
  background for many assignments at once (`soma_estimates`, at most 300,
  validated; the site always comes from the sending tab); the background reads
  the account's history once per 2 minutes and answers each with a range, the
  student's own set length, or "done". Content scripts never get history or a
  token. A chip opens its explanation by click, Enter or Space. Totals count
  each assignment once and only unfinished, dated work
  (`workloadTotal` / `isOutstanding` in `src/lib/estimator.ts`).
- **This week's workload** (Stage 3, 2026-12-06), `forecast-card.js` +
  `forecast-service.js`: one card above the Dashboard's course cards (or the
  List View): the next 7 days' work as a range, open study time, what can't be
  planned before it's due, and behind **Details** the assignments that may
  not fit, by course, and changes that could help (made in Soma, at
  `somastudy.app/insights#workload`). The forecast is the app's
  (`src/lib/forecast.ts`, bundled into `forecast.js` by
  `npm run build:extension-forecast`, run with the shared estimator and
  scheduler). The background reads the account's tasks, sittings, history,
  settings row and calendar (every page; a read past 20,000 rows is marked
  partial) plus the synced Canvas snapshots, keeps one answer per account
  for 2 minutes and drops it on Focus stop, Add, Canvas sync, settings change
  or sign-in/out; the card gets a small view (`soma_forecast`, Canvas tabs
  only, nothing in the message used). Viewing writes nothing. Popup switches
  "This week's workload on the Dashboard" and "Sunday workload heads-up": a
  Sunday-evening (from 6 PM local) notification about the coming Monday to
  Sunday, sent once per account and week (Stage 3.1: the record survives
  sign-out and sign-in; it's a hashed key per account + week + notice type
  with only when it was checked and whether one went out; another browser
  keeps its own), only when that week is over capacity or has deadline risk
  and every source read in full; generic text, opens Insights. Only while
  Chrome is running.
- **Stage 3.1 (2026-12-06):** study hours come from the settings row only,
  read with the app's `availabilityFrom` (scheduler bundle) in both
  `schedule.js` and the forecast; a failed read fails the plan instead of
  using Soma's default hours. The forecast prepares tasks the way the app's
  scheduler run does (`src/lib/planPrep.ts`): carried blocks, which tasks
  Soma plans, which Canvas assignments it would adopt. Calendar states:
  events, connected and empty, not connected (said, not treated as free),
  failed, stale (the last good read in this worker, up to 6 hours).
  `canvas.js` now keeps Canvas's `lock_at` (`lockAt`), so overdue work past
  its lock date counts as closed.
- **Its own Soma sign-in** (`soma-api.js`, background only): Connect in
  Soma's Settings (or arriving with `?extension=connect`) asks
  `/api/extension-session` for a one-time magic-link code for the signed-in
  account, never emailed; `bridge.js` hands it to the worker, which exchanges
  it with Supabase for a session of its own and refreshes it itself.
  Content scripts never see a token. Sign out is in Settings → Integrations.

What it never does: read or send a Canvas cookie, password or token, write
to Canvas or Gradescope, read a site the student hasn't synced themselves at
least once, or hand a Soma token to a web page.

## Try it locally

1. Run `canvas_snapshots_migration.sql` in the Supabase SQL editor. Without it
   the sync still works, but only in the browser that received it.
2. `npm run dev`, and sign in to Soma at http://localhost:5173.
3. Chrome → `chrome://extensions` → turn on **Developer mode** → **Load
   unpacked** → choose this `extension/` folder.
4. Open your Canvas in another tab. It syncs on load; or click the Soma icon →
   **Sync now**. Back in Soma, Deadlines shows submitted work as done, and
   Settings → Integrations shows "Canvas extension · synced …".

## Publishing to the Chrome Web Store

`npm run build:extension` makes the upload,
`dist-extension/soma-for-canvas-<version>.zip`: it takes the localhost and PR
preview addresses out of the bridge, checks the store's limits (name,
description length, version, https-only matches) and that every file the
extension names is in the build. `STORE_LISTING.md` has the listing text,
the permission justifications, the data-usage answers, notes for the
reviewer and a checklist; screenshots are in `store/`.

## Known limits

- The Gradescope reader is written against Gradescope's page structure
  (`#assignments-student-table`, `.submissionStatus`,
  `.submissionTimeChart--dueDate`) and tested on synthetic copies in
  `tests/fixtures/gradescope/`. Check it against a real course page before
  release; if Gradescope changes its markup, update those fixtures from a
  saved page (with names and ids replaced) and the reader together.
- If two Soma accounts are used in one browser, the snapshot goes to whichever
  is signed in on the open Soma tab.
- Very large courses are capped at 1,000 assignments per course (10 pages); a capped or refused course is marked in the snapshot (`incomplete`), and the workload forecast says its data is partial.
- Turning grades off applies from the next sync.
- The estimate chips' places on the page (`SURFACES` in `chips.js`) are
  written against Canvas's markup as documented and tested on synthetic pages
  in `tests/fixtures/canvas/`; not yet checked on a live Canvas. If a surface
  shows no chips, save that page (names and ids replaced) as a fixture and
  update the selector with it.
- The workload card's place (`anchor()` in `forecast-card.js`) is tested on
  the synthetic `tests/fixtures/canvas/dashboard.html`, not a live Canvas.
- The weekly heads-up rides the 15-minute reminder alarm, so it needs Chrome
  open on Sunday evening. Its once-a-week record is per browser: a second
  device can send its own.

## Store build

`npm run build:extension` builds the Chrome Web Store zip, which reads Canvas
only (Gradescope and WebAssign restrict automated access in their terms).
`npm run build:extension -- --all` builds all three sites, for loading unpacked.
