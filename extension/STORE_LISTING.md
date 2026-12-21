# Chrome Web Store submission: Soma for Canvas

Everything the developer console asks for, in the order it asks. Build the
upload with `npm run build:extension` → `dist-extension/soma-for-canvas-<version>.zip`.
Screenshots are in `extension/store/` (regenerate with
`STORE_SHOTS=1 npx playwright test tests/store-screenshots.spec.ts`).

## Before you submit

- [ ] PR #4 is merged and deployed, so `somastudy.app` can receive what the
      extension syncs. Published earlier, it would sync, but Soma would show
      nothing.
- [x] Icons in `extension/icons/` (16, 32, 48, 128 px) are Soma's logo, scaled
      from `public/favicon.png`.
- [x] Terms check, done for the first release by leaving Gradescope and
      WebAssign out: Cengage's terms bar scripts and scrapers (item 9) and
      data mining (item 10), and Gradescope's bar scraping and access by
      means other than those provided. The store build (`npm run build:extension`)
      is Canvas-only; `-- --all` builds all three for loading unpacked. Still
      to check: Instructure's terms and schools' own acceptable-use policies.
- [ ] Decide the publisher account. The developer name is shown on the
      listing, so a Soma account is better than a personal one.
- [ ] Bump `version` in `manifest.json` for every upload after the first.
- [ ] 2026-12-05: published as a new item from Juwan's own developer account
      (the first listing belonged to a former co-developer). Once live, put the
      new store address in `EXTENSION_STORE_URL` (src/lib/canvasExtension.ts).
- [ ] New screenshot of the assignment panel (estimate, Add to Soma, Focus).

---

## Store listing tab

**Name**
Soma for Canvas

**Summary** (132 characters max; the store build's manifest description, 92)
Keeps Soma up to date with your Canvas work: what's due, what's handed in, and what changed.

**Category**
Education

**Language**
English

**Description**

```
Soma, right on your Canvas assignments.

Open any assignment and Soma shows how long it will take you, adds it to
your study plan in one click, and runs a Focus timer that syncs with the
Soma app on your phone and laptop. It also keeps your Soma study planner in sync with your Canvas
courses, so your deadlines, plan and AI study help reflect what's really
assigned and what you've already handed in.

WHAT IT DOES
• On every Canvas assignment: a time estimate that learns from how long your
  own work takes, Add to Soma (Soma plans time for it before it's due), and
  a Focus timer you can start, pause and stop without leaving Canvas.
• Brings your Canvas assignments into Soma, with descriptions, points, and
  how much each part of your grade is worth.
• Knows what you've handed in, so finished work drops off your list.
• Shows your grades and scores, course by course.
• Reminds you before work is due: a notification a day before and three
  hours before anything you haven't handed in, and a count on the icon.
• Tells you what changed: new assignments, moved due dates, grades posted
  and new announcements.
• Stays current on its own while Chrome is open, and whenever you open Soma.

PRIVATE BY DESIGN
• It reads Canvas in your own browser, with the sign-in you already have. Your passwords, cookies and tokens never leave your browser.
• It only reads Canvas. It never submits, changes or posts anything there.
• Signing in is done from Soma: press Connect, and only your own Soma account
  is used. Sign out from Soma's Settings any time.
• It only reads Canvas sites you've visited yourself, and only your own work:
  never classmates' information.
• Turn off grades, reminders or background syncing any time, and remove
  everything it synced from Soma's Settings in one click.

WORKS WITH
• Canvas on instructure.com, and schools that run Canvas on their own
  address (for example canvas.yourschool.edu): turn it on for your school
  from the extension's menu.

You need a Soma account at somastudy.app.

Soma is not affiliated with Instructure or Canvas.
```

**Screenshots** (1280×800; regenerate with `STORE_SHOTS=1 npx playwright test tests/store-screenshots.spec.ts`)
1. `extension/store/screenshot-1-popup.png`: Due soon and What changed in the popup
2. `extension/store/screenshot-2-deadlines.png`: Soma's Deadlines with synced Canvas work
3. `extension/store/screenshot-3-grades.png`: Soma's Grades, a card per course

**Small promo tile** (440×280): optional; not made yet.

**Official URL / Homepage URL**
https://somastudy.app

**Support URL**
https://somastudy.app/contact

---

## Privacy tab

**Single purpose**

```
Bring the signed-in student's own Canvas coursework into their Soma study
planner, and let them plan and time it from the assignment page.
```

**Permission justifications**

| Permission | Justification to paste |
|---|---|
| `storage` | Keeps the student's most recent sync of each site (their courses and assignments), their settings, and which reminders were already shown, so Soma and the reminders work without reading the sites again. |
| `alarms` | Re-syncs the sites the student has already synced every two hours while Chrome is open, and checks every 15 minutes whether anything has come within a day or three hours of being due, so reminders arrive on time. |
| `offscreen` | Background syncs read Canvas pages, which needs an HTML parser (DOMParser). Service workers don't have one, so the reading runs in an offscreen document with reason DOM_PARSER. Nothing is shown to the user. |
| `notifications` | Reminds the student before work they haven't handed in is due, and tells them when something changed (a new assignment, a moved due date, a grade posted, an announcement). Each type can be turned off in the popup. |
| `scripting` | Starts the Canvas reader on a school's own Canvas domain (e.g. canvas.yourschool.edu) after the student grants access to that one site, and on tabs already open there, without a reload. |
| `activeTab` | When the student opens the popup on a site that isn't recognised, it checks whether that tab is a Canvas site, so it can offer "Use Soma on this site". Nothing is read until the student agrees. |
| Host: `https://somastudy.app/*` | Soma's own server. Once the student connects the extension to their Soma account, it reads their Google Calendar busy times through Soma (only if they connected Google in Soma), so the study time it plans doesn't land on their classes or events. Nothing goes anywhere but Soma. |
| Host: `https://*.instructure.com/*` | Canvas sites hosted by Instructure. The extension reads the student's own courses, assignments, submission status, grades and announcements from Canvas's API on that site, with the student's existing sign-in. Read-only. |
| Optional host: `https://*/*` | Many schools run Canvas on their own domain (canvas.emory.edu, bruinlearn.ucla.edu). Access is requested for one site at a time, only when the student clicks "Use Soma on this site" in the popup, and only for a page that is a Canvas site. It's never requested in bulk and never for anything else. |
| Content script on `somastudy.app` | Hands the synced coursework to the student's open Soma tab with window.postMessage, where Soma saves it to their account. When the student presses Connect in Soma, it also carries a one-time sign-in code from that tab to the extension. |
| Requests to Soma's database (`*.supabase.co`) | With the student's own Soma sign-in (from Connect), the Canvas assignment panel reads their courses, task and Focus history to estimate time, adds the assignment as a task, and starts/pauses/stops their Focus timer. Row-level security limits it to the student's own data. No new permission: Supabase allows these requests from any origin. |

**Remote code**
No, I am not using remote code. (All JavaScript is in the package; nothing is
fetched and run.)

**Data usage**: what to tick

- **Website content**: yes. Assignment names, descriptions, due dates,
  points and course names from the student's own Canvas pages.
- **Personal communications**: yes. Canvas course announcements (title and
  text) from the student's courses.
- **Personally identifiable information**: yes. Grades and scores are
  education records tied to the student's account. They can be turned off.
- **Authentication information**: yes. The extension keeps the student's
  own Soma session (from Connect) in extension storage, to act for them on
  Canvas pages. It is sent only to Soma's database.
- **User activity**: yes. Focus time the student records from the panel.
- Health, Financial and payment, Location, Web history: **no**.

Certify all three:
- I do not sell or transfer user data to third parties, outside of the
  approved use cases.
- I do not use or transfer user data for purposes that are unrelated to my
  item's single purpose.
- I do not use or transfer user data to determine creditworthiness or for
  lending purposes.

**Privacy policy URL**
https://somastudy.app/privacy (its "Soma for Canvas extension" paragraph
covers exactly the above).

---

## Notes for the reviewer (Distribution tab, or a reply if asked)

```
Soma for Canvas reads a student's own coursework from Canvas while they are
signed in to it in their own browser, and passes it to their open Soma tab
(somastudy.app). It is read-only and only uses same-site requests to Canvas
sites the user has visited.

To try it without a school account: create a free Canvas account at
canvas.instructure.com (Canvas Free for Teacher), enroll in or create a
course with an assignment, open it with the extension installed, then open
the extension's menu: the assignment appears under "Due soon" and in the
synced list.

The optional https://*/* permission is requested for one origin at a time,
only from the "Use Soma on this site" button, for schools that host Canvas
on their own domain.
```
