# Redesign plan: school vs school

Freeze: Sun Jan 10, 2027. Public launch: Tue Jan 19, 2027. Mockups live on branch `design-lab` at `/design-lab`; they are the reference for anything visual here. The mobile app is out of scope.

## Picked (owner, 2026-12-28)

| Area | Decision |
| --- | --- |
| Dashboard | A: today's dashboard plus the rivalry. **Customize stays**: Rivalry week and Friends online are ordinary widgets a student can add, move, resize or remove. |
| Theme | B: follows the student's school. **Students can change it**: school colors are the default once a school is known; Soma blue is always available, and the other colors can be offered in the same place. |
| Canvas in sign-up | The calendar link (iCal). It has no announcements, grades or handed-in status. Proposed: the Chrome extension stays as an optional extra for those. |
| Time estimates | Take the estimator from PR #33 only. |
| University logos | The landing page keeps its logo wall. The competition itself (leaderboard, map, themes, rooms) uses plain names and colors only. |
| Study rooms | In for the Jan 19 launch (owner, 2026-12-29), decisions under slice 9. |
| Map | Rules below, approved 2026-12-28. |

### Map rules

1. Land grows with the semester's total study hours, outward from campus.
2. Each school grows around the other, so it also spreads away from its rival.
3. Whoever studies more in a week takes border tiles; a bigger win takes more.
4. A boxed-in school can win back border tiles when its rival holds more land than its hours earned.
5. The tiles around a campus can never be taken.

## How each slice works

- Its own branch from `origin/master`, a Vercel preview, then the owner merges. Never a commit to master.
- `npm run build` and `npm test` before and after, with the output shown. Known failures on master are named, never hidden.
- An entry in `docs/CHANGES.md`. Screenshots at 1440 and 390 for anything visual.
- A schema change is a new `*_migration.sql` file, explained, waiting for the owner's yes. The owner runs it.
- After each slice: stop, report, wait for "next".

## Before the freeze (must be done by Jan 10)

### 1. School-team waitlist

Live since 2026-12-28 (PR #46). Follow-up live since 2026-12-29 (PR #47): after joining, Soma says so. The owner added: the school email is checked with a 6-digit code sent to it, on its own page (`/team`). Needs an email service (Resend proposed) and `school_waitlist_migration.sql`. The 4.8 rating is removed there too.
"Join your school's team" on the landing page and in the app, signed in or not.
- Saves school email, school from its domain (any domain counts under itself), has an account or not, UTM source, referral code, time. One row per email.
- Written by the server, rate limited. Nobody can read the emails from the browser; the page only gets a count per school, and only from 10 up.
- Needs: one migration.
- **Done when** a count per school is readable in Supabase and shows on the landing page.
- [x] Migration written and approved · [x] Form on landing · [x] Form in app · [x] Count from 10 · [x] Tests · [x] Merged

### 2. First-run: a filled week in under 3 minutes
Bring the calendar link back to sign-up and Settings. The feed was removed on 2026-10-27; its server route (`api/canvas-ical.ts`) is still there and was hardened since.
- Paste the link, courses are found and made, the week is filled. Works on a phone, which the extension can't.
- The extension is offered afterwards for announcements and grades. A student with both sees each assignment once.
- The privacy policy, terms and landing FAQ say Canvas comes through the extension only; they change with this.
- Tests that say the feed is gone change on purpose, and will be listed.
- **Done when** a new Berkeley account with bCourses gets a filled week in under 3 minutes on phone and laptop: a Playwright test with a made-up feed, plus a short checklist the owner runs with a real new account.
Built 2026-12-29 and live since 2026-12-29 (PR #48). It also reads instructions, undated work and announcements from the same link, leaves out orientation and training courses, and moves a task when Canvas moves its due date. The landing page no longer has an FAQ, so nothing changed there. Announcements: not yet seen in a real feed; look again when classes start.
- [x] Sign-up step · [x] Settings · [x] No doubles with the extension · [x] Legal text · [x] Test · [ ] Owner's checklist run · [x] Merged

### 3. Sign-up source and activation
`signupSource.ts`, `signup_attribution` and `signup_sources.sql` exist. Check them end to end, fix what's broken.
- Add three first-time events in our own table: Canvas connected, first plan made, first timer session. No third-party analytics.
- Needs: one migration.
- **Done when** a saved query shows sign-ups by source and how many reached each event.
Live since 2026-12-29 (PR #49); the migration is run. The database notes the events itself, so no save path is missed.
- [x] Source checked end to end · [x] Migration approved · [x] Three events · [x] Saved query · [x] Tests · [x] Merged

### 4. Referral link
Invite links exist, but a code is made only when the student's invite status is first loaded. Make sure every account has one.
- **Done when** a saved query shows sign-ups per student who invited them.
Live since 2026-12-29 (PR #50); the migration is run. Owner's call: link tags (`?ref=ig`, utm) are removed; the setup question says where a student came from, and `?ref=` only means a friend's invite.
- [x] Every account has a code · [x] Saved query · [x] Tests · [x] Merged

### 5. Time estimates
The estimator is in open PR #33, inside 41 commits of extension work. Take the estimator and its tests, not the extension panel, forecast or scheduler changes.
- It already plans at the middle of the range and scales to the student's own pace, course and kind of work.
- Its recorded replay of 161 finished tasks from 2 students: range held the real time 43% with its previous version, 58% with the current one (the live estimate gives no range); average miss 67 min with today's live estimate, 63 min after. Two students is a small sample, and these numbers are the PR's own, not yet re-run.
- **Done when** the check is re-run and the range hit rate is above 50%, with before and after reported.
- [x] Estimator moved over · [x] Old estimate replaced everywhere · [x] Check re-run · [x] Tests · [x] Merged (PR #51)
- Re-run 2026-12-29 on 160 finished tasks, 2 students: average miss 67 → 60 min, middle miss 39 → 32 min, range right 57%. With no similar past work (26 tasks) it was a little worse: 89 against 79 min. Re-run once launch students have a few weeks of finished work.

### 5b. Setup waits for you
Found by the owner testing sign-up. Leaving partway and coming back goes on at the same step, on any device; sign-up asks only for the Canvas calendar link. Live since 2026-12-29 (PR #52).

## After slices 1 to 5

Order, owner 2026-12-29: 7 (leaderboard), then 6 (theme), 8 (friends), 10 (map).

The order below differs from the brief in one way: the two new dashboard widgets need data that comes from later slices, so each widget ships with its data instead of being empty.

### 6. Theme
School colors by default, changeable in Settings, light and dark, WCAG AA. Coloring uses the school the student says they attend; scoring (slice 7) needs a verified school email.
- **Done when** both schools' themes match mockup Theme B at 1440 and 390, and a student can switch back.
- [x] Themes as data · [x] Setting · [x] Contrast checked · [x] Tests · [x] Merged (PR #54, 2026-12-29)

### 7. Leaderboard and the Rivalry week widget
Weekly and semester hours per school from timer sessions, plus your own share. Season dates come from each school's calendar.
- School from a verified school email. Only totals leave the database, through RLS-safe functions; never another student's rows.
- Behind a flag, off in production, for the owner's decision on Jan 10.
- Needs: one migration, and limits so a left-on timer can't win a week.
- Built 2026-12-29 on branch `leaderboard`. Counts timer sessions only, at most 4 hours a session and 10 a day, on days both schools are in session (Jan 19 to May 14, without Mar 20 to 28). A school's hours show from 5 people. To open it: `SCHOOL_RACE=on` in Vercel, then redeploy.
- Streaks and badges in the mockup have no slice yet.
- [x] Migration approved · [x] Verified email · [x] Page · [x] Widget in Customize · [x] Flag · [x] Privacy tests · [x] Merged (PR #53, migration run 2026-12-29)

### 8. Friends and the Friends online widget
Username, invite link, and contacts only where the browser supports it. Usernames unique and safe to show.
- Needs: one migration.
- Built 2026-12-29 on branch `friends`. Search needs a whole username, and contacts never reach Soma: each person gets a text or email with the invite link.
- [x] Migration approved · [x] Usernames · [x] Three ways to add · [x] Widget in Customize · [x] Block and remove · [x] Tests · [x] Merged (PR #57, migration run 2026-12-29)

### 9. Study rooms
In for launch (owner, 2026-12-29): "If we can't maintain it, then we take it down." For tutoring, a library feel, and working on one class together without having to show your face.

Decided:
- **What others see:** your character in a shared 3D room (mockup Rooms 2, Mirror). The camera is read on the device; only movements are sent. Real video with the head covered (Rooms 5) is later, if at all.
- **Avatar off:** a student can show their real camera instead. That needs a paid plan. Characters and voice are free.
- **Who gets in:** people with a checked school email. Class rooms are for one's own school; friends from either school can invite each other.
- **Money:** $50 a month is too much. Proposed: Cloudflare Realtime SFU, first 1,000 GB a month free, then $0.05 a GB. The owner made an account (2026-12-29); it asks for a card, and nothing on Cloudflare's side stops at the free amount, so rooms stop opening at 800 GB by our own count. The keys are in Vercel since 2026-12-29 (`CLOUDFLARE_ROOMS_APP_ID`, `CLOUDFLARE_ROOMS_APP_SECRET`, server only) and Cloudflare accepts them.

Proposed: up to 6 people, mic off at first, nothing recorded, report, block and remove, our own monthly limit, and one switch that takes rooms down without touching the rest.

Parts, each its own branch and stop:
- [x] A. Characters: pick and save one, camera follows your face. MERGED 2026-12-29 (PR #59), no migration. Off on the live site until `ROOMS=on`.
- [x] B. Rooms: list, make, join, leave, invite friends, 6 seats. MERGED 2026-12-29 (PR #60), migration run. Off on the live site until `ROOMS=on`.
- [x] C. Voice, moving characters and the 800 GB stop. MERGED 2026-12-29 (PR #61), migration run. Off on the live site until `ROOMS=on`. In a background tab the character goes back to reading while the voice goes on.
- [x] Chat (asked for by the owner 2026-12-29, "similar to discord"): direct messages between friends at `/messages`, and chat inside a room. Merged 2026-12-29 (PR #62, messages_migration.sql run). Direct messages are open to everyone; room chat stays behind `ROOMS=on`.
- [ ] D. Real camera for paid plans; report, block, remove; Privacy and Terms. Built 2026-12-29 (branch `room-camera`, room_camera_migration.sql), waiting for the owner. Run the SQL before merging.
- [ ] Tried by the owner with 4 or 5 real people before Jan 19

### 10. School map
Built 2026-12-29 on branch `school-map`. Uses the leaderboard's weekly hours and its switch (`SCHOOL_RACE=on`); no migration. One hour is one tile of 8 km: about 280 for the Bay Area, 6,400 for California, 122,000 for the lower 48.
- [x] Rules approved · [x] Real totals · [x] Page · [x] Tests · [x] Merged (PR #58, 2026-12-29, with the "Together" sidebar group)

## iPhone app

Asked for by the owner 2026-12-29. Branch `ios-app`, on top of school colors. Doesn't change the website.
- [x] Sign in · [x] Today's plan with check-offs · [x] Focus timer, Lock Screen included · [x] School colors · [ ] Tried by the owner on a real account · [ ] Apple Developer account · [ ] TestFlight
- Next parts, in an order for the owner to pick: notifications, deadlines, tasks, the AI, leaderboard, sign-up.

## What fits

- By Jan 10: slices 1 to 5. Then 6 and, if reviews and migrations go quickly, 7 behind its flag.
- 8 and 10 shouldn't be promised for Jan 10. 9 is in for launch since 2026-12-29.

## Open for the owner

1. Try the first setup with a real new account.
2. Resend's free plan sends 100 emails a day; decide on the paid plan before launch week.
