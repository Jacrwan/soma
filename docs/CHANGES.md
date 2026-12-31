# Soma change log

Every change to Soma goes here, newest first. Before changing an area, read its
entries: they say what each fix protects, and the test that guards it. A change
that breaks one of those tests is a regression, not a cleanup.

Format: date · what changed and why · where · the test that guards it · setup
still needed.

---

## 2026-12-31 — iPhone app: a look at tomorrow, a word before a streak ends, and one offer to turn them on (branch app-nudges)

- **A look at tomorrow**, at 9 PM: how much there is to study, what's due and what comes first. On a day with five hours or more left, it asks about one thing: "That's a lot. Move Flashcards to Friday, 3:00 PM?" **Move it** works from the notification (hold it to see the buttons). Nothing moves without a yes.
  - What it offers (`src/native/nights.ts`): the least urgent block that day that isn't pinned, isn't started, isn't one of several that go in order, and still fits before its deadline on a day that stays lighter for it. Saying yes looks again, so if the plan changed since, the answer says where it really went (`blockLater`, `another`).
- **Your streak**, at 8 PM, only with three days or more in a row and nothing logged yet that day. Three wordings, another each day. None of them says they haven't studied, because the phone may not know yet about time logged on the website. Same count as Insights. Starting the timer takes that evening's note away.
- Both are set on the phone ahead of time (tomorrow's look for three evenings, the streak for one), so they arrive on time, unlike the news from Together. Someone who stops opening Soma stops getting them.
- **One offer on Today:** "Want a nudge when it's time to study?" turns on Time to study, the look at tomorrow and the streak in one tap. It shows only when nothing was ever chosen, there's a study block coming up, and Soma has no question of its own there. "No thanks" is for good on that account and phone.
- **Changed:** the answer after pressing a button on a notification ("Moved to 3:15 PM") used to go straight to Notification Center, where nobody saw it. It now shows, without a sound.
- Guards: SomaKit `NightsTests`; `iphone-core.spec.ts` "the evening"; app `testInTheEvening` (all of it, and Move it from the notification), `testTheOfferOnToday`.
- **Tests changed:** `testNewsFromTogether` may press a switch again. When the computer froze for 1.2 seconds, the finger-up came late on two phones at once and iOS took the tap for a hold; the raw touches were logged to be sure it wasn’t the app. It still has to see the switch change. `room-layout.spec.ts` "Focus asks for a subject" failed on master too: its cleanup cleared the timer while the open page saved it again. It now leaves the page first; every check in it is the same.
- Checked: every app test passes on three phones, SomaKit 42. The eight app tests that only pass earlier in the day passed after midnight, on master and here. Website: 1466 passed, 9 skipped, 19 failed in the big run on a busy computer; every one passes on its own.
- Setup: none.

## 2026-12-30 — iPhone app: the website's icons, Buddy in a circle, and notifications (branch app-notifications)

- **Icons:** every icon inside the app is now the website's own set (Lucide), made from the installed `lucide-react` by `ios/design/icons/make.mjs` into `ios/Shared/Icons.xcassets`. Use `Icon("name")`; a name that isn't there stops a debug build. They follow text size and weight. The Home Screen icon is the same picture in light and dark mode.
- **Buddy has a circle around him** in the tab bar, glass, as tall as the pill beside it. The owner asked for this on 2026-12-30; it replaces "no circle" from the first tab bar.
- **You → Notifications** replaces "Reminders". Everything is off until they turn it on, and all of it is made on the phone. Nothing is pushed from a server.
  - **Time to study** (when it starts, or 5, 10 or 15 minutes before): a card on the Lock Screen and in the Dynamic Island with Start focus, +15 min and Reschedule. The buttons work without opening the app. Reschedule asks Soma for the next open time. Both moves are saved like a time set by hand, so the block stays there (`blockLater` in `src/native/day.ts`).
  - Cards need iOS 26, and iOS takes new ones only while the app is open or a card is pressed, so the next three blocks get a card and the rest an ordinary notification with the same three buttons. Older iPhones always get the notification.
  - **A friend is studying:** only friends who share it, each at most once a day, three notes a day in all, and not one who started over two hours ago or whom they already saw in the app.
  - **Their school is losing land:** when the other school is ahead for the week, once a day. The switch shows only when the race is open to them and they're on a team, so nobody sees it on the live site yet.
  - News comes when iOS wakes the app (`BGAppRefreshTask`), so it can be late, and it stops if they swipe the app away. None between 11 PM and 8 AM. Notes sent the moment something happens need Apple's paid account and a server.
- **Bug found on the way:** pressing a notification stopped the app. iOS wants the answer on the main thread (`Reminders`, `didReceive`).
- **A test changed on purpose:** `testEveryPageOpens` opens "Notifications" where it opened "Reminders", because the page has a new name.
- Guards: `testTimeToStudyOnTheLockScreen` (push back, then start, both from the Lock Screen), `testNewsFromTogether` (each note arrives and opens its page), SomaKit `NewsTests`, `iphone-core.spec.ts` "pushed back from the Lock Screen".
- Checked: `npm run build` passes. The whole website suite ran in two halves: 1479 passed, 9 skipped, 5 failed (`character`, `room-layout`, `signup-email`, `update-card`, `visual-polish`); all five files pass alone, `character` only once the phone simulators were closed. SomaKit 38 of 38. App tests: the practice student has nothing left to start late in the evening, so eight of them only pass earlier in the day.
- Setup: none. After installing: You → Notifications.

## 2026-12-30 — Race hours that roll, faces that look up, and one celebration, website and app (branch motion-3)

- Part 3 of 3 of the owner's motion briefs. The race and rooms stay hidden on the live site until `SCHOOL_RACE=on` and `ROOMS=on`. `/team` is already open to everyone, so the celebration is live as soon as this is.
- **Race hours roll** from the total that was on the page to the new one (`Roll` in website `shared/Motion.tsx`; the system's own in the app). They never count up from zero: nobody ever had those numbers. On the leaderboard, the Rivalry week widget, "What you added", and how many people are on each team. The digits are drawn by CSS, so the page's text and what a screen reader says is the plain number. DM Sans has no equal-width digits, so each strip knows its digit's width.
- **Faces in rooms:** the people in a room look up when you reach for it (mouse, or keyboard on Join) and stay up while you're let in. In the app, while Join works. In the room, a name comes up at its desk when that person sits down. Nothing suggests anyone is doing something they aren't.
- **Joining your school's team** is the one celebration in Soma (`Burst`; app `Joined`, `Paper`): the check lands and draws itself, and paper in the school's colors flies once. Not on coming back, and not with less motion.
- "Join" and "Open the room" keep their size while they work.
- **App, found on the way:** after "Email me a code", the code box wasn't selected, so nobody could type without tapping it first. The example school email was blue like a link. Changing "Week" to "Season" cut the word off for a moment.
- **Left out on purpose:** a tilting map card, a glow when the lead changes, and paper for taking land. One celebration stays special.
- Guards: `school-race.spec.ts` (rolls, never from zero, nothing beside it moves, less motion), `school-team.spec.ts` (once, not on coming back, less motion), `rooms.spec.ts` (looks up by mouse and keyboard, button keeps its size), app `testJoinATeam` (types the code without a tap).
- Checked: `npm run build` passes. The whole website suite ran in two halves: 1478 passed, 9 skipped, 5 failed. Four of the five (`character`, `signup-email`, `update-card`, `visual-polish`) pass when run alone. The fifth, `ai-load-limit.spec.ts`, fails now and then on master too: 5 of 6 runs there, 3 of 6 here. Every iPhone app test passed, and SomaKit 33 of 33.
- Setup: none.

## 2026-12-30 — Buttons that show they're working, wrong fields, Undo, loose ends, website and app (branch motion-2)

- Part 2 of 3 of the owner's motion briefs. Same rule as part 1: a movement follows something true, and none delays a save.
- **Buttons say what they're doing.** `Doing` (website `shared/Motion.tsx`, app `Parts/Motion.swift`) trades the words in place, so the button keeps its size and can't be pressed twice. Website: school team, log in and sign up, Canvas link, friends, password, task details. "Done" words (Saved, Sent, Checked) show only after the server said yes. App: the twelve buttons that had a spinner beside their words.
- **A wrong field shakes once, and the words say why.** Only when what they typed is wrong (`lib/typo.ts` `Typo`; app `SomaError.typo`, sent over the bridge as `typo:`): an address, a code, a Canvas link, a username nobody has. Too many tries, no connection or a server problem never shake. With less motion there is no shake; the words are the same.
- **Undo is a note at the bottom** (`shared/UndoNote.tsx`) on Tasks and Documents. It used to be a line at the top that pushed the page down. On Tasks it stays until it's closed or the next change. On Documents the eight seconds wait while they're on it, by mouse or keyboard. On a phone the chat bubble steps aside for it. App: Undo stays 8 seconds (20 with VoiceOver) and can be pulled down.
- **Bug: Undo on Tasks could bring back the wrong task.** After checking off a task with a due date and then one without, Undo reopened the first. Tasks without a due date had no Undo of their own.
- **"Scheduling…" on Tasks** no longer pushes the list down and back on every save.
- **Loose ends** come in from the side they were on, website and app. The buttons stay the same elements, so the keyboard keeps its place. In the app the list below moves up as the last one goes.
- **Left out on purpose:** a Cancel for Ask Soma. It needs its own decision about what a half-made answer costs.
- Guards: `motion.spec.ts` part 2 (Undo brings back the right task, the note moves nothing and closes from the keyboard, a deleted file waits, the chat bubble steps aside, one request per press, same width, shake or no shake, less motion, loose ends).
- Verification: build passes; website suite 1475 passed, 9 skipped, 4 failed on the full run in two halves. Three of the four have port 5179 written in them and failed only in the half served on 5189; `visual-polish` "the chat button steps aside" ran out of time under something covering the block. All four files then pass alone. Every app test passed; SomaKit 33 passed. On a second full app run, after the last touch to Today, `testFocusFromThePlan` failed once: its tap on play, just after opening, didn't start the timer, most likely because Soma was moving missed work at that moment. It then passed 18 of 18, and 18 of 18 with the old Today. Not changed.
- Setup: none.

## 2026-12-30 — A few movements that show what just happened, website and app (branch motion)

- From the owner's two briefs on transitions and loading, with "we can't overdo it". This is part 1 of 3. Each movement follows something that already changed, and none delays a save. With less motion, things just change.
- **Shared pieces:** website `shared/Motion.tsx` (`Swap`, `DrawnCheck`, `Shimmer`, `checkbox`), speeds in `index.css` (`--move-*`), `lib/reveal.ts`. App: `Parts/Motion.swift`, the same set. No new package.
- **Checks draw themselves:** plan blocks, habits, task boxes, task steps, reading lists; in the app, every round check and habits.
- **A plan block's check now shows the moment it's pressed.** It used to wait for the save, about a second with nothing happening and the button still there. If the save fails, the check goes away and the message says why. The Tasks page's boxes do the same (a failed save used to leave the box checked).
- **App:** a checked block keeps its place for 0.8 s, then folds into Earlier; a checked task stays half a second, then leaves the list. The save starts at once either way.
- **Play and pause** turn into each other: timer, rooms, map.
- **Placeholders** come into focus as the page they stood for (website `SkeletonPage`; app Insights and Together). Not when they showed for less than a fifth of a second. Tall pages only fade, since blurring them is slow on phones. The app's placeholder now sweeps, and waits a quarter second before it shows.
- **While Soma works:** "Planning…" and "Thinking…" with light passing over. The app used to say "Looking at your plan", then "Working it out", on a clock, not because it knew. Now it says "Thinking", and after 16 seconds that it's still thinking.
- **Left out on purpose:** tilting cards, a gooey plus button, hourglass, cradle, orbit, blob and infinity loaders (they show nothing true), and a fanned stack for loose ends (one at a time is the owner's choice).
- Guards: `motion.spec.ts` (drawn before the save returns, gone if it fails, keyboard, reveal leaves nothing behind, less motion).
- Test changed on purpose: app `testCheckOffAndBack` waits two seconds before opening Earlier, because the block now folds a moment later.
- Verification: build passes; website suite 1462 passed, 9 skipped, 9 failed on the busy full run. On a calm rerun eight of the nine pass. `ai-load-limit.spec.ts` still fails now and then (either of its two tests), and does the same on master: an old timing problem, not touched. Every app test passed; SomaKit 33 passed.
- Setup: none.

## 2026-12-30 — iPhone app: Insights instead of Focus, and a finished block no longer disappears (branch app-insights-tab)

- From the owner's first try on their own iPhone.
- **Tabs** are Today, Work, Insights, Together. The Focus tab is gone: Focus starts from a task (Today or Work), and the timer is a page of its own with a chevron that closes it while it keeps running. "Is it done?" is asked on Today after. Starting with only a course and no task is gone from the phone, except in a study room. Insights left You; it reads again after a session.
- **The owner's own account** (the website's `VITE_DEVELOPER_EMAIL` check) had no plan in the app, because the app looked only at the subscription. An unlimited AI budget from `api/stripe` now counts as Premium in the app (`talk.ts`, `you.ts`).
- **Before the race and rooms open**, the owner sees them in the app (`together.ts`, database function `is_soma_owner`). `api/room.ts` lets them in too, by `DEVELOPER_EMAIL`, unless `ROOMS=off`. Everyone else still gets the closed answer, and nothing changes on the website.
- **Bug, website and app:** an unfinished task's leftover time is planned again as a second block. Checking off that second block without running the timer on it, for a task Soma doesn't schedule itself, made it vanish from the day a moment later. Only the whole task was marked done, so `carryPlan` couldn't tell which part was checked off and took the second one off as not needed. `liveData.ts markCarried` now marks the block itself. Used by the dashboard's checkmark, the block editor, Ask Soma and the app; taking the check back clears it.
- Guards: `carry-over.spec.ts` "checking off the second block finishes the first" (it allowed "two or fewer" blocks, which hid this; now both must stay), app `testCheckOffAndBack` (fails without the fix whenever that block is the first open one), `testTheOwner`, `room-voice.spec.ts` "before they open, only Soma's owner gets in".
- Tests changed on purpose: the app tests that opened the Focus tab now start from a task.
- App tests: "start fresh" (`-forget`, test builds only) now also clears an email link being waited for. A run cut off halfway left one behind, and every later sign-in test on that simulator failed. The sign-up test drops the switch before it opens the link, because that starts the app again.
- Verification: build passes; website suite 1462 passed, 9 skipped, 2 failed on the busy full run. `calendar-clash` "an event that moves onto a block…" then passed 17 of 17. `ai-load-limit` "documents that never load…" fails 4 times in 12 here and 4 in 12 on master: an old timing problem, not touched. Every app test passed on this branch; SomaKit 33 passed.
- Setup: none. The owner's voice and camera in rooms work once this is deployed.

## 2026-12-30 — iPhone app: put it on your own phone with a free Apple ID (branch phone-install)

- Why: the owner wants to test on their iPhone before paying for an Apple Developer account.
- `npm run ios -- phone` builds the app (the fast, final kind, on the real account), signs it with the Apple ID Xcode is signed in with, and installs it on the plugged-in iPhone. Apple makes free signing last 7 days: run it again then. Nothing is lost in between; everything is in the account.
- It installs under a test name (`app.somastudy.Soma.trial`), so the free account never claims the real one. The name now comes from `SOMA_APP_ID` in `ios/Config/Soma.xcconfig`; the app, its Lock Screen part and its tests follow it. The normal name is unchanged.
- The Apple team is read from this Mac, not kept in the project.
- Setup: none for email and password. Google sign-in still needs `somastudy://signed-in` in Supabase's Redirect URLs.

## 2026-12-30 — "More of this now" no longer adds a leftover 15 minutes (branch leftover-block)

- Why: three website tests failed on this Mac, on master too. Two had found a real bug, one was out of date.
- Bug: say "doing more X now" while X's block is on. Ask Soma ends that block now and puts the new one there (2026-12-11). `carryPlan` then read the shortened block as started and unfinished, and planned "the rest" of it too: an extra 15 min after the new block. It came a moment after the accept, so on a slow computer the tests looked before it was there and passed.
- Fix (`carryOver.ts carryPlan`): a block whose work goes straight on into another block of the same task (one that starts the minute it ends) gets no extra piece. A later sitting, another step or another task still does.
- Test changed on purpose: `ai-plan-changes` "past days…" used a missed block from three days ago as its example. Since 2026-12-03 missed work goes back on the plan by itself, so from Dec 6 that block had moved to today and the past day was rightly empty. The example is now a block with Focus time on it, which stays on its day. Its checks are the same.
- Guard: `carry-over.spec.ts` "work that went straight on…"; `ai-keep-logged-block.spec.ts` now waits for the plan to settle before counting blocks. All fail without the fix.
- Also: `plan-preview.spec.ts` "stuck blocks are loose ends…" failed 6 times in 40 on master. The app saves the shortened block, then the move's status; the test read the status the moment the first save landed. It now waits for the second (40 of 40). No app change.
- Verification: build passes; full suite 1462 passed, 9 skipped, and that one test, fixed after.
- Setup: none.

## 2026-12-30 — The website's icon is Buddy (branch buddy-icon)

- Asked for by the owner: Buddy in the browser tab (`favicon-32.png`, `favicon.ico`), on an iPhone's Home Screen (`apple-touch-icon.png`, 180), and in a new `site.webmanifest` (192 and 512) for Android. Drawn from the shape in the owner's SomaBuddyButton.tsx, because the PNG files didn't arrive. Privacy, Terms and the blog use it too.
- The manifest says `display: browser` on purpose: a saved Soma opens as it did before.
- The star stays where it isn't the site's icon: `favicon.png` in the Canvas guide is the picture of the Chrome extension, which still has it in the store.
- Setup: none.

## 2026-12-30 — iPhone app: Buddy, the glass tab bar, the way the app opens, and its icon (branch ios-soma-button)

- Asked for by the owner, who designed Buddy (SomaBuddyButton.tsx, SomaLoader.tsx and their CSS). The app isn't a website, so both are redrawn from those files number for number: `Buddy.swift` and `SomaLoader.swift`. They're drawn with layers the phone keeps moving by itself, so they cost the app nothing while they sit there.
- **The bar** is a pill of glass over the page: Today, Work, Focus, Together. Buddy stands beside it, 30 points, with no circle and nothing behind him; the place to press is larger (56 by 58). iOS 26 draws the glass; before that it's the frosted material. `BottomRoom` in RootView gives every page behind the tabs that room the way iOS does for its own bar. Don't replace it with `safeAreaInset` on the tab's page: pages opened from another page don't get that, and a chat's message box ends up behind the bar (guard: DemoTests.testInnerPagesClearTheBar).
- **With Premium** (trials count, the website's `hasAIAccess`): a tap makes his eyes smile, then Ask Soma opens over the tab you're on. Holding him for 0.4 s listens, with a light buzz: he unfolds into the open book, its pages move, light runs around the edge of the screen (`EdgeGlow`, only the book's own blues, never a rainbow), and the words show as they're heard; letting go sends them as a new chat. A call or a locked phone while holding sends nothing. Hearing nothing sends nothing and says so. The first hold only answers the phone's own question about the microphone.
- **Without:** a tap opens a short New task sheet (title, course, due, estimated time, Save). The task is in Work at once, and in Today either on the plan or under **Just added**. Holding shows "Talk to Soma with Premium", in words only, because an app may not point at paying somewhere else.
- When the plan can't be checked, the button keeps doing what it did last time, and a student never checked before is treated as paying: the server still decides what's answered. The last answer is kept on the phone per account and cleared at log out (`TalkModel.premium`, `forget`).
- **Opening the app:** the phone's own launch picture is the page's background and nothing else, then the closed book breathes on it until the plan is there, opens into the m in "soma", and fades into Today. After 10 seconds without an answer it opens anyway, and the page says what's going on. The page behind isn't built before the book opens, so VoiceOver can't wander into it (guard: testOpening). With Reduce Motion there's no book. The other tests skip it with `-quick`.
- **Different from the owner's files, on purpose:** no ring while he listens (the owner, earlier the same day: "I don't want a circle around it at all"); the light page doesn't show behind the closed book's round corners; the spine goes a little way under the cover, so no line shows between them; he's lighter on Soma's blue timer, so he doesn't sink into it. The letters are the phone's own, as those files ask for when Inter isn't there, made as tall as the book.
- **The icon** is Buddy filling the whole square, and deeper blues for dark Home Screens. Drawn from the button's own shape (`ios/design/icon.svg`, `icon.mjs`), because the owner's PNG files didn't arrive.
- Don't put `accessibilityHidden(someFlag)` around whole pages: when it's false it brings back every picture below that says it's only decoration (testAccessibility caught it).
- The glow's shader is compiled by the phone when first used, so building the app doesn't need Apple's separate Metal download.
- **Fixed: allowing speech recognition closed the app.** The phone answers that question away from the main thread, and the answer was handled as if it were on it. It would have happened the first time anyone used the microphone in Ask Soma too (`Dictation.speech`; guard: testFirstHoldAsksForTheMicrophone).
- **Fixed:** the running timer covered the message box in a chat, and in Ask Soma. Same cause and guard as the room above.
- Words said before a pause are kept when the phone starts over after it (`Heard`; guard: HeardTests).
- Tests changed on purpose: they find the tabs in the app's own bar instead of Apple's, and the accessibility check opens Ask Soma from the button. New: the bar and Buddy on every tab and size of phone, the last row clear of them, tap, hold, first permission, a free student's task and prompt, and the way the app opens.
- Setup: none. No migration.

## 2026-12-30 — iPhone app: everything Soma does, in the app (branch ios-app)

- Asked for by the owner: on a phone the app is the main way to use Soma, so nothing in it sends a student to the website. The first part had today's plan and the timer; now it has the rest. Terms and Privacy open as pages inside the app.
- **Five tabs:** Today, Work, Focus, Together, Ask Soma. Your character at the top right opens **You** (Insights and all of Settings).
- **Today:** as a list or by the hour. Open a block to rename it, move it, change its length, keep it there, take it off, or start Focus; hold and drag it by the hour (iOS 18 and up; on 17 change the time in the block). Add study or an event, skip a class, see what Soma moved and why with Undo, answer loose ends, habits and the brain dump.
- **Work:** tasks with priority, steps, deadline and notes; deadlines with Canvas; grades.
- **Ask Soma:** the same chats as the website, with one-tap Accept and dictation.
- **Together:** the race and its map, rooms, friends, messages, team, your character. **Study rooms** with your character following your face, voice, the real camera, chat and Up next. What `ROOMS=on` and `SCHOOL_RACE=on` hide on the website is hidden here too, and appears by itself (the app reads `/open.json`).
- **Sign up, confirm an email, a forgotten password, and the first setup** all happen in the app, with the website's step numbers, so setup started in one place goes on in the other. The free trial step is left out: Apple decides how an app may take payment, and that's not settled.
- **Reminders** before study blocks are set on the phone from the plan. Nothing is sent from a server.
- **Still one brain.** `src/native/` (core, day, work, talk, together, you) answers the app with the website's own code; `room.tsx` and `studio.ts` are the website's 3D. Swift draws and asks. Words meant for the student start with `say:`; anything else shows the app's own line, so a database error never reaches the screen.
- Moved so both can use it, with nothing changed for the website: saving a task (`lib/taskSave.ts`), study-hour changes (`lib/hoursMove.ts`), `SETUP_SINCE` (`lib/signupAnswers.ts`). `api/_googleCallback.ts` sends a calendar connection that began in the app back to the app; the state is checked the same way. `/open.json` also carries the public Google client id.
- **Fixed:** signing back in right after a sign-in ended could sign the student out again. Two things did it: a page of the shared code started while nobody was signed in was kept for the next person, and two sign-outs could overlap (`SomaCore.page`, `AppModel.leave`; guard: AccountTests.testTimeSurvivesAnEndedSignIn).
- Known: a Canvas item marked done in the app doesn't show as done on the website, because the website keeps that in the browser.
- The app is about 45 MB larger, for the face and object finders. They run on the phone, and no picture leaves it.
- Tests changed on purpose: signing in is behind "I have an account", You is a button and not a tab, tomorrow is called Tomorrow. What they guard is the same. New: every page opens with its data, sign-up to plan, a forgotten password, an address that has an account, the accessibility check on every tab (ios/SomaUITests); links that only work on the phone that asked, age, overlaps, shades (ios/SomaKit/Tests); moving and removing a block, setup (tests/iphone-core.spec.ts).
- Setup: `somastudy://signed-in` in Supabase → Authentication → URL Configuration → Redirect URLs. Without it Google sign-in, confirming an email and resetting a password can't come back to the app. No migration of its own; it contains rooms work from `room-feedback`, whose `username_changes_migration.sql` is still to run.

## 2026-12-30 — Owner's review: one panel in a room, Focus in the middle, Friends without jumping, Settings > Social (branch room-feedback)

- Asked for by the owner after trying the rooms, Friends, Messages and the leaderboard.
- **In a room, tasks or the chat, never both.** The panel beside the room takes the whole height, and the bar is only as wide as the picture.
- **Focus is right under your own desk.** The timer was in the middle of the whole window while your character is in the middle of the picture, which looked off. The bar has as many buttons left of Focus as right of it; Leave moved to the top right of the picture, opposite the room's name (where it already was on a phone).
- On a window under 900 wide the tasks or the chat go over the picture instead of squeezing it to 300 pixels, and the bar shows pictures without words sooner, so nothing runs over the edge (room-layout, 800 and 1024 wide).
- **One Focus button** in place of the subject list and Start timer. It opens your subjects; picking one shows its tasks, and picking a task starts the timer on it. A subject with no tasks starts right away, and "Just <subject>" does the same for one that has some. The bar shows the task you're on (`Rooms/FocusPick.tsx`).
- **Your tasks look like Up next on the dashboard:** the next thing large, with Focus and Done, then what comes after with the same two as small buttons. What today's plan has comes first, by its time; then by due date; then the rest. While the timer runs, the task it's on is on top. A task of your own without a subject asks which one it's for, since time counts for a subject (`Rooms/Work.tsx`, `Rooms/useWork.ts`).
- **Friends no longer moves.** Adding is a field that's always there above the list, one step: type a username, Send request, and the answer shows on the line under it. Before, it opened beside the list and pushed every row's buttons aside. Whoever is studying comes first, as games show who's playing. The school sits beside the name. Your invite link opens from the top right. Looked at for it: Discord, Fortnite and Brawl Stars.
- **The three dots open a small menu over the page** (`shared/Menu.tsx`), and removing, blocking, reporting, deleting a message or handing over the lead asks in the middle of the page first. Nothing opens under a row anymore, also in rooms and messages.
- **Settings has a Social tab** with your username, the name friends see, "Show friends when I'm studying" (moved off Friends) and who you blocked (moved too).
- **Usernames stay.** Only a paying student can change theirs, once every 3 months; the name friends see can still be changed any time. `username_changes_migration.sql` makes the database hold it. Before it's run there's simply no way to change one in the app.
- **Messages:** the circle sits in the middle of the highlight with the same space around it, stays visible on it, and the day has its own line with room above and below.
- **Leaderboard:** the line for an even split is in the middle of the gap between the two colors. It touched Berkeley's side.
- Changed on purpose in tests: room-layout, rooms, room-camera, room-leader, messages and friends specs follow the new buttons, menus and the one panel; what they guard is the same. New: Focus's subjects and tasks, today's plan first, adding a friend moves nothing, Settings > Social, who may change a username, the line and the circle in the middle. The migration was run against a throwaway Postgres (PGlite), not in the repo: 34 checks of who may change a username and when, that a refused try costs nothing, that names and sharing still change, who may call what, and running it twice.
- Setup: run `username_changes_migration.sql` in the Supabase SQL editor.

## 2026-12-30 — In a study room your character does what you do (branch camera-doing)

- Asked for by the owner: with your camera on, your character uses what you use (laptop, book, notebook, phone), so friends keep each other at it. **There is no switch for it, on purpose** (owner, 2026-12-30): camera on means the room sees when you're on your phone. The way out is turning the camera off. The camera panel says so before and after you turn it on, and shows what the room sees you doing right now; What others see and the privacy policy say it too.
- **How it sees.** `three/things.worker.ts` looks at one small picture about once a second with Google's EfficientDet-Lite2 (Apache 2.0, 7.5 MB, served by Soma, fetched only when a camera goes on in a room). It runs on the student's own computer, away from the page, so the room doesn't stutter. No picture is sent or kept. No new package: MediaPipe was already here for faces. Costs nothing.
- **What it makes of it** (`Character/doing.ts`): phone or book only when it's sure, sees it twice, and it moved, so a phone lying there or books on a shelf don't count. Head down for a few seconds with nothing in view is writing; otherwise it's the laptop. When nobody is there, the hands rest.
- **It never guesses a phone.** A phone held under the desk, out of the picture, shows as writing. A pencil can't be told apart, and a phone at the edge of a dark picture may be missed.
- **What is sent:** one more byte with the face, so 17 in place of 16. A page still open from before the update doesn't see moving faces until it's reloaded.
- With the camera off, characters still make up what they do, and never a phone.
- Everyone has a phone on their desk now. Picking it up leaves the laptop open behind it.
- **Hands do everything** (asked for by the owner after trying it: the phone and the book seemed to float back into place). In `three/work.ts` nothing on the desk moves except in a hand: the right hand folds the book and the notebook shut or open, works the laptop's lid and handles the pencil and the phone; the left hand carries the book and the notebook to and from the pile, and pulls the lower one out from under the other. They lean in for what's far. A change takes one to four seconds. If someone changes over halfway, what's in the hand gets put down first, then they go on.
- **The phone is held in two hands**, thumbs taking turns.
- **A red exclamation mark over whoever is on their phone** (`three/alert.ts`), so the room can call them back to work, with "On their phone" under their name in place of the subject and time. A plain 3D "!" with nothing around it (owner, 2026-12-30: no circle), hovering and turning slowly round its upright line. It goes when the phone is put down, or after a minute and a half; the words stay as long as they're on it. Picking the phone up again brings it back. For people who asked for less motion it holds still. It sits at the corner of the head on a phone screen, and where it would be cut off at the top. Everyone in the room sees it, the person too. Someone showing their real camera has only the words.
- **A phone held low is found too** (owner, 2026-12-30: it only worked with the phone in front of the face). A phone in the lap is small and half out of the picture, so every other look now goes closer at the bottom of the picture, and then closer at the phone once it's found. The camera is asked for 960 by 720 instead of 640 by 480 for that. With the same photo framed like a laptop camera, a phone 60% out of view went from .37-.54 sure to .54-.78. With the head down a less sure sight counts as well, after three looks. When the phone dips below the picture while the head stays down, it still counts for 12 seconds; so someone who puts it away and starts writing at once shows as on their phone that long.
- Tried in Chrome with ten free photos from Wikimedia Commons (not in the repo) played as a camera, also against the built site with the live security headers. Six were played in the room: two phones, two books and a laptop came out right, and a man looking down with his phone out of the picture came out as writing. Tried one by one, it missed a book and was unsure of a phone where the person sat far away. Lite2 was picked over Lite0: surer about books (about .6 against .4).
- Changed on purpose in tests/room-voice.spec.ts: a face is 17 bytes, not 16. Guard: tests/camera-doing.spec.ts; tests/room-doing.spec.ts (nothing moves without a hand on it, between any two things; changing over halfway; two hands on the phone; the mark stays in the picture).
- Setup: none. No database change.

## 2026-12-29 — Characters have real bodies, and do something at their desk (branch room-doing)

- Asked for by the owner: keep the way characters move now, but have them look busy (reading, typing, writing). Then, on seeing the first version: research 3D bodies and how they move, because they didn't look right.
- **What was wrong.** Shoulders sat almost at desk height, so there was no room for an upper arm; the body was one wide bell with loose forearms stuck to the front, which stretched to reach; only the head moved.
- **The body** (`three/body.ts`): one surface from collar to cuff with real shoulders, elbows and wrists. Shoulders are narrower than the head and slope; elbows hang at desk height and bend about 90 degrees, as ergonomics guides describe for typing. Arms never stretch: far away, the shoulder reaches a little first, and then the hand stops short. A short neck shows when someone looks up. Hands have bending fingers (`three/paw.ts`). The same body is used everywhere, so Your character and the small pictures have it too, with the hands in the lap.
- **The movement.** Eyes go first, then the head, and the upper body last and least. Hands set off slowly, are fastest halfway and stop slowly (minimum jerk, as measured in people), and go around things, not through them. A breath starts low, widens the chest and lifts the shoulders last. Every so often someone shifts their weight. The upper body leans over writing, and shows a fright or sadness too.
- **The clothes were cut again** (2026-12-30, asked for by the owner: better fit, more natural, above all the puffer; `three/clothes.ts`). Sleeves are set in at the shoulder with a seam and end in a real cuff. Arms are slimmer and the shoulder turns with the arm. Folds sit only where cloth folds: inside a bent elbow, above the cuff, out from the armpit. The puffer has fewer, fuller channels with gathered stitching, a standing collar and a proper zip. The hoodie has a hood lying behind the neck, with cords through eyelets. The knit has small V stitches and a folded collar. The striped top has sharp stripes, a neckband and cuffs in its own color. The overalls are separate denim pieces, with a pocket, straps, stitching and buttons, over a shirt.
- **The laptop faces the person using it.** It stood turned a little sideways.
- **At the desk** they type in bursts with pauses and now and then use the trackpad; read line by line and turn the page by its corner; or write word by word with the pencil on the paper. About four minutes each. In between they close the laptop, put one thing away and take the next.
- **Everyone sees the same.** What someone does comes from their username and the clock (`doing` in `Character/pose.ts`), so nothing is sent and nothing is stored. It is made up, not what the person is really doing; the camera telling that is a later step.
- With the camera on, the character follows your face as before and the hands rest on the laptop. They also rest while someone is away, and for people whose device asks for less motion.
- **The room is seen from a little higher**, so what's on the desks shows. On a phone your own desk is in the picture now; it was cut off.
- A character's things appear together with the character, not a moment before.
- Looked at in Chrome with a graphics chip, since the test browser has none: every character and outfit, all four backgrounds, 1440 and 390 wide, frame by frame through typing, writing, turning a page and changing over, and with cameras on. Six characters draw at 59 frames a second. Making a character takes about a tenth of a second longer, once.
- Guard: tests/room-doing.spec.ts (arms bend and never stretch; eyes, head, then body; hands stay on the page).
- Setup: none. No database change.

## 2026-12-29 — Every study room has a leader, and one background for everyone (branch room-leader)

- Asked for by the owner: one background for the whole room, that only the leader can change, and a way to hand the lead over.
- **One background.** Each person used to pick their own. A room starts with the background of whoever opens it, and what the leader picks shows for everyone (at once for people on the call, at the next check-in, 15 seconds at most, for the rest). Only the leader has the Background button. The background on your own character is still yours and doesn't change.
- **The leader** is whoever opened the room, marked with a crown beside their name. When they leave, or their page has been gone for 3 minutes, it's the person who has been there longest; that person is told on the picture. Coming back doesn't take the lead back.
- **Handing over:** People, the "..." beside someone, Make leader. It asks first. Not offered for someone who is away.
- **Removing people belongs to the leader now**, not to whoever opened the room, so there is always one person who can. That includes undoing it by inviting them again.
- Two people who blocked each other: neither sees the other as leader, and neither can hand the other the lead.
- `room_leader()` works out who leads each time it's asked; `live_rooms.leader` only notes it. The check-in that passes the lead on changes the note only if nobody handed it over in between.
- The page works without the database change too: then everyone picks their own background, as before.
- Changed tests, on purpose: tests/room-camera.spec.ts says "by its leader" where it said "by the person who opened it".
- The database rules were run against a throwaway Postgres (46 checks): who may pick, hand over and remove; leaving, coming back, going quiet; blocks; a deleted account; a room that was open before the change; nobody reaching the tables or helpers directly.
- Guard: tests/room-leader.spec.ts.
- Setup: run `room_leader_migration.sql` before merging.

## 2026-12-29 — The room's bottom bar uses the whole row, with the timer in the middle (branch room-bar)

- Asked for by the owner: the timer and its subject in the middle of the bottom row, and the row spaced better. The buttons sat in one clump with empty space on both sides.
- **Three parts.** Left: what you send (mic, camera, sound, you). Exact middle: your timer. Right: the room (people, background) and what opens beside it (tasks, chat), then Leave at the end, in red. The timer used to float over the picture.
- Start timer is the blue button, as the main thing to do there. Finish waits one second before it can be pressed: it appears where Start was, and a double click ended what had just begun.
- Where the row gets narrow: smaller buttons, then pictures only with the words read out, then the timer gets a row of its own above the buttons (phones, and small windows). Leave stays at the top right on a phone.
- **Fixed: back in the room your mic could show as on while the others didn't hear you, for up to 15 seconds.** Two check-ins left within milliseconds, "mic off" and then "mic on", and the older one could reach Soma last. They go one after the other now, each saying how things are when it goes (`inTurn` in `rooms.ts`); one that hangs holds up the next for three seconds at most.
- Pop-ups and the phone's chat are placed from the picture's own row, so the bar can be any height.
- Changed test, on purpose: "at 1024/800 wide the name, the timer and the bar have room" in tests/room-layout.spec.ts checked the timer against the room's name on the picture. It checks the bar now, at four widths, with a long class name.
- Guard: tests/room-layout.spec.ts; tests/room-voice.spec.ts ("check-ins go one after the other").
- Setup: none. No database change.

## 2026-12-29 — The room fills the window; the map zooms with the scroll wheel; less text on the map and Friends (branch room-layout)

- Asked for by the owner, page by page. Leaderboard, Messages and Your character stay as they are.
- **A study room is the whole window next to the sidebar.** One bar at the bottom, as in a video call: mic, camera, sound; You, People, Background; Tasks, Chat; Leave. You, People and Background float above their button and close on Escape, a click outside, or the button again (`Rooms/Pop.tsx`). The You pop-up stays mounted out of sight, because the face is read from the picture in it.
- **What others can see and hear** is a pop-up that opens by itself the first time only (`roomExplained` in settings), then from the (i) beside the room's name. When your real camera is on, that is still always said on the picture, with the way back.
- **Your tasks beside the room, above the chat** (`Rooms/Work.tsx`): the same open tasks as Tasks, plus Canvas work without a task, soonest due first. Checking one off does what Tasks does, with an Undo. Only you see it. The line between the room and the side drags, or moves with the arrow keys, and keeps its width in this browser (`soma_room_side`, a number only). On a phone one of them covers the room at a time, and none at first.
- **Desks are empty until someone sits down.** Whoever joins has their own laptop and mug, gone when they leave or show their real camera (`things` in `three/sets.ts`, so desks can be customized later). The desks further back stand on steps; they floated.
- **The map fills the page and the scroll wheel zooms it**, at the pointer. The rules open from "How land is won" in the score card.
- **Add a friend is behind a button** at the top of Friends. `/friends?add` opens it, and the links that mean adding go there.
- The help button hides in a room, where it covered the bar.
- Changed tests, on purpose, because what they checked was changed: tests/school-map.spec.ts (a plain scroll zooms the map instead of moving the page; the rules are opened first), tests/friends.spec.ts (Add a friend is opened first; the dashboard's "Add" goes to `/friends?add`), tests/messages.spec.ts (the chat is open beside the room from the start, so it's closed first to see its count; You is a pop-up, not a tab), tests/room-camera.spec.ts (what others see is opened first), tests/room-voice.spec.ts (the edge measured is the pop-up's).
- Guard: tests/room-layout.spec.ts, and "the rules are out of the way" in tests/school-map.spec.ts.
- Setup: none. No database change. The background is still only for you; one for everyone, chosen by the room's leader, comes next and needs a database change.

## 2026-12-29 — Study rooms: change your character without leaving, and come back connected (branch room-character)

- Reported by the owner: a friend changed their character during a call, which took them out of the room, and coming back took a while before the mic and camera worked again.
- **"Change your character" opens beside the room** (the You tab), not on its own page. Voice, camera and face go on. The others get the look you settle on, half a second after your last pick, not each one you try. The picker is the same one as on Your character (`Character/Choose.tsx`), without the Scene tab: a room has its own places.
- **Going to another page no longer hangs up.** You stay connected for two minutes (`keep` in `roomLine.ts`, `keepSeat` in `rooms.ts`). While you're away nobody hears or sees you and you hear nobody: the mic, the camera and the real picture are let go of, so the browser's sign goes out too. Back in the room, mic, camera and the real camera are on again as you left them, without setting up a new connection.
- The real camera comes back only if it was on show when you went, and only once. If the camera doesn't start, or you turn it off, showing your face is asked again.
- It hangs up at once when you leave, are removed, log out, another account signs in, or voice may not be used (the monthly limit). After two minutes it hangs up and stops saying you're there; the room lets go of the seat as before.
- Measured in a real call between two browsers through Cloudflare. Before: the others had the voice back after 5.4 seconds and the camera after 5.2, and both had to be pressed on again by hand. After: voice 0.7 seconds, camera and face 0.8, by themselves.
- What data costs while away counts towards the same limit as before.
- Privacy says so, in the app and in `public/`.
- Guard: tests/room-voice.spec.ts (from "you change your character beside the room"), tests/room-camera.spec.ts ("back from another page").
- Setup: none. No database change.

## 2026-12-29 — Pages open whole, a password for Google accounts, and a polish of everything under "Together" (branch together-polish)

- Asked for by the owner: logging in with email and password after signing up with Google, everything on a page appearing at once, and a fine-tuning of the new pages, starting with Messages.
- **An account made with Google can also have a password.** Settings, Profile says "Add a password" where it said "Password is managed by Google." Google keeps working. "Forgot password, or never set one?" on the login page does the same by email, and a login that doesn't match says so. Supabase doesn't list an added password as a way to sign in, so Soma notes it on the account (`password_set`).
- **The emailed password link now opens on the box for the new password.** It used to land on plain Settings: Supabase says "this is a password link" once, before the page listens. It's noted while the address is read now (`passwordLink` in `lib/supabase.ts`).
- Two accounts with different email addresses are not merged. Supabase links Google and a password by itself only when the address is the same.
- **What a page showed last time is there at once** (`src/lib/lastSeen.ts`), and the server's answer replaces it: friends, who you wrote with, rooms, the race, your team, your plan, this month's Soma, invite count, connected calendars. It belongs to one account: another account signing in, signing out, or "Clear local Soma data" clears it. Kept 14 days at most. **Nothing is decided from it**: the paywall, limits and popups wait for the real answer (`useSubscription`, not `useShownSubscription`). What was written in messages is never stored; who was studying is dropped after two minutes.
- The sidebar has its whole "Together" list from the start, so it no longer grows while you look. The first visit on a device shows quiet grey rows instead of an empty page (`shared/Waiting.tsx`).
- Settings knows your name and email from being signed in, and reads the Memory notes before you open that section.
- **Messages.** A hovered message is a rounded row inside the list with its "..." inside the row; it used to cut through the outline and hang over the edge. The outline when moving by keyboard goes round the list only. Your own letter shows instead of "Y". On a phone the help button no longer sits on Send while a conversation is open.
- Friends: your friends come first and Add a friend is beside them (first when you have none). One picker (`.seg` in `shared/ui.module.css`) for Friends, Rooms, Character, Leaderboard and Map, with bigger targets on a phone. "Add more Soma" is a Soma button; it was the browser's grey one.
- Privacy says what is kept in the browser, in the app and in `public/`.
- Changed test, on purpose: tests/signup-email.spec.ts expects the new sentence for an email that already has an account (it mentions Google now).
- Guard: tests/open-whole.spec.ts.
- Setup: none. No database change.

## 2026-12-29 — Study rooms: real camera, removing and reporting someone, and the legal text (branch room-camera)

- Part D, the last part of the study rooms. **Still off on somastudy.app** until `ROOMS=on`.
- **Your real camera**, free for everyone for now (the owner's decision, 2026-12-29; it was built for paid plans first). To make it part of Soma Premium: set `ROOM_CAMERA` to `paid` in Vercel and redeploy. Then it needs a plan that has AI, a trial counts while it lasts, and characters and voices stay free. The Terms and the billing page say it may be either, so they don't need to change. It's off until you press "Show my real camera" and say yes to a question that names what others will see. Your picture then sits at your desk, for you too, with "Everyone here sees your real camera" and "Back to my character" on the room itself. Switching back, turning the camera off, leaving the page and losing the connection for good all stop it. What's sent is a copy of the camera's picture that is ended each time, so the browser stops it, not just Soma.
- **The server decides, not the page.** `api/room.ts` (`cam`) checks the monthly limit, and the plan when that's needed, before Cloudflare hears anything, and refuses a picture slipped in with the mic. Others are only told to receive a camera the server said yes to (`has_cam`). Asked before anything is set up, so a no doesn't disturb the voices.
- **What it costs.** Sent at 480 by 360 at most, 15 pictures a second, 200 kb a second. With a lot of movement the browser makes it smaller by itself (240 by 180 in the test call). In a real call: 23 KB a second received with a voice, counted as 44. Cameras stop at **500 GB** of the 31 days, so voices and characters always have the other 300 before everything stops at 800. Four people who all show their camera use about 1 GB an hour.
- A camera that stops sending doesn't leave a frozen face: after 4 seconds the character is back (`three/screen.ts`).
- **The People tab** (it was Invite) lists who is here and who was here while you were. Anyone can report or block; whoever opened the room can remove. Someone removed can't come back to that room, unless the person who removed them invites them, and is told they were removed. Their connection is closed at Cloudflare, also when their page is changed to stay (cut off in 3 seconds).
- Reports go through the server to the owner's inbox, like message reports. They say whether the mic and real camera were on, and what the reporter wrote. Discord hears only that there is one. The reported person isn't told.
- Fixed on the way: turning your mic or camera on told the others to look before Soma knew, so they could go on seeing the old way for up to 15 seconds. They're told after now (`changed` in `roomLine.ts`).
- Privacy, Terms and Data deletion now cover rooms, voice, the face reading that stays on the device, real cameras and Cloudflare, in the app and in `public/`.
- Changed tests, on purpose: the Invite tab is called People (tests/rooms.spec.ts, tests/messages.spec.ts). What they check is the same. The camera test in tests/messages.spec.ts waits up to 20 seconds instead of 5: under load the page stood still for up to 10 while the face model loaded, also without this change.
- Not here: blurred backgrounds, sharing a screen, choosing not to receive cameras, and the pricing page (it should mention the camera when rooms open).
- Guard: tests/room-camera.spec.ts. Run outside the repo: 79 checks of who may send, see, remove and report on a throwaway database; on a real Postgres, 60 people removed at the moment they walked in, and 20 people doing everything at once for 40 rounds; two real browsers showing each other a camera through Cloudflare.
- Setup: run room_camera_migration.sql **before** this is merged (run on production 2026-12-29).

## 2026-12-29 — Messages: write to a friend, and chat in a study room (branch room-chat)

- Asked for by the owner: "a chat system, similar to discord where you can chat within study rooms and dm people".
- **Direct messages** are at `/messages`, under "Together": your conversations, then friends you haven't written with. A count shows in the sidebar, and Friends has a Message button. **Not behind a switch**: it's part of Friends, so it opens for everyone once messages_migration.sql has run. Until then there's no Messages page and no chat.
- **Room chat** is a tab beside the room, and stays hidden with the rooms until `ROOMS=on`. While it isn't open, a message shows under that person's name for 8 seconds, and the tab counts it.
- Who can write to whom. A direct message goes to a friend, never a stranger. When a friendship ends both can read and neither can write. After a block, whoever blocked no longer has the conversation; for the other it looks the same as an ended friendship. In a room neither sees what the other writes.
- What is kept. Direct messages until someone deletes theirs or either account goes. Room chat goes with its room (`room_tidy`: rooms unused for 15 minutes, the next time anyone makes a room or sends a message). People who join later see what was said before; the empty chat says so.
- Reports go through the server (`support-send` with `report`), so nobody can report as someone else or make up what was written. The database copies the message to `message_reports` and into the owner's inbox. Discord hears only that there is a report, not what was written.
- Text stays text. Only `http(s)` addresses become links, shown in full. Characters that hide or turn text around are taken out. 1,000 characters, 30 a minute, 2,000 a day.
- Each message has a key made by the page, so trying again after a lost connection never sends it twice. One request at a time per conversation, so an answer never undoes a newer one (`useTalk`).
- How it arrives: an open conversation asks every 3 seconds and gets "same" back when nothing changed; the list every 30 (10 on the page). In a room with voice on, the sender's page tells the others to look now, so it's there in 0.2 seconds. No new service and nothing extra to pay. Supabase's live connections were not used: they are capped by plan and would need the security headers opened up.
- The room's side panel has tabs now (Chat, You, Invite), and the camera has a button in the room beside the mic. It opens on Chat when others are there, on You when you're alone. The camera's picture stays on the page, out of sight, behind the other tabs: the face is read from it (a test guards that). Two tests click a tab first because of that (tests/rooms.spec.ts, tests/room-voice.spec.ts); what they check is the same.
- Privacy, Terms (how to treat people) and Data deletion say what messages do. Voice and the rest of the rooms come with part D.
- Not here: group messages, reactions, pictures and files, editing, "seen", and a notice outside Soma for a new message.
- Guard: tests/messages.spec.ts. Run outside the repo: 88 checks of who may read, write, delete and report on a throwaway database; 20 people joining, writing, leaving and tidying at once on a real Postgres (no errors), first messages sent at the same moment and one message sent three times at once, 40 rounds each; and two real browsers writing, reporting and blocking.
- Setup: run messages_migration.sql.

## 2026-12-29 — Study rooms: voice, characters that move for everyone, and the 800 GB limit (branch room-voice)

- Part C of the study rooms. In a room you hear the others, your mic is off until you press it, and your character does for everyone what your face does while your camera is on (or when you "pull a face"). **Still off on somastudy.app** until `ROOMS=on`.
- Goes through Cloudflare Realtime: 1,000 GB a month free, then $0.05 a GB, and Cloudflare has no switch that stops it. **So Soma stops itself at 800 GB.**
  - The count is in our database (`live_room_usage`, `room_beat`), and counted high: 3,000 bytes a second per face received (measured 1,600) and 8,000 per voice (measured 5,000). In a real call it counted 2.4 times what was received. If a browser reports more than that, its number counts, up to a cap, so nobody can shut voice off for everyone with a made-up number.
  - Over the last 31 days, not the calendar month, so it covers any billing month.
  - At 800 GB: no new connections (`room_line` says no before Cloudflare is asked), and open pages hang up at their next check-in, at most 15 seconds later. **The room itself stays open**: seats, characters, names and timers cost nothing. It comes back by itself.
  - If the count can't be read, nobody connects. If a page can't check in for two minutes, it hangs up. If a page receives far more than voices can be, it hangs up.
  - To stop voice by hand at any moment, the one-line SQL is at the top of room_voice_migration.sql.
- What goes out: voice, only while the mic is on, and 16 bytes up to 15 times a second saying what the face is doing (`pack` in `pose.ts`). Never a picture: the server refuses a connection offer with video in it. Mic off lets go of the microphone, so the browser's own light goes out. Nothing is recorded.
- A browser never talks to Cloudflare's API. It asks `api/room.ts`, which asks the database who may be connected to whom. Connection ids and keys never reach a browser. This is server function 10 of Vercel's 12.
- **Nobody can stay and listen after leaving.** When someone leaves, loses their seat, or opens the room in another tab, the next person's page has the server close the old connection at Cloudflare. After a block, both sides stop receiving each other. Tested by changing a page so it stays connected after leaving: cut off in 7 to 9 seconds.
- Without a camera a character's mouth moves with its voice, and whoever is talking has their name outlined. Without either it reads, as before. In a background tab the camera isn't read, so the character goes back to reading; the voice goes on.
- One person at a time can hold Cloudflare's "reply" on a channel, used to say "I'm here"; taking it from someone who already hung up takes Cloudflare 5 seconds, so it's given back at once (`said`).
- Known: only UDP gets through, so on a network that blocks it the page says voice couldn't connect. Cloudflare's relay (TURN) would solve that and shares the same free 1,000 GB; not added until a real campus network needs it.
- Going to another page in Soma ends voice, as it already gave up the seat after 3 minutes.
- `room_beat` is replaced by one that takes two more values (the old call still works) and `room_here` says whose mic is on.
- Guard: tests/room-voice.spec.ts (the server's decisions, the limit, the mic, what is sent). Run outside the repo: 61 checks of the count, the limit and who may be connected on a throwaway database; joining, leaving, connecting and sweeping all at once for 20 people on a real Postgres; and two real browsers with real speech through the real Cloudflare, including pretending 799.9999 GB were used: both hung up within 15 seconds, received 0 bytes after that, and couldn't reconnect.
- Setup: run room_voice_migration.sql. `CLOUDFLARE_ROOMS_APP_ID` and `CLOUDFLARE_ROOMS_APP_SECRET` are in Vercel already. Before `ROOMS=on`: Privacy and Terms (part D).

## 2026-12-29 — Study rooms: making, joining and inviting (branch rooms)

- Part B of the study rooms, from the "Mirror" mockup the owner picked. `/rooms`, under "Together": the rooms open at your school, invites, and "Make a room" named for a class. In a room the page is the room: up to six characters at desks in 3D, you at the front, with each person's subject and time under them, your own timer, your camera (seen only by you) and your friends to invite.
- **Off on somastudy.app** by the same `ROOMS=on` switch as the characters.
- **No voice, and nobody else sees your character move yet** (part C). The camera is read in the tab as on `/character`; nothing is sent to anyone, and nothing here uses Cloudflare or can cost money.
- Who gets in: a school email checked with a code (the school team) and a username. A room is open to its school or by invite only. Only someone in a room can invite, and only their own friends, from any school. After a block neither person is put in a room with the other; the room just isn't there for them.
- What others see. Before joining: the room's name, how many are in it, their characters, and which of your own friends. In the room: name, username, school, character, and the subject and time while the timer runs, unless "Show friends when I'm studying" is off. Never a task, grade, email or account id.
- The database decides everything (`study_rooms_migration.sql`): three tables the app can't read, five functions it can call. Joining locks the room, so six seats are six people. An open page says "still here" every 15 seconds (`useBeat`); after 90 seconds of quiet the character sleeps ("Away"), after 3 minutes the seat is free. Browsers slow a background tab to once a minute, which is why it isn't shorter. A room with nobody in it isn't listed and is deleted later. No history is kept.
- Going to another page keeps the seat for 3 minutes; Leave gives it up at once. The timer keeps running either way.
- `/rooms` has its own timer in the header, so the floating one stays away there (`TimerOverlay pill={false}`).
- People keep their desk while others come and go (`seatUp`); only someone new, or in new clothes, is drawn again (`room()` in `three/view.ts`). Where the room is (library, night window, cafe, plain) is each person's own choice and isn't shared.
- Not here yet: the "Pull a face" buttons and the numbers a room would get, from the mockup. They come with part C, when there is something to send.
- Deleting an account takes the student out of rooms and deletes their invites (`_deleteUserData.ts`; Data deletion says so). Privacy and Terms come with part D, before `ROOMS=on`.
- Guard: tests/rooms.spec.ts. tests/friends.spec.ts now expects "Study rooms" in the sidebar’s Together group (changed on purpose), and the camera test in tests/character.spec.ts waits for the page’s own plan check before watching what is sent (on a busy computer that check sometimes counted as "sent"). The migration was run against throwaway databases, not kept in the repo: 93 checks of who may see, enter and invite, each limit, and running it twice; 20 people joining six seats at the same moment, 40 times, on a real Postgres; and two real browsers meeting in a room.
- The live database already has `study_rooms`, `room_members`, `room_messages`, `room_bans` and `room_reports`: an older chat version, empty and used by nothing in this repo. Left alone, so the new tables are `live_rooms`, `live_room_people` and `live_room_invites`.
- Setup: run study_rooms_migration.sql. Until then the page says rooms aren't open yet.

## 2026-12-29 — Your character, for study rooms (branch characters)

- Part A of the study rooms, from the character mockup on `design-lab`. `/character`, under "Together" in the sidebar: six creatures, their color, eyes, glasses, hat, top and the place behind them, with a live 3D preview. "Try it with your camera" makes it follow the student's face.
- **Off on somastudy.app** until `ROOMS=on` is set in Vercel and it is deployed again (`config/rooms.ts`, `features.rooms`). On in development and on previews. The rooms themselves (parts B to D) will use the same switch, so everything can be taken down at once.
- The camera is read in the tab by a face model Soma serves itself (`three/tracker.ts`, MediaPipe). What comes out is the fifteen numbers in `Face` (`pose.ts`). No picture is sent, stored or logged, and in this part the numbers aren't sent either. Off until asked for, off again on leaving the page.
- On a slow computer the face model rests for longer than it worked, so the page still answers a click (`timed` in `three/tracker.ts`).
- Saved on the account as one short word (`settings.character`), read back only through `readSelf`, which refuses anything it couldn't have written. One save at a time and only the latest look (`useCharacter.ts`). `loadTokens` brings it to other devices the way it does the colors. Deleting the account deletes it with the settings.
- A top starts in the student's school color. No bears or trees: those are the schools' mascots.
- Security headers, on every page because Soma is one page to the browser: `camera=(self)`, so Soma may ask for the camera (the browser still asks the student, and other sites still can't), and `'wasm-unsafe-eval'`, so the face model may run. `'unsafe-eval'` stays off.
- Where a browser can't draw 3D quickly, a letter stands in, the choices still work, and the camera isn't offered.
- New packages: `three` (drawing) and `@mediapipe/tasks-vision` (face model). Both load only on this page; the model's files (about 23 MB before compression) only when the camera is turned on.
- Before `ROOMS=on`: Privacy and Terms have to say what rooms do (part D).
- Guard: tests/character.spec.ts (saving, junk, failed saves, the switch, every creature drawn, and the camera under the live site's own headers: on only when asked, nothing sent, off on leaving).
- Setup: none yet.

## 2026-12-29 — The school map (branch school-map)

- Slice 10 of the school-competition redesign, from the mockup and the five rules the owner approved. `/map`: the lower 48 as tiles 8 km a side, each school's land growing out from its campus, with a slider and "Play the season" over every week so far. Follow zooms out as the land grows; Bay Area, California and US are one tap, and drag, pinch, + and −, and the arrow keys work too. A plain scroll moves the page; Ctrl or Cmd with it zooms.
- **Off on somastudy.app** with the leaderboard, by the same switch (`SCHOOL_RACE=on`, `features.school_race`).
- Uses only what `school_race()` already answers: whole hours per school and week. Nothing new is stored, asked for or shown about a student. The land is worked out in the browser (`src/lib/schoolMap.ts`), so the same hours give everyone the same map.
- The rules: an hour is a tile, nearest to campus first; each school grows around the other; a finished week's winner takes border tiles, more for a bigger win; once the country is full, land goes back to a school that earned more than it holds; the 21 tiles nearest a campus are there from the start and are never taken.
- **An hour is a tile** (new here). The mockup sized the land from the season's final total, which nobody knows while it runs. A fixed rate keeps past weeks as they were. It takes about 280 hours to cover the Bay Area, 6,400 for California and 122,000 for the lower 48.
- The map must not depend on whose school comes first: the race puts the student's own school first, `mapSeason` sorts them again. While either school's hours are hidden (under 5 people), neither grows, or the other would look like it was winning.
- The week being counted has no border fight yet. It happens once the week's last day has passed.
- Tiles are from the US Census Bureau's 2010 boundaries (public domain), in `src/data/usTiles.ts`. Alaska and Hawaii aren't drawn. A new school needs its campus in `CAMPUSES`. Names and colors only: no logos, seals or mascots.
- Sidebar: Leaderboard, Map, Friends and the school team sit under their own heading, "Together", below the rest, as in the mockup (owner, 2026-12-29). A new page with other people in it goes there. The heading shows as soon as one of them does; collapsed it keeps its space so the icons don't move, and the phone's bar leaves it out. Guard: tests/friends.spec.ts, "sit together under their own heading".
- Guard: tests/school-map.spec.ts (each rule, the same map for both schools, past weeks staying put, and the page).
- Setup: none.

## 2026-12-29 — Friends, and the Friends online widget (branch friends)

- Slice 8 of the school-competition redesign, from the mockup on `design-lab`. `/friends`: pick a username, add people, answer requests, and see who is studying, on what and for how long. "Friends online" is an ordinary widget in Customize, not on the dashboard until a student adds it. The sidebar shows how many requests wait.
- What a friend sees: name, username, school team, and while the timer runs, the subject and the time. Never a task, grade, calendar or email. Nothing at all until the student picks a username, and nothing about studying while "Show friends when I'm studying" is off. A timer left on stops showing after 4 hours.
- Three ways to add. **Username:** the other person accepts. **Invite link** (the same `?ref=` link as before): a new sign-up is a friend straight away; someone already on Soma lands on `/friends` and confirms with one tap (`claimPendingRef` answers with the code, `lib/friends.ts` keeps it for the tab). Free weeks still count new sign-ups only. **Contacts:** only where the browser has a contact picker (Chrome on Android), hidden elsewhere. Each person picked gets a text or email to send with the link; no contact is ever sent to Soma.
- Different from the mockup, on purpose: a username has to be typed whole, so nobody can page through who is on Soma; looking someone up doesn't show their school; and Contacts doesn't say who is already on Soma, because that would let anyone check whether an email has an account. Initials instead of the characters, which are on hold with the study rooms. No Join button, for the same reason.
- Usernames: 3 to 20 letters, numbers, dots or underscores. `jordan.k`, `jordan_k` and `jordank` are one name, so nobody can pose as another. Names like Soma's own, a school's or a slur are refused.
- Removing, ignoring and blocking are silent. Someone you removed can't get back in with your old link: it becomes a request. After a block neither can find the other.
- The database decides everything (`friends_migration.sql`): the four tables can't be read from the app, which may call four functions. They never return an account id or email. Apps a student connects can't call them. Limits: 60 look-ups and changes an hour, 50 waiting requests, 200 friends.
- Deleting an account deletes its username, friends, requests and blocks (`_deleteUserData.ts`). Privacy and Data deletion say all this.
- Guard: tests/friends.spec.ts. The migration was run against a throwaway Postgres (PGlite), not kept in the repo: 96 checks of who may see, find, add and block whom, each limit, and running it twice.
- Setup: run friends_migration.sql. Until then there is no Friends in the sidebar.

---

## 2026-12-29 — iPhone app, first part: sign in, today's plan, the focus timer (branch ios-app)

- Asked for by the owner. A native SwiftUI app in `ios/`, same accounts and data as the website: sign in with email or Google, the plan for today and six days on with check-offs, and Focus with a Live Activity (Lock Screen and Dynamic Island, where Pause works too). School colors, light and dark, follow slice 6. iOS 17.4 and up, iPhone only, no outside Swift packages.
- **One brain.** What's on the plan, what a check-off does and what missed work does come from the website's own files. `src/native/core.ts` bundles them, and the app runs that in a web view that's never shown (`SomaCore.swift`). Don't write planning rules in Swift. A change to `readPlan`, `setTaskStatus`, `setSittingDone` or `rescheduleTasks` reaches the app only in a new version of the app.
- The timer is native, in `ios/SomaKit/FocusSession.swift`, and follows TimerContext.tsx rule for rule: the shared `active_timer` row, the order things are saved in, session ids (the leaderboard counts by them), pauses, the 30-minute stop. Change one, change the other. A session finished offline stays on the phone until it's saved, once.
- Sign-in lives in the Keychain on that phone only. The bundled code gets a token per request and stores nothing; the Canvas link never reaches the phone's copy of the settings.
- A lapsed subscription closes the app as it does the website, in words only: Apple restricts pointing at payment elsewhere.
- Not here yet: signing up, resetting a password, Deadlines, Tasks, the AI, the leaderboard, notifications. Checking off work that ran past its block doesn't yet offer to move what follows, as the website does.
- `npm run ios` opens it in the simulator with a real account, `npm run ios -- demo` with a made-up student, `npm run ios -- test` runs its tests. The key it needs is the website's public one, copied from `.env.local` into a file that isn't in git. Nothing on the website changes; `ios/` isn't uploaded to Vercel.
- Guard: tests/iphone-core.spec.ts (in `npm test`: the shared code as the app gets it), ios/SomaKit/Tests, ios/SomaUITests (against `ios/tests/server.mjs`, never the real Soma).
- Setup: for Google sign-in, add `somastudy://signed-in` to Supabase → Authentication → URL Configuration → Redirect URLs. An Apple Developer account before it can go on anyone's phone through TestFlight or the App Store. No migration.

## 2026-12-29 — School colors (branch school-colors)

- Slice 6 of the school-competition redesign, Theme B from the mockups. A student whose university is UC Berkeley or Stanford sees Soma in their school's colors: a solid sidebar, tinted pages, and the school's color on buttons and links, light and dark. Everyone else sees Soma's blue, exactly as before.
- Settings → Appearance → Colors: Soma blue, Berkeley or Stanford, for anyone. Saved on the account (`settings.colors`), so other devices follow. Nothing saved, or `'school'`, follows the university they told us; picking their own school stores `'school'`, so changing universities later changes the colors too. A school email isn't needed for colors, only for the leaderboard.
- Schools are data in `src/lib/schoolColors.ts`, matched on the university's exact name. The leaderboard reads the same list. `useSchoolColors` puts `data-colors` and the `--school-*` values on `<html>` only while the app itself is on screen; `index.css` derives the usual tokens from them. The landing page, sign-in, pricing, team and legal pages keep Soma's colors.
- In new styles use the tokens, never Soma's blue by its value, or that spot stays blue for a Berkeley or Stanford student. For a light tint: `color-mix(in srgb, var(--accent-wash) N%, transparent)`. Course colors and red for danger don't change.
- `loadTokens` copies the account's university and colors into this browser's copy, but not after a failed read, nor over a pick made meanwhile. Another account signing in here starts without them (`claimLocalCache`). Saving light or dark in Settings no longer writes back an old university.
- Names and colors only: no logos, seals or mascots.
- Guard: tests/school-colors.spec.ts (whose colors, failed reads and saves, other accounts, pages outside the app, contrast of 4.5 to 1 in both schools' light and dark, 390px).
- Setup: none. Berkeley and Stanford students see the change as soon as it's live.

## 2026-12-29 — Berkeley against Stanford: the leaderboard and the Rivalry week widget (branch leaderboard)

- Slice 7 of the school-competition redesign, matching the mockup on `design-lab`. `/leaderboard`: this week's and the season's hours for both schools, who leads, what the student added and their share, every week so far, what counts, and when each school is in session. "Rivalry week" is an ordinary widget in Customize, not on the dashboard until a student adds it.
- **Off on somastudy.app** until `SCHOOL_RACE=on` is set in Vercel and it is deployed again (`config/schoolRace.ts`, `features.school_race`). On in development and on previews. Off means no page, link or widget, and nothing is asked of the database.
- The database works everything out (`school_race_migration.sql`). The app can call one function, `school_race()`, which answers with whole hours per school and the student's own time. It never returns another student's id, address or hours. A school's hours stay hidden until 5 of its people have joined, so a total can't be read as one person's. Apps a student connects can't call it.
- What counts: time from the timer (its sessions have their own kind of id, `TimerContext.tsx`; keep that if session ids ever change), on days when both schools are in session, from the moment the school email was checked, on the day the session started in Pacific time. At most 4 hours a session and 10 a day; two sessions at once count once; saved within 3 days of ending. A week is final one week after it ends.
- `created_at` on `timer_sessions` is now stamped by the database when the app saves, so a session can't be made up for a day long past.
- Term dates are rows in `school_terms`, from registrar.berkeley.edu and studentservices.stanford.edu. A new school or term is new rows, plus a name in `schoolTeam.ts` and colours in `schoolColors.ts`.
- Names and colours only: no logos, seals or mascots. Privacy says what is shown.
- Not here: streaks and badges from the mockup, and school colours across the app (slice 6).
- Guard: tests/school-race.spec.ts. The migration was run against a throwaway Postgres (PGlite), not kept in the repo: each limit above, a faked save time, final weeks, the 5-person rule, who may call what, and 720,000 sessions from 2,000 students (4 ms a view, 0.4 s once a minute).
- Setup: run school_race_migration.sql. Until then the page says the race isn't open yet. `SCHOOL_RACE=on` when it goes public.

## 2026-12-29 — Setup waits for you, and asks for one thing from Canvas (branch setup-resume)

- Reported by the owner, testing sign-up: it seemed to need a Chrome extension, and leaving partway then coming back, setup was gone.
- Setup was offered only in the first five minutes after the account was made, and kept its place only in that tab. Coming back later marked it finished without saying so (`App.tsx` `checkOnboarding`). Of 17 accounts made since November, 10 never finished. Now an account made since 2026-11-01 gets setup until it finishes it. Older accounts without it are still marked done quietly.
- Each step is saved on the account as it's reached (`settings.setupStep`, with the birth year, education and university), so it picks up on the same step on any device, says "Welcome back", and doesn't ask the birthday again. Only the birth year is kept, as the page says. `setupStep` goes away when setup is finished.
- If settings can't be read, setup doesn't open: a finished student is never sent back to it.
- Sign-up no longer mentions the extension. The calendar link does the job on any device. The extension stays on an empty Deadlines page and in Settings → Integrations, for grades and what's been handed in, which the link doesn't carry.
- Tests changed on purpose: regressions.spec.ts "onboarding asks for the Canvas link" expects no Chrome extension; the two onboarding.spec.ts tests that guard another person's Canvas now check it on Deadlines, where the extension is still offered.
- Guard: tests/onboarding.spec.ts, "Leaving partway" (fail without the change).
- Setup: none.

## 2026-12-29 — How long work takes, learned from finished work (branch time-estimates)

- Slice 5 of the school-competition redesign. The old guess was one average of whatever was logged in the course, or an hour. The new one is a range plus the length Soma plans with, from tasks the student has finished: the same Canvas group, else the same kind of work in the course, else the course, else that kind anywhere. Under three finished: what that kind usually takes, scaled to the student's pace. No AI. How it works is written at the top of `src/lib/estimator.ts`.
- From PR #33: `estimator.ts`, `estimateContent.ts`, `estimateCalibration.ts`, unchanged, and their tests. The extension panel, forecast, scheduler and Pro parts of that PR stay there. Scaling by an assignment's size and correcting past misses are in those files but the app doesn't turn them on.
- `src/lib/estimates.ts` is the app's one way in. `planIt.estimate` is gone; Tasks, a task's page, Plan it, the brain dump, the scheduler and Catch up all use it, so they agree.
- `kindOf` is now the estimator's: it also knows Spanish, Korean and discussions, "Exam review" is no longer an exam, and "Final project" is a project. It also names the kind saved on new tasks.
- What students see: "Soma's guess: 1–2h · Based on your last 5 labs in Physics" where it said "1h, a guess". A length the student set is never changed. Tasks with no length set may get more or less time than before.
- Fixed on the way (it was in the PR's version): checking a block off asked about that task alone, without the student's other work, so it could be measured against a typical lab instead of theirs and be finished too soon or too late (`tasksFrom`'s `past`).
- Checked on real finished work: 160 tasks from 2 students, each guessed only from what was finished before it began, no names or titles read. Average miss 67 min before, 60 after; middle miss 39, now 32; the range held the real time 57% of the time (the old guess had no range). Where there is no past work like it to go on, it did a little worse than the old guess (89 min against 79, 26 tasks): too few to say, so a new student's lengths are unproven. Run it again once more students have history.
- Tests changed on purpose: plan-it.spec.ts lost its test of the old guess (replaced in estimator.spec.ts); brain-dump.spec.ts expects 1 hr 30 min for a first problem set, not 1 hr. tasks-page.spec.ts "a task with a guessed length" focuses 1h 30m, not an hour; ai-plan-changes.spec.ts gives its project a set length, since a project with none now gets more than its one 2-hour block. PR #33's tests of the extension, the Pro switch and saved predictions were not taken.
- Guard: tests/estimator.spec.ts, content-estimates.spec.ts, adaptive-estimates.spec.ts.
- Setup: none.

## 2026-12-29 — Every account has an invite link; link tags are gone (branch invite-links)

- Slice 4 of the school-competition redesign, and the owner's call: `?ref=ig`-style links made things more complicated, and setup already asks how they heard about Soma. So that answer is the only record of where a student came from, and `?ref=` only ever means a friend's invite.
- Removed: `src/lib/signupSource.ts` (link tags, utm, referring site, first page) and everything that called it (`App.tsx`, `AuthScreen.tsx`, `schoolTeam.ts`; `_schoolTeam.ts` saves no utm). This replaces the 2026-12-05 entry and the link-tag part of the entry below. Rows saved before stay as they are; `signup_attribution` now only takes the answer (`signupAnswers.ts`). A tagged link still opens the site, it just isn't noted.
- `signup_sources.sql` groups by invite, else the answer, else "no answer". `school_waitlist_counts.sql` lost its utm column.
- Every account has an invite code: `referral_codes_for_all_migration.sql` gives one to accounts without (37 of 44) and to each new account as it is made (a trigger on `auth.users`; if it fails the sign-up still goes through, and the invite card makes the code as before). Codes already shared don't change.
- Fixed: `?ref=reddit` or `?ref=tiktok` after a friend's link replaced the friend's code, so the friend got no credit. Only a code Soma makes is kept (`captureRef`).
- `referral_signups.sql` (read-only): per student, friends who joined with their link, how far those friends got, team waitlist joins, free weeks.
- Privacy and Data Deletion say so.
- Tests changed on purpose: `signup-source.spec.ts` is deleted with the feature it tested; school-team.spec.ts expects a friend's code and no utm; onboarding.spec.ts expects no `signup_attribution` row at all without an answer (stricter).
- Guard: tests/referrals-support.spec.ts "only a friend's code is kept from a link". The migration and both reports were run against a throwaway Postgres (PGlite), not in `npm test`.
- Setup: run referral_codes_for_all_migration.sql.

## 2026-12-29 — See how far new students get, per source (branch activation)

- Slice 3 of the school-competition redesign: for each source, how many sign-ups connected Canvas, had a first plan and saved a first study session.
- `activation_events` (`activation_events_migration.sql`): one row per student and first time, date only. The database notes it itself (triggers on `todo_sessions`, `timer_sessions`, `canvas_snapshots` and `settings.data.canvasFeed`), because blocks are saved from a dozen places plus the Claude connector. If noting one fails, the student's save still goes through. Nobody reads or writes the table from the app. Older students are filled in from what they still have. A session typed in by hand counts as a study session: Soma stores both the same way.
- Fixed in `signup_sources.sql` (read-only report): it ignored the answer to "How did you hear about Soma?", so most sign-ups read "direct" (now "said tiktok" when there was no link tag, and a `they_said` column); it counted finishing setup as being active (`email_preferences`); an invite that wasn't claimed showed its raw code. `activated` is now called `active`.
- Fixed: an email sign-up lost its source when the confirmation link opened in another browser, which is the normal case from Instagram's or TikTok's own browser. A tagged source now also travels on the account (`user_metadata.source`), as the invite code already did, and is checked again when read back (`signupSource.ts`, `AuthScreen.tsx`).
- Checked: every account made since tracking began on 2026-12-05 has a source row.
- Privacy and Data Deletion say so; `activation_events` added to `USER_TABLES` (it also cascades).
- Guard: tests/signup-source.spec.ts (the last two), tests/delete-account.spec.ts. The migration and report were run against a throwaway Postgres (PGlite), not in `npm test`.
- Setup: run activation_events_migration.sql. Until then only the three new report columns are missing; the app doesn't use the table.

## 2026-12-29 — Paste one Canvas link and the week is planned (branch first-setup)

- The Canvas calendar link is back (it was taken out on 2026-10-27): in sign-up, on an empty Deadlines page and in Settings → Integrations. It works on a phone, where the Chrome extension can't. Slice 2 of the school-competition redesign. `CanvasSetup.tsx` (steps, what came in), `CanvasLinkRow.tsx` (Settings), `src/lib/canvas.ts` (reads and saves), `src/lib/canvasFeed.ts` (what's in it). The extension stays, one tap further, for grades and what's been handed in, and opens by itself when it's already in the browser.
- The week fills with no AI: work due in the next three weeks becomes tasks the way synced work already did (`adoptCanvas`).
- `api/canvas-ical.ts` now reads two feeds with the one code: the calendar, and `/feeds/users/<code>.atom` on the same site, which has full course names, instructions, undated work and recent announcements. If the second fails, the calendar is enough. Both go through `safeFetch`. The link is never logged.
- Fixed in that route, before anyone used it again: every assignment got a made-up id (Canvas writes "event-assignment-123", not "assignment_123"), so a student with the extension would have seen everything twice; work due at 11:59 PM came out as 3:59 PM in California; "Homework 3: Kinematics" lost its first half.
- Left out: orientation, advising and required training (`isExtraCourse`), named on the page with "Add them". Never a course whose name or code has a department and number.
- Left out: work already due when the student connected. The link doesn't say what was handed in, so a month of finished homework would read as late.
- Both the link and the extension: one row per assignment and announcement, with what the extension knows.
- Announcements, moved due dates and new work from the link show in the Daily brief, Deadlines → What changed, and Soma's context, where the extension's already did. The setup page doesn't promise announcements: none has been seen in a real feed yet (it was winter break).
- When Canvas moves a due date, the task made from it moves too (extension or link). Until now it kept the old date and was planned around it. The student's own deadline stays theirs.
- Saved: the link, in the account's settings (`settings.canvasFeed`). What it brings in stays in the browser (`soma_canvas_feed`), read again every two hours while Soma is open, and cleared for another account. A link saved before 2026-10-27 (`canvasIcalUrl`) is not used: a student connects it again.
- Settings → Integrations: "Add to Chrome" was blue text on a blue button, because the rule that colours links there also caught it. It is readable now. `SettingsTab.module.css`.
- Privacy, Terms and Data Deletion say so. "Clear local Soma data" disconnects the link, as Data Deletion already said.
- Tests changed on purpose: an empty Deadlines page and the sign-up step ask for the link first, so tests that waited there for "Add to Chrome" wait for "Use the Chrome extension instead" (canvas-extension, canvas-course-mapping, grades, deadlines, onboarding, regressions). Nothing they check was dropped.
- Guard: tests/canvas-link.spec.ts. Setup needed: none.

## 2026-12-29 — After joining a school team, Soma says so (branch team-joined)

- Reported (owner, on the live site): after joining, nothing showed it, and "Join your school's team" stayed in the sidebar and opened an empty form.
- Cause: the spot was tied to the first account that joined with that address (the owner's school-email account, on the preview). Joining again from another account kept the first one, so the second always looked as if it hadn't joined.
- Fix: the spot goes to the account signed in when the code is typed (`school_waitlist_account_migration.sql`, replaces `school_waitlist_finish`). Joining signed out never takes a spot from an account.
- The sidebar item becomes "Berkeley team" once joined, instead of going away. `/team` opens on "You're on the Berkeley team." with a check mark, and "Join with another email". Someone without an account is remembered on that browser by school only (`soma_team_school`, cleared when another account signs in).
- Test changed on purpose: the sidebar button is no longer hidden once joined; it names the team.
- Guard: tests/school-team.spec.ts, the last two tests.

## 2026-12-28 — Join your school's team: a waitlist with an emailed code (branch school-waitlist)

- New page `/team` (signed in or not): a school email, then the 6-digit code sent to it. The row is saved only once the code comes back, so every row is a real inbox. Slice 1 of the school-competition redesign (docs/REDESIGN_PLAN.md on branch redesign-plan).
- Buttons: a Berkeley / Stanford band on the landing page (`TeamBand.tsx`), and "Join your school's team" at the end of the app's sidebar, hidden once this account has joined and until the migration runs.
- Server (`api/_schoolTeam.ts`, actions `team-code`, `team-join`, `team-counts` in `api/stripe.ts`, the first there that work without an account). One row per inbox ("+tag" dropped). cs.berkeley.edu counts as berkeley.edu. Everyday inboxes (gmail, icloud…) are refused; any other domain counts under its own name.
- Limits, kept in the database: a code lasts 10 minutes and 5 tries, one a minute and 6 a day per address, 500 addresses an hour overall. Only a keyed hash of the code is stored. The reply never says whether an address has already joined.
- The landing page shows a school's number from 10 people, and only for .edu / .ac.xx / .edu.xx domains, so nobody can put words there with a domain they bought.
- Deleting an account deletes its waitlist row, also one made with the same email before the account. Privacy and Data Deletion say so.
- Removed the 4.8 / 120 rating from `index.html` (structured data for Google); no such reviews exist (owner's yes, 2026-12-28).
- Guard: tests/school-team.spec.ts. The migration's functions were run against a scratch Postgres (PGlite), not the live database.
- **Setup done 2026-12-28:** `school_waitlist_migration.sql` run on production; somastudy.app added to Resend (DNS records `resend._domainkey`, `rsend`, `send`, `_dmarc` in Vercel); `RESEND_API_KEY` (send-only) in Vercel for Production and the school-waitlist preview. The owner joined with a real emailed code on the preview. Resend's free plan sends 100 emails a day. Counts: `school_waitlist_counts.sql`.

## 2026-12-11 — Order items given as {"id","minutes"} are placed, not skipped (branch claude/sequence-item-objects)

- Found with the reply now saved (PR 43): for "today, 5 hours of review week 5-9 first, then … hw10 review, then practicefinal 1(2019)" the model sent `"sequence":{"anchor":"now","items":[{"id":"bec57iw","minutes":300},{"id":"b94ixgu","minutes":300},{"id":"b3v2aeu","minutes":150}]}`. The app took only bare ids or block indexes and skipped anything else without a word, so every item was dropped and nothing was placed (the cause of all four reports that day).
- Fix (`assistant.ts`, Step 3): an item may be `{"id"|"index"|"block", "minutes"}`; its minutes set that item's length. Any other item shape is now a malformed reply (sent back once), never skipped silently. Prompt ORDER documents both forms.
- Guard: tests/ai-order-day.spec.ts, "order items given as {id, minutes}…" (fails without the fix).

## 2026-12-11 — A reply that promises blocks but schedules nothing is retried, then says so; replies keep what the model sent (branch claude/soma-promise-nothing)

- Reported (owner, after PR 41 went live): the same ordered request ("5 hours of review week 5-9 first, then … hw10 review, then practicefinal 1(2019)") got "I'll line them up from now: …" three times and nothing on the plan. The three tasks are steps of his two finals (auto-scheduled exam tasks).
- What we could see: chat_sessions saved only the text shown, not the model's JSON, so the cause can't be read. Replays with his real setup (step sittings, logged time) all produced cards, so the model most likely sent nothing (the first run was probably on the old bundle), or sent something that came to nothing.
- Fix (`assistant.ts claimsOf`): when blocks, changes or an order were sent but no card, question, refusal or split came of it, the reply's promises ("I'll line them up", "I'll move…") are unbacked too: the reply goes back once with what was dropped (`folded`). If promises are cut and nothing is left to accept, the reply ends "I couldn't turn that into blocks this time, so nothing was scheduled. Send it again, or give me a start time." Replies with emails, steps or habit cards are left alone.
- Debugging (`LiveDashboard.tsx`, `dashboardChatMemory.ts`): each dashboard reply saved to chat_sessions now carries `modelContent` (the model's JSON plus the app-result note, up to 20,000 chars), as the AI page already did. Next time a reply goes wrong, read it with a SQL query on chat_sessions.messages.
- Guard: tests/ai-order-day.spec.ts, the last two tests (both fail without the fix).

## 2026-12-11 — "More of X right now" keeps the logged block and adds a new one (branch claude/project-thread-xqve24)

- Reported (owner): "im gonna do some more practice final 1 (2019) right now". Soma moved the block he had logged 116 min on to now. Causes: (1) the prompt tells the model that work the student is "doing now" is the entry already in plan, to "move" by id; (2) `doChange` / `doNew` in `assistant.ts` had no started check, unlike the task scheduler (PR 38) and `movable`. (3) Saving the Focus timer never ends a block; a block stays "on now" until its planned end, so a block still running after a save looked like upcoming plan to Soma.
- Fix: a block with Focus time counted for it (`carryOver.ts startedBlocks`, as the scheduler counts it) is never moved by Ask Soma. A move (or a new block of the same name) for it becomes another block of the same task (`sittingOf`): a new sitting, not a new task. If the logged block is on now, it ends where the new one starts (`cuts`), so "more of it now" doesn't overlap it. Renames and section changes on started blocks are unchanged.
- `clearFor` merges an unstarted piece of the same task inside the new block even when the day's subject-wide credit gives it time (the 15-min rest at 9:15 sat under the new block).
- Prompt: such a move is described as another block, never "moved".
- Guard: tests/ai-keep-logged-block.spec.ts (4).

## 2026-12-11 — Ask Soma plans an order on a named day instead of saying there's no request (branch claude/project-thread-5droqk)

- Reported (owner, near midnight): "Schedule about 7 hours of Review Week 5-9 tomorrow, then midterm 1 Review after that, then HW 10 Review after that." Soma answered "there's no new request in your message, so I haven't changed anything" and then asked "Did you finish …? You logged 121 min on it."
- Cause (inferred; raw output isn't logged): a `sequence` anchor could only be "now", a time or a plan id. An order on a day with no time had none that fit, so it started tonight or was refused, and the reply was sent back for a retry. The retry note was a user turn without the student's words, so the model read it as an empty message; that reply changed nothing, had no problems, and so beat the first reply that tried to plan the request.
- Fix (`assistant.ts`): a sequence anchor can be a date, "today" or "tomorrow"; with no anchor (or "now" when the student didn't say now) and a first item dated after today, the chain starts where that day's study hours begin. The day is a boundary; the chain flows past what can't move.
- Fix: the retry note quotes the student's message and says it isn't a new one; a retry that drops every block, change and order the first reply had never replaces it.
- Prompt: ORDER documents the date anchor and says a message with work, lengths or an order is always a request. UNCHECKED WORK: the check-in comes after doing what was asked, never in place of it.
- Second report the same day: "today, i have to do about 5 hours of review week 5-9 first, then ill do physics 5a hw10 review, then practicefinal 1(2019)". Soma said "I'll start Review Week 5-9 right now for 5 hours, then …" and offered to extend study hours, but sent no blocks or order, so nothing was scheduled. The nothing-sent check only knew verbs like move/remove/push. Fix: `PLANS` (start, schedule, put, add, plan, slot, line up, block out, set up, book) in "I'll/I'm/let me/going to" sentences sends such a reply back for a retry; if the retry still sends nothing, the promise is cut. Prompt (ORDER): send the order even when it runs past study hours; never ask first.
- Guard: tests/ai-order-day.spec.ts (first four fail without the anchor/retry fix; the fifth without `PLANS`).

## 2026-12-10 — Saving reordered steps no longer fails with a database error (branch claude/project-thread-xovz5e-fix)

- Reported (owner, two tasks, right after PR 37): Save in Task details showed `duplicate key value violates unique constraint "todo_sessions_todo_date_start_unique"`. Reordering steps makes the scheduler move a task's sittings onto times its other sittings still hold; the moves were written one by one, so a sitting landing on another's time before that one moved broke the unique start, and the run stopped halfway (todo saved, sittings half moved, steps out of order on the plan).
- Fix: `slotWrites.ts writeSlots`. The scheduler's own sitting writes (`taskSchedule.ts` apply) go through it: a write onto a taken time waits and is tried again once others have moved; sittings that only swap are set aside by one second, then put in place. A time held by something that isn't moving ends with a plain message, never the database's text.
- Task details never shows a raw database error (`plain` in `TaskDetail.tsx`).
- Not a bug: blocks at 1–4 AM on Sat/Sun come from the owner's Hours by day (weekends start at 1:00 AM).
- Guard: tests/task-subtasks.spec.ts, the last two tests. The end-to-end reorder test didn't reproduce the collision with mock data (the scheduler moved sittings elsewhere); the writeSlots test is the direct guard.

## 2026-12-10 — "Do X right now" starts it now; suggestions read as rows (branch claude/project-thread-iw1k67)

- Reported: "i want to do physics reading 14 right now". Soma said it would move the reading to now and shift HW 10 Review, but the card put the reading at 7:50 PM ("First open time"), ten minutes before where it was. The model sent a move with `"after":"now"` and no end; the app read that as a lower bound and took the first gap, which was tonight.
- Fix (`assistant.ts`, `nowSpot`): when the student's own words start the work now ("right now", "now", "asap"; not "not now", "for now", "later", or a "from now until" range, which `statedRange` already reads) and the reply places exactly one block or move with `after: now` and no end, it goes at the current minute for its length, as a stated time: pinned, past study hours if need be. Applies to moves and new blocks.
- Fix: a stated time on an `after`/`minutes` move (statedRange, "right after X", now) never cleared the way, because the placed spot was kept as `room` and `clearFor` was skipped; the card overlapped what was there. Now what's in the way moves (only blocks that can: not started, not on the timer, not pinned), the same as a move with a start and end.
- UI (`DashboardV2.tsx`, `suggestionRow`, `.suggestRow`): on the plan, a timed suggestion (new block or move) is a row like the rest, tinted with a bar in the course colour, "Move here?" or "Suggested" over its time, one line (its reason, as before), and Accept / Keep both / Dismiss always shown. Suggestions never join an overlap box (one boxed itself with the block it moved). The block a suggestion would move stays put, faded, until it's accepted. Edit plan and off-the-clock / done / steps cards are unchanged.
- Tests changed on purpose: ai-missed-tasks "inside that day's own study hours" and ai-replay-2026-10-21 no longer look for "Proposal ·".
- Guard: tests/ai-move-now.spec.ts (first two fail without the fix).

## 2026-12-10 — A started block stays where it was; only the rest is planned (branch claude/project-thread-93z7rp)

- Reported: "when i have started on something and didnt mark it complete, it should never move; the block i started should stay where it was logged in the day view, and it should only create the remaining time in a new time."
- Cause: the task scheduler (`taskSchedule.ts` sittingsOf) called a block started only if a Focus session overlapped the block's own hours. The day view, the carry-over and the "Did you finish" question count Focus time more loosely (`loggedPerBlock`: a session run before or after the block counts for the nearest block that day). So a block focused on early or late showed its logged time on the day view while the scheduler read it as missed and moved it whole. It showed when the task had another sitting ahead (multi-sitting tasks): then the carry-over leaves the rest to the scheduler, and the scheduler saw the block itself.
- Fix: `startedBlocks` (`carryOver.ts`) counts started the same way as the day view, the running timer included; the scheduler uses it, so started blocks hold their time and only what's left is planned. The calendar-clash check uses the day view's count too.
- Unchanged: a rest under the shortest sitting length is still not given a block of its own (2026-11-30).
- Guard: tests/carry-over.spec.ts, "a block focused on early, late or right now counts as started…" and "a scheduled block focused on before its time stays where it was…" (the second fails without the fix).

## 2026-12-10 — Task steps work as subtasks (branch claude/project-thread-xovz5e)

- Asked (owner, with screenshots): drag to reorder steps; sittings Soma split a task into show in the list dropdown but not in the editor; Focus's "Did you finish …?" should be about the step, not the whole task, and the task is done once every step is; "How much more?" should take a typed number, not only 15/30/60.
- Reorder: each step row in Task details has a drag handle (`TaskDetail.tsx`, HTML drag and drop; ↑/↓ on the handle moves it one place). The scheduler already keeps steps in the saved order.
- Soma's own split: a task with no steps and two or more sittings shows them as "Part 1", "Part 2"… with their times (a carry-on counts with the block it carries on from). Left alone, saving keeps it a plain task. Rename, reorder, check, add or remove one and they become steps; each part's sittings get its `step_id`, so their times stay. Changing "How long, in all" or Sittings drops the parts (they no longer match).
- Focus question (`BeforeThis.tsx`, `carryOver.ts partOf`): a step's block reads "Did you finish <step> of <task>?"; a sitting of several reads "<task> (part 2 of 3)". "It's done" on a step's block checks off that sitting (`setSittingDone`), even for a task Soma doesn't manage, instead of finishing the whole task. A block with a step counts as a sitting on the day view too (`liveData.ts`).
- Done when every step is: `setSittingDone` marks the task done once no step is open, with or without a due date; checking every step in Task details and saving does the same (and clears its unstarted future sittings); unchecking one on a done task makes it in progress.
- "How much more?": a text box takes any length ("90", "1h 30m", up to 8h) besides the 15/30/60 buttons.
- Guard: tests/task-subtasks.spec.ts (6 tests).

## 2026-12-10 — Ask Soma plans up to a date or exam the student names, not only seven days (branch claude/project-thread-yn97wa)

- Reported: "Starting tomorrow to the date of the cs final" (ten days out). Soma planned CS 61A review to Dec 17, and seven cards came back "outside the next seven days".
- Fix: a reply still plans seven days, unless the message (or the student's turn before it) names a later date ("until 12/17", "Dec 17", "the 17th") or an exam ("to the cs final", "for my finals", or the only exam coming up). Then the plan, free time and the cards reach through that day, 30 days at most (`planReach.ts`, used in `askSoma`). Exams come from calendar events and exam/quiz tasks with a due date. Plain "plan my month" still gets seven days (the 30-day view taken out 2026-11-05 stays out).
- When it widens, the plan is read a second time to that day; the usual reply reads it once as before. `ahead` starts after the widened days. Accept and re-placement read the plan through the card's day (`applyProposal`, `placeAgain`), not a fixed seven.
- Prompt: `days`/`plan` describe the widened window; beyond it, Soma says the rest comes closer to the exam or once they ask to plan up to it.
- Guard: tests/plan-reach.spec.ts (both tests; the second fails without the change). soma-context.spec.ts "plan my month…" and "without asking for longer…" still pass.

## 2026-12-05 — Setup asks how they heard about Soma, and offers the email list (branch claude/project-thread-5unaev)

- Asked: a step in setup (the steps before the dashboard: age, education, Canvas, Google Calendar) asking where the student heard about Soma, plus an email-list sign-up framed with its benefits. Not on the sign-up page itself (owner: "I want it as a step on that").
- `OnboardingFlow.tsx`: new step after education, before Canvas: "How did you hear about Soma?" (optional; Instagram, TikTok, Reddit, A friend, Search, Other + up to 100 characters) and a checkbox "Email me study tips, new features and perks. Unsubscribe anytime in Settings." Continue always works. The step's id is 7 so a tab mid-setup during a deploy keeps its step; the order is `ORDER` (progress dots now 6).
- The checkbox is its own control, not part of the Terms line: consent bundled into accepting the Terms isn't valid in the EU (GDPR) or Canada (CASL). It starts ticked (`EMAIL_OPT_IN_DEFAULT`, `signupAnswers.ts`): fine for US students under CAN-SPAM, but a pre-ticked box isn't consent in the EU/Canada and pulls in less engaged addresses (deliverability). Flip the constant to untick it.
- Saving (in the background, setup never waits): the answer goes on the student's `signup_attribution` row as `heard_from` / `heard_from_other` (update the row the link tag made at sign-in, else insert one; `saveHeardFrom`). The migration lets a student update only those two columns on their own row, so the link tag still can't be changed. The checkbox upserts `email_preferences` with `opted_in_at` or `opted_out_at`, `source: 'onboarding'`.
- Unsubscribe: Settings → Profile → Emails checkbox (`emailPreferences.ts`, `source: 'settings'`). Hidden until the table exists. Nothing sends email yet (no SMTP); each marketing email will still need a one-click unsubscribe link.
- Not caught: a sign-in source row saved after the answer (only if the source save was delayed) loses its link tag (first write wins).
- Privacy policy (How you found Soma, new Email preference, how we use it; in-app and public/privacy.html) and Data Deletion list updated; `email_preferences` added to `USER_TABLES` (it also cascades from auth.users).
- Test changed on purpose: regressions.spec.ts "onboarding explains the Canvas extension…" now passes the new step.
- Guard: tests/onboarding.spec.ts, the last three tests (fail without the change).
- Setup: run signup_survey_migration.sql in the Supabase SQL editor before merging. The mailing-list query is at its end.

## 2026-12-05 — Tasks with no time stay off the day view unless due that day (branch claude/project-thread-8on9jz)

- Reported: "schedule 2 to watch today and keep the rest only in tasks, they're not due today". Soma scheduled two and saved the other three as tasks with no time, as it said (checked in the database: 3 todos, no sessions, no due date). But the day view lists any task with no session on its stored `date`, which is just the day it was made (or taken off the clock), so all three showed under Any time today.
- Fix (owner's rule): a task with no time shows on the day view only on the day it's due (`dueOn` in `liveData.ts` readPlan). Otherwise it's on Tasks and in Soma's tasks, nowhere on a day. This also covers work taken off the clock: it now leaves the day view unless due that day; the Remove time confirm and Soma's prompt say so.
- Soma's reply was truthful: the bug was in the day view, not what it sent.
- Guard: tests/live-dashboard.spec.ts, "tasks with no time stay off the day view unless they are due that day" (fails without the fix).
- Tests changed on purpose (behaviour changed): the shared event-day fixture (ai-event-times and 16 other specs) waited for its no-time, no-due homework to show on the day view; it now waits for a class instead, and the homework is in Soma's tasks. live-dashboard "reopening an unscheduled task" and missing-table give their no-time task a due date of today so it is still on the day.

## 2026-12-05 — See which channel sign-ups come from (branch claude/project-thread-lj4rkg)

- Why: the owner shares links like somastudy.app/?ref=reddit and ?ref=ig and wants sign-ups and activation broken down by channel.
- The first visit on a browser keeps its `?ref=`, `utm_source` / `utm_medium` / `utm_campaign` (lowercase `a-z0-9._-`, max 64, else dropped), the referring site's host (never the full address; its own pages, Google sign-in, Supabase and Stripe ignored) and the landing path, for 30 days (`src/lib/signupSource.ts`, localStorage `soma_signup_source`). A tagged visit replaces an untagged one; a tagged one is never replaced (first touch).
- On sign-in, an account under 7 days old saves it once to its own `signup_attribution` row (RLS: insert/read own, no update, so the first write stands). After any sign-in the browser copy becomes `{"done":true}` and that browser stops capturing (later visits aren't new sign-ups). Before the migration runs (PGRST205) it stays for the next sign-in. Hooked beside the invite claim in `App.tsx`.
- `?ref=` still carries invite codes too (`referrals.ts`): both read it. A 6–16 character tag like `reddit` is also tried as an invite code and answered "unknown", which is harmless. signup_sources.sql counts invite sign-ups as `invite` from the referrals table.
- Not caught: a sign-up finished on another browser or device than the landing visit (e.g. confirmation email opened on a phone) shows as "before tracking".
- Privacy policy (How you found Soma, in-app and public/privacy.html) and Data Deletion list updated; `signup_attribution` added to `USER_TABLES` (it also cascades from auth.users).
- Guard: tests/signup-source.spec.ts (the three in-app tests fail without the `App.tsx` hook).
- Setup: run signup_attribution_migration.sql in the Supabase SQL editor. Read the breakdown with signup_sources.sql (read-only).

## 2026-12-05 — One dashboard chat per day on the AI page (branch claude/project-thread-ce5clo)

- Asked: every dashboard page load that got a message made its own chat on the AI page, so the list filled up. Now the dashboard saves into one chat per day (`dashboard-<user>-<date>`, `dashboardChatMemory.ts`); each page load adds its messages to it (`mirrorToChatSession` reads the saved chat and keeps what earlier page loads or the AI tab added). The conversation note (`_notes.ts`) follows the same id, so it is one per day too.
- Unchanged: the model still starts fresh on each page load (it doesn't get earlier page loads' turns), chats started with New chat in the AI tab stay separate, and a page left open past midnight keeps the day it was opened on until reload. Older per-load chats stay as they are.
- Guard: tests/live-dashboard.spec.ts, "dashboard chats from every page load that day go into one chat on the AI page" (fails without the change).

## 2026-12-05 — Pinned only when you say when; Soma says when something is pinned (branch claude/soma-pins)

- Reported: after "one more cs video before physics", Soma pushed Physics 13 and 14 to Saturday 1–3 PM, then refused to move them back: "stays at 1:00 PM–2:00 PM: you put it there", even after "move the two readings back to today". It also said "I'm rolling back" and sent nothing.
- Pins (`assistant.ts`, `studentSet`): an order the student gives (a sequence, "right after X") counted as a time they set, so its blocks were pinned on Accept. Owner's rule: pin only when the student said when, a time they typed or the day. All three card paths (move, reused entry, new block) use it. Inferred: the model output isn't logged, but the readings were Soma's picks, not the student's.
- Guard: a pinned block now moves when the message names its kind ("the two readings", "the reviews", `namesKind` in `placementRules.ts`), not only a distinctive word or its time. When it still can't move, the note says "… is pinned at 1:00 PM–2:00 PM, so I can't move it. Tap its pin to unpin it, or tell me to move it by name." Soma sees "pinned" on plan lines and is told to say so.
- A named day is a boundary, not a pin (owner: "it can shuffle around but only within that day"). "Move them to tomorrow" (any day but today) marks the block kept to that day: `dayKey` (`todoId@date`, no time) in the same pin list and `user_marks` rows (kind 'pin', no schema change). Soma's makeRoom shuffles it within that day only; a change that would take it to another day is refused ("… stays on Friday: you asked for that day. It can move within the day; tell me to move it by name to change the day.") unless the message names it. Soma sees "kept to this day" on its plan line. The task scheduler, Catch-Up and the hours-change prompt treat it as held (`heldOn`), so they leave it in place. Only a typed time pins.
- Order boundaries ("before physics") still pin nothing and aren't remembered after Accept: a later reshuffle could put the CS review after physics. Not built yet.
- Fix: a date in a message ("the 11-09 review", "Mon 11-13") was read as a typed time (9:00) and pinned the block; `isDateAt` skips it.
- Insisting goes past study hours: "just move both, it's fine" (or "go over", "past my hours", "I'll stay up") right after Soma said work runs past the student's hours stretches tonight to midnight, as studyUntil would (`insisted`). Then 14 stayed on Saturday because it ran past Friday's 7 PM.
- Test changed on purpose: ai-plan-changes "leaves a block the student placed…" now expects the plain pinned wording instead of "you put it there".
- Going back: a plan reply that promises a change ("I'm rolling back", "I'll move …") with nothing sent is sent back once, then the sentence is cut (`PROMISE`). New GOING BACK rule: undo means moves back to the earlier times by id.
- Blocks pinned before this stay pinned; tap the pin to take it off.
- Guard: tests/ai-missed-tasks.spec.ts, the tests from "an order the student gives does not pin" on, including the three "kept to a day" tests (all fail without the fix).

## 2026-12-05 — Sign-up emails come back to Soma, can be resent, and keep the invite (branch claude/project-thread-0l63g0)

- Reported: sign-up confirmation emails don't arrive, and invites don't count. Main cause is outside the code: Supabase's built-in mailer only sends to the project team's own addresses, a couple an hour, so most students never got a link. Needs custom SMTP in Supabase (Auth → Emails → SMTP), plus somastudy.app as Site URL and `https://somastudy.app/**` in Redirect URLs.
- `AuthScreen.tsx`: `signUp` now sets `emailRedirectTo` to `<origin>/dashboard?ref=<code>` (was Supabase's Site URL) and saves the invite code on the account (`user_metadata.ref`). After sign-up, and on a log-in refused as "email not confirmed", a "Resend confirmation email" button calls `auth.resend`. Rate-limit, invalid-address and weak-password errors are named instead of "Something went wrong". A sign-up for an email that already has an account says so (when auth-js returns the user with no identities).
- Invites never send email: a friend counts only after confirming and signing in where the `?ref=` code was kept. Confirming in a mail app's browser or another device lost it. `claimPendingRef` (`referrals.ts`) now falls back to `user_metadata.ref`, once per account per browser.
- Guard: tests/signup-email.spec.ts; tests/referrals-support.spec.ts "a confirmation link opened on another browser still claims the invite saved at sign-up".

## 2026-12-05 — Soma's own picks are no longer pinned (branch claude/project-thread-al14rt)

- Reported: "it looks like theres some automatic pinning going on". CS 61A lecture reviews Soma's chat scheduled showed filled pins the student never set. The rule (2026-11 "make room", `pinnedBlocks.ts`) is that only a time the student set pins a block; Soma's own picks don't.
- Two chat paths in `assistant.ts` broke it: a move of an existing block pinned whenever its time changed (`explicitTime || retime`), and an open entry Soma reused or split (same title, "same work", `splitFrom`) pinned whenever it had a time (`explicitTime || time`). Accepting the card then pinned the block on the account. Both now pin only when the student gave the time (`explicitTime`: a typed time, "right after X", a stated window). New blocks already worked that way.
- Starting Focus doesn't pin; reclaim and slide moves only keep a pin the block already had.
- Blocks pinned this way before the fix stay pinned (nothing records who set a pin); tap the pin to take it off.
- Guard: tests/ai-follow-your-words.spec.ts, "a move to a time Soma picked is not pinned" and "an existing entry Soma reuses at a time it picked is not pinned" (both fail without the fix), and "a move to a time the student typed is still pinned".

## 2026-12-04 — A missing table is asked for once per page load (branch claude/project-thread-xxbkwb)

- Before block_moves_migration.sql runs, `block_moves` and `user_marks` answer 404 (PGRST205). What changed, the plan preview, Catch up and the scheduler asked again on every refresh: dozens of 404s a minute on somastudy.app. Now the first "table not found" marks the table for the page load (`missingTable.ts`) and `moveLog.ts` / `userMarks.ts` stop asking; the browser copies work as before. A reload after the migration asks again.
- block_moves_migration.sql is safe to run twice (DROP POLICY IF EXISTS) and reloads the API's schema at the end.
- Guard: tests/missing-table.spec.ts.

## 2026-12-04 — Splitting keeps the original; Soma keeps to each day's hours (branch claude/project-thread-2dtgdy)

- Reported after the fix below: Soma picked the right lecture reviews, but "split the physics reading into 13 and 14" still made two new tasks beside "Physics reading: 13, 14", and Friday's plan ran to 8 PM though Friday's hours end at 7.
- Split (`assistant.ts`, `splitFrom`): the model sent both parts as new blocks. Now a new block whose title is an open entry's with fewer numbers, starting at its first ("Physics reading: 13 …" from "… 13, 14 …", same course) is that entry renamed and moved, so its course, notes, priority and logged time stay; the other parts are new. The card says "Renamed from …".
- Hours (`aiPlanning.ts`, `studyWindowOn`): `freeTime` and `validateProposal` used only the usual study hours, never Settings → Hours by day, so Soma (and everything else using `freeTime`: Schedule it, loose ends, catch-up, brain dump) placed Friday work up to 11 PM. Each day now uses its own hours (`resolvePrefs().windowFor`, as the task scheduler already did), and a day turned off has none. Soma is told a day's own hours (`days[].h`), and "I can study till 3" stretches those too.
- Guard: tests/ai-missed-tasks.spec.ts, "two new parts of an open task split it" and "Soma places work inside that day's own study hours" (both fail without the fix).

## 2026-12-04 — Visual polish: nothing cut, one dropdown arrow (branch claude/project-thread-70774o)

- Next 7 days as a list (narrow widget): today's grey box reached 6px past its text and was cut by the list's scroll edge. The list now has that room on each side (`DashboardV2.module.css`, container query at the end).
- Dropdowns drew the browser's own arrow, flush against the right border and slanted on a Mac. Every native one now uses the drawn chevron the filter selects already had (`--chevron-down` in `index.css`), inset 10px: Task details (Course, Priority, steps), the block editor, Past sessions, Customize's size picker, Habits, Brain dump, Settings, Documents' modals, Grades.
- Customize: each widget's bar covered its top, so a line of text showed cut in half under it. The widget now sits below its bar while customizing (`.customizing .widgetBody`).
- The chat button sat over the block panel's Save. It steps aside while the panel is open (`SupportChat.module.css`).
- Guard: tests/visual-polish.spec.ts.

## 2026-12-04 — Soma schedules the tasks you already have (branch claude/project-thread-2dtgdy)

- Reported: "review the cs lectures i missed before the physics reading, and split the reading into 13 and 14". Soma made "CS 61A: review lecture video 1–3" instead of scheduling the open "Review: CS 61A lecture from <date>" tasks, made two new reading tasks while "Physics reading: 13, 14" stayed, and left the reading at 3 PM ahead of the reviews.
- Cause: all of that work had been missed on Wednesday. `taskBlocks` leaves out a task that has any block, and `lastWeek` gives an id only to yesterday's missed blocks, so Soma had no id for any of it and could only make new tasks. The app's own duplicate check (`sameWork`) also looked only at today onward.
- Fix (`assistant.ts`): an open task whose last block passed untouched (under 5 min logged, nothing planned ahead) is listed under `tasks` by that block's id, flagged "missed <day>"; a move moves that block, and a new block with the same name is folded into that move. Past the 20 tasks due soonest, a course the message names keeps all its open tasks (up to 40): undated lecture reviews sorted last and were cut.
- Prompt: loosely named work ("the lectures I missed") is the existing entries, oldest first, with a one-line check when more fit than asked for; new blocks only when nothing exists. New SPLITTING rule: "update" the original into the first part and add only the rest. ORDER covers "X before Y", with every piece in the sequence, including work already planned at a time.
- Not code-enforced: whether the model sends the "before" order as a sequence. The fix is the prompt. The 3 PM pin most likely came from the reading being sent as a new block "after" the 2–3 PM event (placed exactly there and pinned) with no sequence; the model output was not logged, so this is inferred.
- Guard: tests/ai-missed-tasks.spec.ts (all five fail without the fix).

## 2026-12-04 — Type a task's time on the Tasks page (branch claude/project-thread-euu54r)

- The length between − and + is now a button: press it and type one ("45m", "1h30", "1:30", "1.5h", "2 hours"). Enter or clicking away saves; Escape, or something that isn't a length, keeps the old one. A bare number is hours up to 12 or with a decimal, else minutes. The − and + stepper is unchanged.
- With a due date, the typed time is what's left ("2h left"), so the total becomes work done plus it (still 15 min to 20h). With no due date, it's the length (15 min to 10h), and a scheduled block's end moves with it, as the stepper does. Tasks with steps stay set by their steps.
- Where: `src/lib/duration.ts` (`parseDuration`), `TypeTime` in `src/components/Tasks/TasksTab.tsx`, `.typeTime` in `TasksTab.module.css`.
- Guard: tests/tasks-page.spec.ts ("a task's time can be typed…", "typed lengths…").

## 2026-12-04 — Connecting Google shows your calendar without a hidden step (branch claude/project-thread-4s7m4q)

- Why: the owner connected Google and saw nothing on the Calendar page or dashboard, because no calendar was ticked and the list was folded away. "users wont understand that you have to tick it; maybe dont make it collapse?"
- Back from connecting, Settings opens on Integrations and ticks the account's primary calendar if it has none ticked (as onboarding already does). Only right after connecting, so a student who unticks everything later is not overridden.
- Each account's calendars are always listed, no fold, with "Tick the calendars Soma should show on your calendar and dashboard."
- Calendar page: an account connected with nothing ticked shows "Choose Google calendars" (to Settings → Integrations), not "Connect Google Calendar" (which sent them through Google again). "Manage calendars" opens Integrations too. `?section=integrations` opens that section.
- Where: `src/components/Settings/SettingsTab.tsx` (`selectPrimaryIfNone`), `SettingsTab.module.css`, `src/components/Calendar/CalendarTab.tsx`.
- Guard: tests/calendar-link.spec.ts › "just after connecting, Settings opens on Integrations and ticks the primary calendar", "an account's calendars are listed without opening it…", "connected with nothing ticked, the Calendar page sends the student to pick…".

## 2026-12-04 — Google routes share one server function (branch claude/project-thread-4s7m4q)

- Why: the Vercel plan allows 12 server functions and all 12 were used, which blocked new server work (a mobile app's push notifications or App Store webhook). This frees 3 slots: api/ now has 9 functions.
- `api/google.ts` serves every Google route, chosen by `?route=`: `connections`, `events`, `callback`, and none for the token refresh as before. The handlers moved unchanged to `api/_googleConnections.ts`, `_googleEvents.ts` and `_googleCallback.ts` (files starting `_` are not functions).
- vercel.json rewrites keep the old addresses, ahead of the `/api/(.*)` catch-all: `/api/google-calendar-connections`, `/api/google-calendar-events` and `/api/google-calendar-oauth-callback` (still Google's authorized redirect URI). The browser code is unchanged.
- One config for all: body up to 20 kb (events was 5 kb) and 60 s max duration (events had it; the rest had the default).
- Guard: tests/google-routes.spec.ts (rewrites, dispatch, function count ≤ 12); tests/calendar-link.spec.ts now imports the callback from its new file.
- Setup: none. After deploy, check that connecting a Google Calendar still finishes on a Vercel preview.

## 2026-12-04 — Proposal buttons side by side (branch claude/project-thread-9za28j)

- On a proposed block in today's plan, Accept, Keep both and Dismiss sit in one row, centred in the card, instead of stacking. On a narrow card the row drops below the title rather than stacking (`DashboardV2.module.css`, `.block.proposal > .actions`).
- Guard: tests/proposal-buttons.spec.ts (1280, 1050 and 700 px).

## 2026-12-04 — Next 7 days: day header box even, + centered (branch claude/project-thread-8v1x2w)

- The gray box behind a day's name sat 2px from the left column line and 4px from the right, and its + was 2px low. Now 3px each side, + centered on the box (`.weekName` margin, `.weekAdd` centered with top/bottom + auto margin) in DashboardV2.module.css.
- Guard: tests/dashboard-widgets.spec.ts, "the day header box has equal gaps to both column lines and a centered +".

## 2026-12-04 — Next 7 days: today's past events stay in place (branch claude/project-thread-8v1x2w)

- Today's column no longer folds what's over under "Earlier". Past events and blocks stay in time order, dimmed (`data-over`); a missed block still says "Not done", and over work still doesn't count in the time left.
- Where: `WeekGlance` in `src/components/DashboardV2/Widgets.tsx` (fold and `.weekEarlier` styles removed). Today's plan keeps its own "Earlier today" fold.
- Guard: tests/dashboard-widgets.spec.ts, "Next 7 days shows today's past blocks in place, not folded".

## 2026-12-03 — Missed work goes back by itself, across days (branch simple-task-popup)

- One queue by priority (`slide.ts`, `missedGoesNext`): missed work, from today or the last two weeks, takes the earliest time not held by something at least as urgent; what it takes time from slides down, never past its due date. Miss 1, 2, 3 and have 4, 5, 6: 1, 4, 2, 5, 3, 6. At most three a day with no due date (dated work may go over rather than be late), within study hours and "Most study in a day".
- Only work missed from 2026-12-03 on is picked up, so nobody's old misses flood their plan. Past its due date, it waits for the student. Skipped on three days (`skips.ts`, from the move log), it stops and asks "Keep it" or "Drop it" (off the plan, still on Tasks).
- A pinned block gives its spot to nothing (slide, missed-goes-next, reclaim, carry-over, loose ends). It moves only when it was missed, or a calendar event or a block that ran long is on it.
- Three or more at once say one line: "7 things from the 7 days you missed have new times, by priority."
- Guard: tests/slide.spec.ts, catch-up-dashboard.spec.ts.

## 2026-12-03 — No Catch up button (branch simple-task-popup)

- Each thing that slipped, or is due soon with no time, is its own loose end with the time Soma picked: one press moves that one ("Move to 2:15 PM"), says what it moves aside, or check it off or leave it. The plan card, its Skip list and `?catchup` are gone. No more than three a day still (`usedOn`). Work due today with no time stays the loose end it was, not twice.
- Guard: tests/catch-up-dashboard.spec.ts.

## 2026-12-03 — Add a task, shorter; high priority moves work up (branch simple-task-popup)

- Task details shows Name, Course, Due and How long; priority, work days, steps and sittings are behind Advanced (open when the task uses them).
- Settings: "Most study in a day" is back, and missed work, moves to the first open time and Catch up keep to it too (before, only the task scheduler).
- One priority for the scheduler, missed work, Catch up, loose ends and chat (`effectiveRank`). Automatic: due date, kind of work, plus up to four days for share of the grade, a low course grade, a lot of time left and having been missed (`priority.ts`, `priorityContext.ts`; worked out on reading, never saved). The Tasks page and popup say why.
- Setting High reschedules all that task's blocks as early as they fit, one a day, over less important blocks (`raiseTask`, `first`/`high`, `moveUp`). Not if anything else would lose its time before it's due: then only open time, then nothing. Pinned and started blocks never move. Undated High counts as due in a week, then a month sooner. Only a priority the student sets moves things; automatic ones only decide order.
- Chat sees priorities on plan and task lines ("high priority", "looks high").
- Guard: tests/tasks-page.spec.ts, tests/priority.spec.ts.

## 2026-12-03 — Priority on the Tasks page (branch task-priority)

- Every task shows High, Medium or Low: automatic (how soon it is due, bigger work sooner), or what the student picks. `todos.priority` (task_priority_migration.sql); `effectiveRank` counts a set one as due a month sooner or later; picking one clears a dragged `rank`, and dragging still wins.
- Guard: tests/tasks-page.spec.ts.

## 2026-12-03 — Live: dashboard pass, landing page, UI pass

- daily-brief-widget, landing-page and ui-feedback merged to master with the owner's word. The update card's `since` is the merge.

## 2026-12-03 — Only the server writes subscriptions

- subscriptions_lock_migration.sql, run on production 2026-12-03: drops leftover student write rules on `subscriptions` and revokes writes. The app never used them.

## 2026-12-03 — UI pass from the owner's notes (branch ui-feedback)

- Plan rows: Focus and check, then the length, then the pin, all on the row's middle. Overlapping halves use the same parts in the same places when 300px or wider.
- The check is left of Focus, so Focus sits against the length at rest. Hovering half of an overlap fills that half.
- Any block, due item or Plan it opens as the right-side panel (panelAside) from the plan too; nothing in the grid moves. Its bottom buttons: remove left, save right, one gap.
- Loose ends: due Canvas work offers Schedule it (opens Plan it) in place of Start focus; opening or moving between them scrolls the plan to its end.
- Next 7 days: the day's grey box reaches the +; blocks tilt on hover and while dragged.
- Widgets' scroll bars are hidden until scrolling (`data-scrolling`).
- Tasks: both lists share columns (name, length, when). Every task shows its length and time; both can be changed in the row, and a time you set is pinned.
- Settings: Study blocks section removed (saved values still apply); plain time fields; hours by day lighter until changed; Archive/Forget are red only on hover.
- Calendar's back arrow isn't clipped. The message bubble says "Report a problem or idea" (owner: "Feedback inbox").
- Widget ideas is everyone's: posted ideas with up/down votes, red count of new ones; the owner reviews and posts. Needs widget_votes_migration.sql.
- Tour: the box follows scrolling at once; one look; words match the app.
- Guard: tests/ui-feedback.spec.ts, widget-ideas.spec.ts.

## 2026-12-03 — Landing: reviews in a new order, plans as blocks, a fuller top

- Reviews: Notion, Todoist, Sunsama, Motion, Motion. Notion Calendar's is gone. New clips: connect Google and import a course site, then Schedule; loose ends and Catch up; the pin; three things placed around events and pins. A clip has its own length (`ms`).
- The pin's words say only what is true: Soma's chat won't move a pinned block unless asked (no-AI movers may).
- Three plan blocks (Free, monthly, semester) replace the two lines and "All the details". Prices from pricing.ts. The headline fills the top.
- Demo: `/api/import-schedule` answers, "clear my evening" respects pins, `soma_demo_no_google`. Captures rerun (scripts/landing-snap.mjs).
- Fixed: work marked done in loose ends was still planned by Catch up (it didn't reread on `soma_todos_changed` / `CANVAS_CHANGED`).
- Guard: tests/landing.spec.ts.

## 2026-12-04: Landing page, after the owner's first look

- The top bar is drawn twice and cut at the coloured field's edge (`Nav.tsx`), so going into and out of the story has no jump. The story's window is whole at every size, and each step starts on the whole screen before going in close.
- The video at the top is gone. Reviews are one at a time with a playing clip (`CLIPS` in `stage/steps.ts`, `Reviews` in `Stage.tsx`), picked from a row of complaints; pause button.

## 2026-12-04: New landing page (branch `landing-page`)

- `src/components/Landing/`: one window plays Soma's own screens as the page scrolls, with a cursor that moves, presses, types and drags (`stage/Player.ts`, `steps.ts`). The screens are the demo's markup and styles, captured by `scripts/landing-snap.mjs` into `public/landing/*.json`: **run it again (with `npm run demo` up) after the app's look changes.**
- App Store reviews of other planners, word for word, with links and no names (`reviews.ts`, read 2026-12-03), beside what Soma does. University wall kept, saying open beta.
- `Magnet.tsx`: buttons that lean toward the cursor with light that follows it. Old page and its drawn figures removed.
- The demo chat proposes plans again. Tests: `landing`.

## 2026-12-04: Widgets reviewed; Next 7 days replaces This week

- `Widgets.tsx` WeekGlance is a column a day: due work, classes quiet, planned blocks in course tints. Opens a block (panel at the side, `panelAside`), adds to a day, drags to another day (`moveToDay`, saved like an edit). Today folds what's over. Narrow, it's a list; a phone opens days one at a time. Joins the default layout; a saved "wide" becomes full width.
- Focus at rest offers the next block and Start focus. Up next, Due soon, Last 7 days (was Study this week), Habits and Brain dump tidied.

## 2026-12-04: The update popup shows the new design

- `src/lib/updates.ts`: new id, six slides (plain list, moves with reasons, loose ends, overlaps and pins, Daily brief, chat). New scenes in `UpdateScenes.tsx`; the old `due` and `less` scenes are gone. **At merge, set `since` to the merge day.**

## 2026-12-03: One look on every page

- One scale in `src/index.css`: type (11 to 32px, nothing smaller), corners, filled blue, dark surfaces that lift (page, card, hover), one keyboard ring. No small capitals, no colored side stripes.
- `shared/ui.module.css`: the same button, filter, section heading and icon button everywhere. Icons are all lucide.
- Tasks, Deadlines, Documents, Grades: one kind of row. Overdue is one group; the Done view isn't red. Row tools come out on hover (always out on touch). Deleting a document waits 8 seconds for Undo.
- Settings: flat list, real headings, one button style, usable on a phone. Calendar: neutral filters, study filled and events outlined, whole dates. Insights: one plain summary line, over/under without red and green.
- Dashboard: course dots match the plan, thin day bar, one filled button, Next and hover lift in dark, filler lines removed. Ask Soma fits a phone.
- Calendar and Ask Soma sit on the page with no box around them; the message field holds the mic and Send. A reading list row is one line again.
- Tests: `one-look`, and wording updated in others.

## 2026-12-03 (one page layout, pin or unpin, message button, branch daily-brief-widget)

Owner: margins and titles "don't match throughout the pages"; the clock pushes the buttons; let the user pin or unpin; Focus covered the pin; "I don't remember asking" for "1 block needs you"; the chat bubble bigger, hidden until you come to the corner, and clearly for the developer.

- `shared/PageHeader`: every page (Dashboard, Deadlines, Tasks, Grades, Documents, Calendar, AI, Insights, Settings) has one width and margins (`--page-max`, `--page-x`, `--page-top` in index.css), a title and one line about it at the same size. Calendar, AI and Settings fill the window in one panel. Pages scroll at the window's edge (Tasks and Grades had a scrollbar mid-page); `scrollbar-gutter` keeps the centre still.
- Pin: hovering a block shows it, a click pins or unpins (filled while pinned); `unpinBlock` also clears the account's mark. Focus and the check sit beside it.
- The dashboard's clock keeps its width. "Earlier today" and loose ends: a chevron, no gray box or underline.
- Focus card: the question is a quiet inset ("Did you finish X? 40 of 60 min"), no divider line.
- Tasks: "1 block needs you" is gone (it's a loose end); "Recent changes" with Undo is one line at the end of the page.
- Message the developer: a 46px labelled button that waits at the corner's edge and comes out when the pointer is near, on focus, or with an unread reply; round on touch. The Focus pill sits above it.
- Documents and Deadlines columns line up.
- Tests updated where labels changed.

## 2026-12-03 (overlaps side by side, branch daily-brief-widget)

Owner: "I'd rather see it side by side … what if they start at the exact same time?"; approved after a look at Align, Memry, UT Law's planner and School Timetable.

- Things on at once share a box with a "45 min overlap" label (like "1h free") and equal columns, each with its own start and end. Earliest on the left, the longer one when they start together; one after another inside a longer event share a column (`src/lib/overlapLanes.ts`, unit-tested). Up to three columns; past that, or with a suggestion among them, rows in the box. Columns stack where there's no room (phone).
- The "Overlaps …" line is gone. Gray in the plan means Now or Next only, one shade.
- Tests: `goes-next.spec.ts`.

## 2026-12-03 (steps of a task by chat, branch daily-brief-widget)

Owner: the AI "should be able to clear multi-step tasks, everything within this app".

- `"taskSteps"` in Soma's reply (INSTRUCTIONS, STEPS): the whole list of a task's steps as it should be. Adds, removes, renames (`was`), reorders, resizes, checks, unchecks and clears steps, splits a task into steps, and makes new work in steps. One card per task ("Steps"), saved on Accept only; the card says what changes in words.
- `src/lib/taskSteps.ts` (no imports, unit-tested): reads the list (up to 12, unique names, 5–480 min); steps keep their id by name, so their blocks and checks stay. CONTEXT `steps` lists tasks with steps; a plan entry for one says "step X".
- Accept (`applyProposal`): saved as Task details saves them; the no-AI scheduler places, moves and removes the blocks after. Unchecking a step clears its block's own check. Every step done finishes the task. Refused when the steps changed since the card was made. A task with no due date gets one asked for first, since steps are planned before it.
- "I finished the outline" sent as "complete" on the task checks off that step, not the whole task.
- Tests: `ai-steps.spec.ts`.

## 2026-12-03 (priority goes next, pins, overlaps; Compare removed, branch daily-brief-widget)

Owner: "if I missed something … and what I just missed is higher priority than the thing that's next … that missed thing should come right after"; "everything should auto reschedule", but "the AI cannot move around my thing".

- `src/lib/goesNext.ts` + `nextByPriority` (taskSchedule.ts): today's missed work, and the rest of unfinished work, takes the first time today not held by something at least as urgent. Less urgent study in the way moves to its next open time, before its own deadline; what can't move stays. Urgency is the Tasks order (`urgencyOf`: deadline and kind, or the student's own order); undated work comes after dated. Any kind of study can push any other (missed undated work used to see only gaps; missed due work only other due work). Equal isn't more urgent. A chapter that comes first is never pushed by a later one; steps wait their turn.
- Nothing is exempt from no-AI rescheduling: blocks the student placed move when missed, when a more urgent miss needs their time, and in Catch-Up (no more "You placed these yourself"). They stay marked as theirs at the new time. An unmissed one is still never moved just to tidy up.
- The AI may not move a block the student placed when a message rearranges several; only when it's the one asked about, or named (`mentionsBlock`). Soma says it left it and how to move it. Making room never picks one (unchanged).
- A pin on blocks the student placed: "You placed this. Soma's AI won't move it."
- Loose ends come most urgent first.
- Overlaps: things on at once share a box, and the study block says "Overlaps Office hours, 5:45 PM–6:00 PM".
- Compare removed from the dashboard (`DayCompare.tsx` deleted; day versions are still kept).
- The Focus question ignores sessions dated ahead of now.
- Tests: `goes-next.spec.ts`; `ai-plan-changes.spec.ts` (the AI leaves a placed block; the two-block rename test no longer flakes); pins in `reclaim-today.spec.ts`; the Compare test removed.

## 2026-12-03 (work started and not checked off is planned again, branch daily-brief-widget)

Owner: "if it's not marked complete by the user, it's not complete. don't guess." Treated like a miss instead of a question, so questions can't pile up.

- `src/lib/carryOver.ts` (no imports, unit-tested): a block whose time is over, with time logged, not checked off and no timer on it, gets a second block for what's left (at least 15 min; 30 when it ran over), in the first open time (study hours, breaks, before its due date), and before the task's next steps. Yesterday's count too. A scheduled task with more sittings ahead of the same step is left to the scheduler, which already plans what's left.
- The second block is another session of the same task and step, its id worked out from the first's (`carryId`): no migration, and two tabs or devices can't make it twice. Taken off by the student (known from the move log), it isn't put back.
- Checking off either part finishes both. Later parts not worked on come off the plan; worked time stays. Steps that moved to make room stay where they are. Renamed alone, a part is its own task.
- Runs first in every scheduler run (`taskSchedule.ts`), and when a block's time passes (LiveDashboard). In the scheduler the first block's place is taken by the second (`soon`: the spread can't push it later); a step no longer reads as finished because it was started.
- Time logged on blocks of one name is split by where it ran (`loggedPerBlock`), and one name in one course goes on once.
- Focus card (`BeforeThis.tsx`): after moving on to something else, "Before this: X, 40 of 60 min. It's done / More to do". Asked once per block (`soma_focus_asked:<user>`, this device); More to do asks how much only when it ran over. Not a pop-up.
- Blocks say "The rest of 10:00 AM" and "The rest is at 12:45 PM". Loose ends no longer ask about incomplete blocks; yesterday's are planned, and asked about only when there was no room.
- Tests: `carry-over.spec.ts`; reading, catch-up, plan-preview and context-size tests updated.

## 2026-12-03 (Today's plan is read first, branch daily-brief-widget)

Owner: "so much input and so many buttons, and it just makes me not want to use it"; approved the mockup, then asked for gaps, arrows, the same buttons everywhere, and "incomplete". The plan had 34 buttons; at rest it has about 4.

- Live plan, not editing: blocks and events are plain rows (`rowCard` in DashboardV2.tsx). Only the next block shows Focus. Hovering a row shows Focus and the check; clicking opens the block's panel, which now starts with Focus now, Mark done and Put it back. Suggestions and Edit plan keep their cards.
- Open time between rows: "1h 45m free", taller for longer gaps; from now when nothing is on.
- What's over today folds into "Earlier today: 2 done, 1 incomplete" (open or closed is remembered, `soma_plan_earlier`).
- Loose ends (`LooseEnds.tsx`): work due today with no time, today's incomplete blocks, stuck blocks, yesterday's leftovers, Catch up, and open time, one at a time with arrows. Always: what Soma suggests, "It's done" (for one piece of work), "Leave it" (away for the day, `soma_loose_left:<user>:<date>`; on a stuck block or an offer it answers no).
- See why / Hide, the old-spot marks and the header's count are gone: the header says what moved in words every visit, each moved block says why, and Tasks lists every change with Undo.
- Edit plan and Compare are under "⋯". `AheadNote`, `BlockAsk` removed.
- A block with the timer on says "Timer on" (it said "Paused" while running).
- Tests: `todays-plan.spec.ts`, helper `looseEnds.ts`.

## 2026-12-03 (landing page: the Daily brief, not Plan my day, branch daily-brief-widget)

Owner: "Yes, update that." The landing page's "A brief every morning" describes the Daily brief (new, missed, due today, coming up) in the widget's order, without the "Plan my day" button; the step 2 sample message is a request a student would type.

## 2026-12-03 (no Plan my day button; the demo shows every new feature, branch daily-brief-widget)

Owner: "also remove the plan my day button. is there a demo website thing where i can like check all these different features".

- The dashboard's "Plan my day" button is gone (`PlanMyDay`, `planMyDayPrompt`, `briefIsEmpty`). The plan's buttons are Catch up, Edit plan and Compare. The AI page's "Plan my day" suggestion and the landing page's mention of it are unchanged.
- `npm run demo`: `src/demo/showcase.ts` adds moves with reasons, a stuck block under an event (Shorten / Keep), work left from yesterday, missed work, work due today with and without a block, and news from class. The demo has the owner's tools.
- `src/demo/clock.ts`: the demo opens at 12:40 PM whenever it's opened. `npm run promo` and the real app keep the real time.
- The demo no longer keeps moves from an earlier visit (it said "106 changes"), and doesn't auto-schedule imported work.
- Tests: `soma-agent.spec.ts`, `catch-up-dashboard.spec.ts` (the button is gone).

## 2026-12-03 (Daily brief: format and spacing)

- **Why:** the owner disliked the format and the spacing; and "if there's nothing
  new just don't display it".
- **What:** rows lead with the work, then one line with the course and when; the
  course's dot in its colour. No dividers: parts are grouped by space, on one
  left edge. A part with nothing in it isn't shown (only "Everything due today
  is done", or one line when all of it is clear). "-LEC-002" is dropped here.
- **Where:** `DailyBrief.tsx`, `DashboardV2.module.css`.
- **Tests:** due-on-blocks.spec.ts (one left edge, empty parts hidden), plus the
  specs that read the brief. The full suite was not rerun.
- **Setup:** none. Branch `daily-brief-widget`; not on master.

## 2026-12-03 (Daily brief: missed, due, coming up; the plan's "1 due" line is gone)

- **Why:** the owner: with the brief back, drop the due line, and have the brief
  report what's been missed, what's coming and what's due.
- **What:**
  - Daily brief: Missed (past due in the last week, and planned yesterday but
    didn't happen), Due today, Coming up (next six days), New from your classes
    (first when there's any). Four rows each, the rest on Deadlines. Two rows
    tall by default; the plan is five tall beside it.
  - The plan's header says only what moved, what's stuck and what doesn't fit,
    and nothing on a day nothing moved. Older changes are on Tasks.
  - Adding the brief to a saved layout pushes the column down instead of swapping
    with a same-size widget.
- **Where:** `DashboardV2/{DailyBrief,PlanPreview,LiveDashboard,DashboardV2}.tsx`,
  `src/lib/{briefRows,planPreview,dashboardLayout,updates}.ts`, `Walkthrough.tsx`.
- **Tests:** plan-preview, due-on-blocks, dashboard-widgets, canvas-extension,
  walkthrough and the specs that read the header. Full run: 1007 passed;
  failed: `ai-load-limit:31` (broken on master), `ai-plan-changes:263` (flaky).
- **Setup:** none. Branch `daily-brief-widget`; not on master.

## 2026-12-03 (Settings: Scheduling takes in Study hours; Subscription takes in Invite friends)

- **Why:** the owner asked to merge the two pairs.
- **What:** Scheduling has Study hours, Hours by day, Placing your work and
  Sittings (with Smallest piece), one Save. Saving it places open tasks again,
  as Scheduling's Save did; changing hours still offers to move blocks outside
  them. Invite friends is under Subscription; `/settings?section=invite` opens
  it. Soma's chat and the tour name the new place.
- **Where:** `SettingsTab.{tsx,module.css}`, `Walkthrough.tsx`, `assistant.ts`
  (one prompt line).
- **Tests:** study-hours.spec.ts, referrals-support.spec.ts. Full run: 1007
  passed; failed: `ai-load-limit:31` (broken on master), `ai-plan-changes:263`
  (flaky).
- **Setup:** none. Branch `daily-brief-widget`; not on master.

## 2026-12-03 (The tag says Beta, low beside the logo)

- **Why:** the owner's sketch: no "Open", tucked low against the wordmark.
- **What:** "Beta", on the wordmark's baseline, closer to it.
- **Where:** `App.tsx`, `App.module.css`. **Tests:** update-card.spec.ts.
- **Setup:** none. Branch `daily-brief-widget`; not on master.

## 2026-12-03 (The owner can reopen the update card)

- **Why:** the owner wants to see it on demand.
- **What:** Settings → Appearance → "Open update card" (`/dashboard?updates`),
  for `is_soma_owner()` accounts only; anyone else's link does nothing. Reopening
  doesn't change what counts as seen.
- **Where:** `shared/UpdateCard.tsx`, `App.tsx`, `SettingsTab.tsx`.
- **Tests:** update-card.spec.ts (2 new). The full suite was not rerun.
- **Setup:** none (`is_soma_owner()` is from widget_requests_migration.sql).
  Branch `daily-brief-widget`; not on master.

## 2026-12-03 (The update card is a carousel with animations)

- **Why:** the owner wants it like an Instagram post: swipe sideways, dots, and
  animated like a video.
- **What:** one slide per update (`updates.ts`), each with a small
  scene of the interface (`UpdateScenes.tsx`, CSS only; no files to download)
  that plays when its slide comes into view. Swipe, trackpad, arrow keys, dots
  or Next; Skip any time, Got it at the end. Moves on by itself every 6 s until
  the student takes over or points at it. With reduced motion nothing plays or
  moves by itself and each scene shows its last frame. The Open beta tag is
  hidden on phones, where it squeezed the top bar.
- **Where:** `shared/{UpdateCard,UpdateScenes}.*`, `src/lib/updates.ts`,
  `App.module.css`.
- **Tests:** update-card.spec.ts (10). The full suite was not rerun: only the card changed.
- **Setup:** none. Branch `daily-brief-widget`; not on master.

## 2026-12-03 (Update card; Open beta tag)

- **Why:** the owner: a card that shows once and goes over the updates, and an
  "open beta" tag beside the logo.
- **What:**
  - `UpdateCard` (words in `src/lib/updates.ts`): on the first load after an
    update, for accounts made before it. Counted as seen when it opens, in this
    browser and on the account (`settings.updateSeen`), so a refresh or another
    device doesn't repeat it. If settings can't be read it waits for a later
    load. Not during sign-up or the tour; the invite popup waits until it closes.
  - For the next update: change `id`, `since` and `items` in `updates.ts`.
  - "Open beta" beside the wordmark in the sidebar; hidden when it's collapsed.
- **Where:** `src/App.tsx`, `App.module.css`, `shared/UpdateCard.*`,
  `src/lib/{updates,storage}.ts`.
- **Tests:** update-card.spec.ts (new). playwright.config.ts turns the card off
  for every other test (`soma_updates_off`). Full run: 999 passed; failed:
  `ai-load-limit:31` (broken on master), `ai-plan-changes:263` (flaky).
- **Setup:** none. `since` is 2026-12-03: move it to the merge day if that's
  later. Branch `daily-brief-widget`; not on master.

## 2026-12-02 (Blocks pop up on hover)

- **Why:** hovering a block or a due row highlighted only its text; the owner
  wants the card to pop up a little, like the Mac dock.
- **What:** a card that opens scales to 1.02 with a soft shadow on hover (and on
  keyboard focus); the text highlight is gone. Not on touch screens, with reduced
  motion, or while editing the plan. Calendar events and suggestions, which don't
  open, stay still.
- **Where:** `DashboardV2.module.css`.
- **Tests:** due-on-blocks.spec.ts (hover). The 150 dashboard tests pass; the full
  suite was not rerun (styles only).
- **Setup:** none. Branch `daily-brief-widget`; not on master.

## 2026-12-02 (Daily brief widget: class news back on the dashboard)

- **Why:** the owner liked seeing announcements and posted grades right away;
  part 2 had left them on Deadlines only. The bar and week strip stay in the plan.
- **What:**
  - New widget `brief` (`DailyBrief.tsx`): announcements, grades, new work and
    moved dates from the last day (what Deadlines' What changed has), and what's
    due tomorrow. Rows open Deadlines. Quiet: "Nothing new from your classes."
    No AI, no questions. The plan's header keeps to today.
  - Default layout: the brief at the top of the right column, the plan four rows
    tall beside it. Saved layouts get it there once (`withBrief`), or in the first
    free spot where something wide is. Saving a layout sets
    `settings.dashboardBrief`, so hidden stays hidden. Emptied ones stay empty.
  - The words for a change are shared with Deadlines (`changeWords.ts`).
  - The header's one-line count leaves out added sittings (it can be dozens).
- **Where:** `DashboardV2/{DailyBrief,DashboardV2,LiveDashboard,PlanPreview}.tsx`,
  `src/lib/{dashboardLayout,changeWords,storage}.ts`, `Deadlines/WhatChanged.tsx`.
- **Tests:** dashboard-widgets, canvas-extension, due-on-blocks. Placement tests
  use the old default layout. Full run: 994 passed; `ai-load-limit:31` failed
  (broken on master).
- **Setup:** none. Branch `daily-brief-widget`, on `due-on-blocks`; not on master.

## 2026-12-02 (Due on the block; part 3 of the redesign)

- **Why:** the same assignment showed as a Due card and as a block, and finished
  ones kept a full card each.
- **What:**
  - A block working toward an assignment says its deadline (`dueOnBlock.ts`):
    "Due 11:59 PM" that day, "Due Thu 11:59 PM" within a week, "Due Dec 14"
    beyond. Linked by task, else by name in its course (older Plan it sittings).
  - That day's Due card goes while an open block carries it. With none left (over
    unstarted, checked off, or nothing planned) it's a one-line row. This replaces
    the 2026-11-16 rule that a scheduled task always keeps its card: that was
    because the block didn't say the deadline, and now it does.
  - Edit block has the assignment: deadline, progress, "Finish assignment"
    (checks off the whole assignment in Soma; hands nothing in) and Details.
  - Finished work due that day is one line with Show, which opens the old cards
    and their undo.
  - Header: "Everything due today is done" instead of "Nothing due today";
    work due today with no time set counts.
- **Where:** `src/lib/{dueOnBlock,planPreview}.ts`,
  `DashboardV2/{DashboardV2,LiveDashboard,PlanEditor,PlanPreview}.tsx`.
- **Tests:** due-on-blocks.spec.ts (new), plan-preview.spec.ts; tasks-page.spec.ts
  opens finished cards with Show. Full run: 989 passed; failed: `ai-load-limit:31`
  (broken on master) and `live-dashboard:122` (known flake).
- **Setup:** none. Branch `due-on-blocks`, on `plan-header-preview`; not on master.

## 2026-12-02 (The plan's header is the preview; part 2 of the redesign)

- **Why:** the owner found the dashboard messy and disliked the top block, and
  wants to see what changed and why. Approved mockup, "looks good as is".
- **What:**
  - The morning brief and the From yesterday card are gone from above the plan,
    and so are the two move notices on it ("Moved 2 blocks", "blocks need you").
  - Header of today's plan (`PlanPreview.tsx`, `src/lib/planPreview.ts`; no AI):
    what's due and what Soma moved, in sentences grouped by cause and naming the
    blocks, on the first look of the day in a browser; one line after ("2 due ·
    1 change"). Work that doesn't fit before it's due is said every visit.
  - "See why" opens the last two days' changes in place: from, to, both reasons,
    Undo. Old spots show on the timeline only while it's open. With one or two
    moves the block has a note too; with three or more only the header does.
    Moves the student accepted are in the list but not the sentences.
  - Undo: per move. Ahead of the old time it goes back, pinned; today's reclaim
    and overrun moves go back all day (as the old notice did), one at a time.
  - A stuck block asks on the block: "Shorten to N min" (the part no event
    covers, if it's at least the smallest piece) or "Change time", and "Keep".
    One at a time today; the rest wait in the list with "Keep it".
  - Yesterday is the last row of today's plan: "Finished" or "Add N min", saved
    in one tap. With the planned time put in, Add is one smallest piece. It
    follows scheduler runs, so it doesn't offer a time just filled.
  - Catch up and Plan my day are with the plan's buttons; Catch-Up's plan opens
    under the header. Canvas announcements are on Deadlines only.
  - Bug fixed: dismissing a stuck entry refreshed the list before the account's
    copy was updated, so it looked like nothing happened (`setMoveStatus`).
- **Unchanged:** the offer when time opens up (waits while a block is asking),
  Tasks' What changed, chat's Accept, due cards (part 3).
- **Where:** `DashboardV2/{PlanPreview,AheadNote,CatchUp,DashboardV2,LiveDashboard}.tsx`,
  `src/lib/{planPreview,catchUp,brief,moveLog}.ts`, `Onboarding/Walkthrough.tsx`.
  Removed: `AgentBrief`, `MoveNote`.
- **Tests:** plan-preview.spec.ts (new). Rewritten for the new places:
  catch-up-dashboard, soma-agent, reclaim-ui, move-reasons, calendar-clash,
  tasks-page, walkthrough. Removed: hiding and showing the brief (brain-dump,
  soma-agent). Full run: 985 passed, none failed (the tour's wording came after;
  walkthrough.spec.ts rerun).
- **Setup:** none. Branch `plan-header-preview`, on `real-move-reasons`; not on master.

## 2026-12-02 (Real reasons for moves; part 1 of the plan-header redesign)

- **Why:** the owner: "it's still important to show what has actually changed
  and the reasoning for it". Every scheduler move said "It was missed or no
  longer fit where it was", most had no Undo, and added or removed sittings
  weren't listed. The approved redesign is built from these reasons.
- **What:**
  - `schedule()` records why each sitting left (`Left`: missed, blocked by what,
    outside hours, past due, early, bumped for what, step order, sitting count,
    joined, less left, done, steps changed, new) and why it landed (`Landed`:
    first open time, open time, took whose time, joined, shorter). Where things
    go is unchanged.
  - `src/lib/moveReasons.ts` (new): the words, from what the code decided.
    `block_moves.reason` holds two lines, left then landed, so part 2 can show
    either; older one-line reasons still read.
  - Scheduler moves save their session id (so Undo works while the old time is
    ahead) and their true end. Sittings added and taken off are logged, and so
    are ones cleared because the work was handed in. Calendar clashes name the
    event; series trades say so.
  - Reclaim tells missed blocks from ones that made room or kept a series in
    order (`traded`); overrun names the block finished late, and no longer
    lists that block as moved. Catch-Up, chat and study-hours moves say why.
  - What changed shows both facts; "changes", not "moves". No Undo on a sitting
    that was added or taken off (its row is new or gone).
- **Not in this part:** the layout, the two notices, "Got it", reasons in
  calendar/Tasks/Ask Soma, and the Claude connector's moves (still not logged).
- **Where:** `src/lib/{moveReasons,taskScheduler,taskSchedule,dayReclaim,moveLog,assistant}.ts`,
  `DashboardV2/{LiveDashboard,WhatChanged}.tsx`, `Settings/HoursChangePrompt.tsx`.
- **Tests:** move-reasons.spec.ts (new; 8 of 11 fail on the old code, the other
  3 test the new words). task-scheduler.spec.ts compares positions exactly as
  before, with reasons stripped. Full run: 972 passed; failed: `ai-load-limit:31`
  (broken on master), `ai-plan-changes:263` and `live-dashboard:122` (flaky: the
  latter 5/40 without this change, 4/40 with it).
- **Setup:** none (no new columns; `block_moves_migration.sql` as before).
  Branch `real-move-reasons`, on top of `calmer-dashboard-fixes`; not on master.

## 2026-12-02 (Calmer dashboard, step 1: the cards count right and agree)

- **Why:** the owner: "theres just too much user input and its too messy". The
  dashboard said "51 blocks need you", listed one homework three times under
  From yesterday, each with "the last 20 min", and the brief said the same
  homework "didn't happen".
- **What:**
  - "Needs you" (`src/lib/moveNeeds.ts`, new): every scheduler run logged the
    same stuck block again. A block is logged once where it sits, counts once,
    and stops counting when it moved, was dismissed (older copies too), its task
    was checked off or deleted, or its day is over. Dismissed ones aren't moves.
  - From yesterday (`buildYesterday`): blocks of one name in a course are one
    row with their time added up; "I finished it" checks each task off once.
    The 20-minute guess is gone: with the planned time put in, nothing is
    scheduled and it stays open. Not shown when today already carries some of
    the same sections on, as the same kind of work.
  - Brief: work with 5+ minutes logged yesterday isn't under "Didn't happen
    yesterday" (nor in Plan my day's prompt); the same title shows once.
- **Not a display bug:** 402 min of math on 2026-12-01 is the sum of saved Focus
  sessions, two of which overlap by an hour (13:00–14:39, 13:39–15:34). Which
  is wrong isn't known; saved sessions weren't touched.
- **Where:** `src/lib/{moveNeeds,moveLog,catchUp,brief}.ts`,
  `DashboardV2/{WhatChanged,CatchUp,AgentBrief,LiveDashboard}.tsx`.
- **Tests:** move-needs.spec.ts (new), catch-up.spec.ts, catch-up-dashboard.spec.ts
  (one row; fails on the old code). Changed on purpose: the Lab row expected the
  20-minute guess; the Catch-Up button test relied on worked-on homework being
  in "didn't happen". Full run: 963 passed; `ai-load-limit:31` failed (already
  broken on master).
- **Setup:** none. Branch `calmer-dashboard-fixes`, not on master.
## 2026-12-03: Accounts, files and limits tightened

- Linking a Google Calendar is finished by the signed-in browser that started it (`api/_googleCalendarLink.ts`, `src/lib/googleCalendarConnections.ts`).
- A connected app's sign-in is for the connector only (`api/_delegated.ts`, `delegated_tokens_migration.sql`: **owner runs in Supabase**; deploy the code first).
- Stored files are one plain name in the student's folder; pages and feeds are read in one pass (`api/_html.ts`) with a size limit.
- AI use: every row is counted, an unknown model is priced, four replies under way at once. An earned week is given once. One trial per account.
- Another account in the same browser starts clean, and a sign-in link doesn't replace a signed-in account.
- Packages updated. Tests: `calendar-link`, `limits`, and additions to `delete-account`, `ai-backend`, `referrals`.

## 2026-12-02 (Homework in guide order; renames go through; Soma talks like a person)

- **Why:** the owner: "start on the math homework" got "16.7, 16.5"; asking for
  16.5 and 16.6 was answered with a suggested rename that never appeared;
  "Needs your call" and "Suggested: rename…" read like software. The homework
  was also said not to fit "Mon before 2:00 PM", with Wed 3 PM (after the
  discussion) as the only option.
- **What:**
  - Order: the guide's Nov 24 row really reads 16.7, 16.5, and routines
    pointed at that row alone. `openSections` (`routines.ts`) lists sections
    assigned up to the target week and the two before it, not checked off, in
    guide order (16.4, 16.6, 16.7, 16.5); the routine and `guideWeeks.open`
    use it. The kind must match (reading 16.4 isn't its homework), and nothing
    checked off from the guide means no list. The prompt takes a run from the
    front; a quiz's known coverage leaves out what it doesn't cover.
  - Rename: a card that keeps its block's exact time is no longer dropped for
    what the block already overlapped (finished HW10 had run into it). A rename
    that repeats the block's own day or length isn't a retime.
  - Deadlines: a class on a later day doesn't bound an earlier day
    (`dropLaterBefore`). With today full, the days up to the class are tried,
    and no option offered is after it.
  - Voice: WRITING THE REPLY rewritten (a friend who knows the week; no labels,
    no "the app"). "Needs your call" is gone; questions read "I couldn't fit X:
    …". `asProposal` says "I'd rename…" instead of "Suggested: rename…".
- **Where:** `src/lib/{assistant,routines,proposalWording}.ts`.
- **Tests:** routines.spec.ts (work still open comes first), ai-intent.spec.ts
  (rename over finished work; class on a later day; today full),
  proposal-wording.spec.ts. Wording expectations updated elsewhere; "not
  Needs your call" checks now look for "I couldn't fit". The
  new tests fail on the old code. Full run: 956 passed; `ai-load-limit:31`
  (already broken) and flaky `ai-plan-changes:263` (passes alone) failed.
- **Setup:** none. The prompt's effect on the real model shows on the live site.

## 2026-11-30 (Check-off is per block; course change moves logged time; Done leaves Deadlines; undated work listed)

- **Why:** the owner: "marking one block of multiple same named blocks
  shouldnt mark the rest as complete"; a block moved from Personal to Physics
  still showed as Personal on the calendar; a Canvas item set to Done
  ("Oral Presentations") stayed under Overdue on Deadlines.
- **What:**
  - Same-named blocks no longer check off together (reverses 2026-10-04).
    `setTaskStatus` (`liveData.ts`) changes only the task given; its sections
    and Canvas assignment still follow. `sameTask` is gone, and so is the
    "done twin" rule that hid an open same-named copy (`taskBlocks`,
    `assistant.ts` matching, `catchUp.ts`): an open copy is open work now.
  - Changing a block's course moves its logged Focus time with it
    (`moveLoggedTime` in `courseItems.ts`, called from `savePlanBlock`). The
    calendar and Insights draw logged time by its own course, so before this
    the time stayed under the old course. Same guard as a rename: not when
    another task in the old course has the same title.
  - Deadlines: a Canvas item counts as done when its status is done (the
    student's own status, else Canvas's) or it was cleared. A Done set on the
    dashboard or by Soma sets the status without clearing, and the item
    stayed in the active list showing "Done".
- **Where:** `src/components/DashboardV2/liveData.ts`, `src/lib/courseItems.ts`,
  `src/lib/assistant.ts`, `src/lib/catchUp.ts`,
  `src/components/Deadlines/DeadlinesTab.tsx`, `src/lib/canvasDeepSync.ts`.
- **Tests:** tests/live-dashboard.spec.ts (check-off leaves same-named blocks
  alone), tests/session-times-and-calendar.spec.ts (course change moves logged
  time), tests/canvas-extension.spec.ts (marked done elsewhere leaves the list),
  tests/catch-up.spec.ts and tests/ai-whole-day.spec.ts (an open same-named copy
  is open work; these used to test the reverse).
  Full run: 932 passed; `ai-load-limit.spec.ts:31` fails on master too (pre-existing).
- **Setup:** none. Time logged before this fix stays under the old course: set
  the block's course to Personal and back to the new course, and it moves.
  - Deadlines: Canvas work with no due date gets a "No due date" group at the
    end (`undatedWork` in `canvasDeepSync.ts`). Physics 5A HW10 has no date
    on bCourses (`due_at: null`), and every page skipped it. Listed only when
    not handed in, graded or excused, and only from courses with dated work in
    the last 60 days or ahead (orientation and training courses stay out).
    Kept out of `mergeDeepSync`, whose readers all count on a date; the
    dashboard (by day) still doesn't show undated work.
  **Test:** tests/canvas-extension.spec.ts (undated work under No due date).
## 2026-11-30 (Soma sees and acts on 60 days back and ahead, with study time by week)

**Why:** the owner: "i thought we agreed it should see insights and logged time
and everything 60 days back and forth". Before this, Soma saw done or logged
work 8–60 days back (`earlier`) but couldn't act on it, saw only the next seven
days ahead, and had no week totals like Insights. It also couldn't take back
reading sections it had marked read.

**What:**
- `earlier` lines carry the task's id, so "complete" and "reopen" work on them.
- New `ahead`: blocks and dated tasks 8–60 days ahead, soonest first (at most
  120 lines), with ids. Check off and uncheck work on them. Moves still only
  place within the next seven days; the prompt has Soma say so.
- New `studyWeeks`: Focus time per week for the last ten weeks, as a total and
  by course, the way Insights adds it up.
- New change `{"action":"unread","from","through"}` takes sections back off
  the reading list. `courses` now lists each course's last ten read sections
  with ids (`doneList`). The card reads "Not read · unmark"; on Accept those
  sections are marked not read (`markDone(…, false)`).
- On Accept, check off or uncheck on a task outside the loaded seven days acts
  on the task itself through `setTaskStatus`, the same as a tap.
- Everything comes from rows `readPlan` already loads (all tasks, sessions
  and Focus history), so there are no extra reads.

**Where:** `src/lib/earlierWork.ts` (ids, `aheadWork`, `studyWeeks`);
`src/lib/courseItems.ts` (`doneList`); `src/lib/assistant.ts` (context, prompt,
`unread`, out-of-range tasks in doChange and applyProposal); labels in
`DashboardV2.tsx` and `AITab.tsx`.

**Tests:** `tests/ai-check-off.spec.ts`, 4 new: uncheck work from 20 days back,
check off work 25 days ahead (and it shows in `ahead`), week totals, and
unmarking 4.2 leaves 4.1 read. One test changed on purpose:
`ai-earlier-work.spec.ts` › "work 8 to 60 days back reaches Soma" now expects
the task lines to start with an id and Focus-only lines not to. The lines are
still compared exactly once the id is removed.
The four new tests fail on the code before this change. Full run: 946 passed,
3 failed: `ai-load-limit` (already broken), the timer pill drag (passes alone),
and `ai-plan-changes` › "renaming one block of a task with two blocks". That one
fails about 1 time in 8 under four workers on 834c2b4 too, before any of
today's changes, so it was already flaky.

**Setup:** none.

---

## 2026-11-30 (Soma checks habits off and unchecks them from chat)

**Why:** next step after unchecking work ("yes, habits next"): the owner wants
Soma to do anything a tap does. The prompt used to say students check habits
off themselves.

**What:**
- New reply key `"habitChecks":[{"habit","done","date"}]`. Each becomes a card
  ("Habit · check off" / "uncheck", note "Check off for today"). On Accept,
  `applyProposal` reads the server's habits and sets that day to what was
  asked, through `saveHabits` (merging save, so other settings stay). The
  widget updates through HABITS_CHANGED.
- Checks: the habit is matched by name and must be on the list; only days this
  week up to today; a day already in that state proposes nothing. A newer card
  for the same habit and day replaces the older one.
- Soma now reads habits from the server when you send a message (with the same
  load time limit as the other reads, falling back to the local copy).
  Before, the browser's copy only got fresh habits once the Habits widget had
  loaded, so on the AI tab or a second device Soma saw none.

**Where:** `src/lib/assistant.ts` (HABITS prompt, habit cards, applyProposal,
habits read); `PlanBlock` habit fields in `PlanEditor.tsx`; labels in
`DashboardV2.tsx` and `AITab.tsx`.

**Tests:** `tests/ai-check-off.spec.ts`, 4 new: check off on Accept only (other
settings kept), uncheck, an unknown habit or a future day gets no card, and the
prompt. Three fail on the code before this change; "no card" passes on both
and guards it. `tests/habits.spec.ts` still passes. Full run: 942 passed; the
failures were `ai-load-limit` (already broken) and two that pass alone
(ai-plan-changes:263, ai-wiring:29).

**Setup:** none.

---

## 2026-11-30 (Soma can uncheck work, and checks off what the student says is finished)

**Why:** the owner asked for the AI to "check off uncheck stuff", as a manager
inside Soma that can do what a tap does. In a live chat, "yeah i finished
checkpoint 2" got no check-off at all: the prompt only said to use "complete"
when the student says it's finished, and the model just acknowledged it.

**What:**
- New change `{"action":"reopen","id":…}` takes a check back. The model's
  "uncheck", "uncomplete", "undone", "incomplete" and "undo" are read as
  reopen, and "check" as complete. On Accept the task (and its same-named
  blocks, sections and Canvas status, via `setTaskStatus`) goes back to
  in progress if it has logged time, or to not started. Unchecking something
  that isn't checked off proposes nothing. The card reads "Not done · uncheck"
  (AI tab: "Mark not done").
- Prompt: whenever the student says something is finished or done, or asks for
  a check-off, Soma sends "complete" in that same reply and says so. It never
  checks off or unchecks anything the student didn't name.
- lastWeek entries now carry ids on work that was checked off or has logged
  time, so "uncheck yesterday's essay" or "I finished Thursday's set" can reach
  them. Before, only yesterday's missed blocks had ids.
- Both still wait for Accept, like every Soma change (docs/CLAUDE.md: AI
  actions are confirmed before anything is saved).

**Where:** `src/lib/assistant.ts` (INSTRUCTIONS, ACTIONS, change merging,
doChange, applyProposal, lastWeek ids); card labels in `DashboardV2.tsx`,
`LiveDashboard.tsx`, `AITab.tsx`; `PlanBlock.changeKind` in `PlanEditor.tsx`.

**Not done:** habits and reading sections can't be checked or unchecked by Soma
yet (sections can be marked read with "progress", not unmarked). Soma also can't
uncheck work older than seven days. The Claude connector is unchanged.

**Tests:** `tests/ai-check-off.spec.ts` (5). Four fail on the code before this
change; "unchecking something not checked off proposes nothing" passes on old
and new code alike and guards it.
One test changed on purpose: `ai-past-work.spec.ts` › "a chat carried past
midnight reads yesterday as yesterday" now expects the checked-off catch-up line
to start with its id; the rest of the line is still matched exactly. Full run:
940 passed, 1 failed (`ai-load-limit` › "documents that never load", already
broken).

**Setup:** none.

---

## 2026-11-30 (One reschedule queue: every mover goes through `reschedule(trigger)`, in one order)

- **Why:** the owner: rescheduling "didn't happen or went somewhere I didn't
  want". After the placement rules (entry below), the agreed next step was a
  single ordered engine. Six paths moved blocks on their own: the scheduler
  with calendar clashes (`rescheduleTasks`), the within-day reclaim, the
  overrun at check-off, Catch-Up, the study-hours change and the course-site
  recheck. `rescheduleTasks` handed a second caller the run already under way
  (planned from data read before its change); two tabs could run the
  scheduler side by side and both place the same task; a course site moving a
  due date only rescheduled if the dashboard was open; `checkMove` was tested
  but no mover called it; "Move them" after a study-hours change used the plan
  read when the prompt opened.
- **What:**
  - `src/lib/rescheduleQueue.ts` (new, no app imports): triggers enqueue; one
    run at a time; a trigger is answered by a run that *starts after it
    arrived* (one that comes mid-run gets the next run, never the stale one);
    waiting triggers run in a fixed order: `hours`, `catch-up`, `overrun`
    (what the student said or did), then `scheduler` (sittings, calendar
    clashes, course-site and Canvas date changes), then `reclaim`. Waiting
    scheduler (or reclaim) triggers run once for all. A failing run rejects
    only its callers. Runs hold a per-account Web Lock (`browserLock`;
    localStorage lease where there's none), so a second tab plans from what
    the first saved.
  - `src/lib/reschedule.ts` (new): the app's `reschedule(trigger)` and
    `rescheduleTasks(userId, reason)`; fires `soma_rescheduled` after each run
    and tells other tabs over a BroadcastChannel (`soma_rescheduled_elsewhere`:
    they read the plan again, they don't reschedule).
  - `taskSchedule.ts`: `rescheduleTasks` → `runScheduler`, called only by the
    queue. Every move it saves passes `checkMoveAt` first (sitting moves:
    deadline, pinned; clash moves: deadline, whole length, pinned unless
    covered; series trades all-or-nothing); a refused one stays and is logged
    "needs you".
  - `placementRules.ts`: `checkMoveAt(move, now)` = `checkMove` but a
    deadline already passed is left out (overdue work may still move later).
  - Dashboard (`LiveDashboard.tsx`): the scheduler, reclaim, overrun and
    Catch-Up enqueue; each job reads the plan when its turn comes. Scheduler
    results (from any trigger: Tasks page, Plan it, course site) show through
    `soma_rescheduled`. Reclaim and overrun moves pass `checkMoveAt` (deadline,
    length); a refused one is logged "needs you", and if its old time is still
    ahead the whole batch waits. Catch-Up moves that would end after their
    work is due stay as cards to accept.
  - Settings → study hours "Move them" (`HoursChangePrompt.tsx`): enqueued;
    reads the plan again and only moves ticked blocks still outside the hours;
    moves pass `checkMoveAt`.
  - Course sites (`courseSites.ts`): a changed due date runs the scheduler
    through the queue on whatever page is open, then fires
    `soma_todos_changed` marked `rescheduled` so the dashboard doesn't run it
    twice.
  - Tasks page and Task details enqueue (`rescheduleTasks` from reschedule.ts).
- **Tests:** `tests/reschedule-queue.spec.ts` (mid-run trigger gets a fresh
  run; waiting triggers coalesce; fixed order; one at a time and errors stay
  local; two tabs on one lock place once, without it twice; `checkMoveAt`);
  `tests/reschedule-triggers.spec.ts` (a course site moving a due date earlier
  moves the sitting with only Settings open; two tabs opening Tasks at once
  place a new task once). Both browser tests fail on master.
- **Not changed:** the chat's own Accept path and drag in Edit plan (the
  student's own moves) don't go through the queue; the Claude connector's
  `move_tasks` (server side) doesn't either.
- **Also fixed while testing:** a trigger arriving just as the queue emptied
  was never run (`active` flag), and a run was still counted as running when
  announced, so today's reclaim waited a minute (`reclaim-ui.spec.ts` caught
  it; queue test "when a run is announced…").
- **Test notes:** final full run after merging master: 934 passed, 1 failed
  (`ai-load-limit` › "documents that never load…", already broken; see
  11-24). An earlier run: 931 passed, 4 failed. Three
  (`ai-event-times` ×2, `calendar-deadline-colours`) pass alone, here and on
  master (load). `ai-plan-changes` › "renaming one block of a task with two
  blocks…" failed 1 in 10 here vs 0 in 10 on master: the database is right
  every time; the last check reads the screen before the plan has reloaded
  (already listed as failing on 11-29). Under heavy load some dashboard tests
  in `tasks-page.spec.ts` time out on master too; they pass run alone.

## 2026-11-30 (Soma's AI sends intent only; the app picks slots, splits and order — Workflow A part 4)

- **Why:** the owner: the AI "can't handle tasks smartly". After parts 1–2
  the model still picked the day, the `split` flag and the list order (which
  decided who got the open time), and a regex decided that any clock time in
  the message ("the quiz is at 9:00 am") made every start the model sent the
  student's own, so it skipped study hours.
- **What (`src/lib/assistant.ts`):**
  - Prompt (`INSTRUCTIONS`, ~9% shorter): blocks and changes carry only
    title/subject/minutes, `date` (only a day the student named, or one per
    session when spreading over days), `after` (now, HH:mm, an entry id, a
    date, or `"later"`) and `by` (an entry id, HH:mm, a date, or
    `"YYYY-MM-DD HH:mm"`). `start`/`end` only on `done` blocks. `split`,
    `before`, `later` and the separate DEADLINES `by` rules are gone from the
    schema. A range the student states is `after` + `by` with no minutes.
  - Code reads the intent (`intentOf`): `by` an id or clock time is the old
    `before` (a class is still a hard deadline, a bare clock time still a
    bound that runs on); `by` a date is that day's 11:59 PM, hard; `after`
    a date is the day; `after:"later"` is `later`; `after`+`by` with no
    minutes is the exact window. Old keys are still read (earlier turns,
    tests).
  - Splitting is decided from the student's words: across gaps when they ask
    for gaps/pieces, never when they ask for one sitting, else whole when a
    slot holds it. A `split` the model sends is ignored.
  - A start/end counts as the student's own only when that time is in their
    message (or comes from an anchor they named: now, a class, a block).
    Replaces `studentGaveTime`.
  - Order: work the student said must be done by a class, day or time is
    placed first (soonest deadline first); the rest keeps list order.
  - Day: work with no `date` goes on today, or from tomorrow when they asked
    for it off today; `place()` looks further on as before.
  - Cards Soma timed itself, with nothing moved, say why: "First open time,
    before it's due Fri 11:59 PM".
- **Behaviour changed on purpose:** the model can no longer force a split, or
  have a start count as stated because some other time appears in the
  message. `tests/auto-placement.spec.ts` › "in the gaps" now checks the
  prompt has no `"split"` (it checked for `"split":true`).
- **Not done:** the model still picks the days when the student talks about
  other days without naming one exact day ("this weekend", a week plan, exam
  prep spread); the Claude connector is unchanged.
- **Tests:** `tests/ai-intent.spec.ts` (new): `by` a class id is a hard
  deadline; `after`+`by` with no minutes is the exact window; deadline work is
  placed before work listed ahead of it; `by` a day + "First open time";
  `after:"later"`; a model `split` doesn't split work that fits; a time not
  in the message keeps to study hours, a typed one doesn't; the prompt asks
  for intent only. Seven of the nine fail on the code before this change (the
  split and typed-time-past-hours ones pass on both).
- **Setup:** none.

## 2026-11-30 (Placement rules every mover follows; "What changed" with Undo; skips and pins on the account)

- **Why:** "i need to do the physics homework for about 2-3 hours … before the
  physics 5a discussion" put HW10 at 12–1 and **7–9 PM, after the
  discussion**. Quiz 8 (due 11:59 PM) kept 1:10–4 PM in 50/30/10-minute
  scraps, and Essay 2 got a 5-minute block. The owner: rescheduling "didn't
  happen or went somewhere I didn't want", and students want to quit over it.
  Causes: due times never reached the AI (day only); "before" was a soft bound
  that `place()` ran past; a 5-minute floor on lengths; placing a stale card
  again ignored its bounds and its other pieces; nine movers with no shared
  rules; skips and pins in one browser; clash "seen" state saved before the
  moves; no record of what moved.
- **The rules (`src/lib/placementRules.ts`, Workflow B):** a block never ends
  after its deadline (to the minute), is never shorter than the smallest piece
  (unless the student said that length), is never shortened by a move, and a
  pinned block moves only when an event now covers it. A move that would break
  one is not made: the block stays and the student is told.
- **Chat (`src/lib/assistant.ts`, Workflow A):**
  - CONTEXT `tasks` and `plan` give due **times** (the student's own deadline
    first), for work due in the next 7 days.
  - "Before <class>" is a **hard deadline**: read from the student's words when
    the model sends no `before` (one piece of work; that course's class wins,
    then the soonest), or when the model sent that class's start as a clock
    time. `place()` never runs past it or to later days; what doesn't fit
    comes back as the question with what's open. The card says "Done before
    Physics 5A Discussion (4:00 PM)". A bare clock bound ("before 9") still
    runs on past it (2026-10-21 rule unchanged).
  - Work with a hard deadline may move work **due later** than that deadline
    (deadline slack), even if the moved work ranks higher; the moved work never
    lands past its own due **time** (`relocate`).
  - Lengths: floor is the smallest piece, not 5 minutes, unless the student
    typed that many minutes.
  - Placing a stale card again (`placeAgain`) keeps its `finishBy` and the
    task's due time, keeps **all** its minutes (split across gaps, pieces of at
    least the smallest piece, if no slot holds it whole), and never re-times a
    time the student stated (it asks).
- **Scheduler (`src/lib/taskScheduler.ts`):** a rest smaller than the smallest
  piece is never its own sitting (and isn't "at risk"); the missed-work swap no
  longer accepts 5-minute pieces.
- **Calendar clashes (`src/lib/taskSchedule.ts`):** a block moved off an event
  never goes past its task's due time (was: 8 days ahead whatever the due
  date); it moves whole or not at all, and one that can't move is logged as
  **needs you** (was: dropped silently or shortened). The "seen events" state
  is saved after the run's moves, so a failed run sees the clash again.
- **Overrun (`src/lib/dayReclaim.ts finishOverrun`):** blocks that fit nowhere
  keep their time instead of coming off the clock (as reclaim since 11-21).
- **Series (`src/lib/series.ts`):** a slot trade that would put a block past
  its deadline isn't made (blocks may carry `due`; clash path passes it).
- **What changed (`src/lib/moveLog.ts`, `WhatChanged.tsx`):** scheduler,
  calendar, reclaim, overrun, study-hours and accepted chat moves are logged
  with why; "needs you" rows on top. One line on Today's plan and on Tasks;
  "See what changed" opens it; **Undo** puts a block back and pins it, refused
  with why when its old time passed or is taken. Saved to `block_moves` and in
  the browser (works before the migration).
- **Pins and skips (`pinnedBlocks.ts`, `skippedEvents.ts`, `userMarks.ts`):**
  every mover reads one set of pins: this browser's plus sittings pinned on the
  account (reclaim, Catch-Up, study-hours and chat read only the browser's
  before). Skips and pins also save to `user_marks` and are read back on
  dashboard load, so "I'm skipping CS lecture" holds on every device.
- **Not changed:** the Claude connector's `move_tasks` "auto" still doesn't
  check due dates or log moves; Catch-Up moves are logged as accepted chat
  moves; drag in Edit plan isn't logged (it's the student's own move).
- **Tests:** `tests/placement-rules.spec.ts` (rules, before-names, no 5-minute
  sitting, series trade refused past a deadline); `tests/auto-placement.spec.ts`
  › "'before the physics discussion' is a deadline…" (the reported day: HW10
  all before 4 PM in ≥30-min pieces, Quiz 8 moved, still before 11:59 PM) and
  "when even moving other work can't fit it…, it asks". Two tests there changed
  from "runs on past it" to "asks" (see the comments).
- **Setup:** run `block_moves_migration.sql` in Supabase (tables `block_moves`,
  `user_marks`). Until then the log, skips and pins stay per browser.

## 2026-11-29 (Cards awaiting Accept can be ordered "right now"; internal errors stay hidden)

- **Why:** Soma proposed Physics section 13 and the HW10 start, then the
  student asked "can i do them right now". The reply put the two cards still
  waiting for Accept in a `sequence` from now. The sequence only looked in the
  saved plan and tasks, so both were refused, and the student saw "Couldn't
  place 4 suggestions" with `"sequence" named "bnf99pa", which isn't in the
  plan` (twice), then "That start time has passed" for both cards, which kept
  their old times.
- **What:** `src/lib/assistant.ts`: a sequence item that is a pending card's
  id retimes that card in place (a move change on it, laid back to back like
  any other item). When a card is retimed, other cards this reply also retimes
  count at their new time, not their old one. Lines about the reply's JSON
  (starting with a quoted key, like `"sequence"`) still go back to the model
  but are no longer shown to the student; the student gets one line, "Part of
  Soma's answer couldn't be used. Ask again if something's missing."
- **Tests:** `tests/ai-start-now.spec.ts` › "cards awaiting Accept can be
  ordered from now, with no internal error shown" (fails before the fix).
- **Note:** `tests/ai-plan-changes.spec.ts` › "renaming one block of a task
  with two blocks…" fails with or without this change (already broken), as
  does `ai-load-limit` (see 2026-11-24).

## 2026-11-24 (Soma's AI sees what was done up to 60 days back)

- **Why:** "did i review 11.2.2026 cs review lecture sometime?" got "I can only
  check the last seven days". The 2026-11-19 change gave exam dates 60 days
  back and ahead, not past work; `lastWeek` still stopped at seven days.
- **What:** new CONTEXT key `earlier` (`src/lib/earlierWork.ts`), 8 to 60 days
  back, by date, newest first. Only work with a record goes in: checked off
  (Completed, Partially completed) or with logged Focus time (`did Nm`); Focus
  time under a name no block that day has is its own line ("· no block").
  Planned blocks with neither are left out (they didn't happen), and it's
  capped at 120 lines, so it stays small. Built from rows `readPlan` already
  loads: no extra reads, no calendar fetch. Prompt: WHAT THE STUDENT HAS
  ALREADY DONE reads `earlier` under the same rules, matches work under any
  fitting name and says the day and name it found; nothing older than 60 days
  is sent. `lastWeek`, the plan and placement (next seven days) are unchanged.
- **Tests:** `tests/ai-earlier-work.spec.ts`: checked-off/logged work 8–60
  days back comes through and unlogged plans, last week and >60 days don't;
  capped at 120, newest kept; nothing means no key.
- **Note:** `tests/ai-load-limit.spec.ts` › "documents that never load…"
  fails with or without this change (already broken). Cold-start page loads
  can pass 15s on the first run; `--timeout=60000` avoids false failures.

## 2026-11-21 (Missed blocks keep their time; changing study hours asks first)

- **Why:** "Review: Physics lecture from Tue 09-15" showed as Any time /
  Unscheduled: the within-day reclaim takes a missed block off the clock when
  it fits nowhere before Latest end, which read as lost. And changing study
  hours (Earliest start 8 → 10) moved only the task scheduler's sittings;
  other blocks stayed outside the hours without a word. The owner wants a
  question.
- **What:**
  - `src/lib/dayReclaim.ts`: a missed block that fits nowhere today keeps its
    time (missed; Catch-Up offers it tomorrow) instead of being cleared. Later
    study makes room only when every later block still has a place, so nothing
    comes off the clock.
  - Settings → Study hours: Earliest start / Latest end save when the box is
    left (or Enter), not on every keystroke, so a half-typed time is never the
    real window. Then `HoursChangePrompt.tsx` lists blocks in the next 7 days
    now outside the hours (not classes, scheduler sittings, started or checked
    ones); blocks whose time the student set start unticked. **Move them**
    places each at the first open time inside the hours that day, else a later
    day before its due date, and puts touched series back in order
    (`src/lib/hoursChange.ts`); **Leave them** changes nothing.
- **Tests:** `tests/day-reclaim.spec.ts` (missed blocks keep their time; the
  wall test); `tests/study-hours.spec.ts` › "changing study hours asks…",
  "with nothing outside the new hours there is no question".

## 2026-11-22 (Series stay in order by trading slots; a stated "by" is a hard limit)

- **Why:** asked to "reschedule everything by the Tuesday afternoon deadline",
  Soma left three Physics lectures and reading 13–14 on Wednesday, and the
  2026-11-21 order check pushed nine more lecture reviews "to come after" one
  review, one at a time: scrambled (10-20, 10-29, 09-17, 10-01…) and past the
  deadline. The owner wants work organized chronologically, using the reading
  guide.
- **What:**
  - `src/lib/series.ts` (new): `placeInSeries`/`seriesOf` group work that comes
    as a list (same course; reading-guide position from `course_items`, else
    the "from <date>" in the title, else the first number) and `reorderSeries`
    puts a series back in order by trading slots between its movable,
    same-length blocks. No time changes; nothing is pushed later. Oldest first;
    `newest` reverses.
  - The order check in the chat (`assistant.ts`), within-day reclaim
    (`dayReclaim.keepOrder`), calendar clashes (`taskSchedule.ts`) and
    Catch-Up's last pass (`catchUp.ts`) now trade slots instead of moving
    blocks after one another. Only series the change touches; times the
    student stated, and pinned, started or past blocks keep theirs. Chat cards
    say "Back in order with the rest of its series … no new times".
  - `"by":"YYYY-MM-DD HH:mm"` (reply-wide, or on a block/change): no card of
    the reply ends after it; what doesn't fit, and cards that need it, come back
    as one question ("… don't fit before Tue 5:00 PM: …"). Prompt: DEADLINES
    and SERIES sections; CONTEXT `series` lists each series once, with its days
    and "out of order".
- **Tests:** `tests/work-order.spec.ts` (series: date order in place,
  newest-first, fixed and different-length blocks, reading-guide order; reclaim
  trades slots); `tests/ai-missed-now.spec.ts` (09-29 and 10-22 trade slots,
  nothing later; a stated time wins over order; nothing placed after `by`);
  `tests/calendar-clash.spec.ts` and `tests/catch-up-priority.spec.ts` updated
  to trading slots.

## 2026-11-21 (A to-do list under the calendar; only what a change touches moves)

- **Why:** the owner: "there isn't a list of todos; everything lives on the
  calendar, which makes rescheduling hard, especially because removing one
  thing means it's gone forever". Removing a task's last block deleted the
  task, the Tasks page listed only tasks with a due date, and each mover
  decided on its own what to move. Owner's direction: never clear and redo
  the schedule, move only what's affected; show everything on Tasks with a
  professional tag for tasks with steps or several sittings, and a filter;
  keep Catch-Up and the within-day rescheduling.
- **What:**
  - **Nothing is lost.** `deletePlanBlock` (`liveData.ts`) takes a block off
    the clock and keeps the task (it stays under Any time that day and on
    Tasks). Only an explicit delete takes the task: `deleteTask`, the
    editor's **Delete task**, **Delete task** in Task details, Remove on a
    block with no time, or the AI's "delete"/"drop"/"cancel" (`"task":true`).
    Edit plan's trash button is **Remove**; the editor has **Remove time** and
    **Delete task**. AI "remove" cards say "Take off the clock … it stays on
    your list"; delete cards say "Delete this task for good" and keep the
    recorded-time choice.
  - **Tasks page is the whole list** (`TasksTab.tsx`, new `lib/taskList.ts`):
    a "No due date" section lists open undated tasks from the last 30 days
    (older Day View to-dos stay out), each with where it stands (Scheduled
    …, Missed …, No time yet) and **Schedule it** (first open slot in the
    next week, inside study hours). **Multi-step** and **Multi-session** tags
    on any row. A filter bar (course, status, type, due date), remembered per
    account in this browser; dragging is off while filtered.
  - **Only affected blocks move** (`workOrder.affected`): covered (an event,
    a stated time, or work put back first now sits on it), missed, out of
    order (work it comes after now starts after it), or past its last day.
    Each block once, never pinned or started ones. Wired in as the order check
    after moves: within-day reclaim (`dayReclaim.keepOrder`), calendar clashes
    (`taskSchedule.ts`: the moved block trades places with the one that should
    follow it, or that one goes right after it), and the chat (a card that
    puts chapter 5 after chapter 6 adds a card moving chapter 6 after it).
- **Tests:** `tests/work-order.spec.ts` (affected rules; reclaim keeps order);
  `tests/tasks-page.spec.ts` › "Tasks lists work with no due date…",
  "Schedule it puts work with no time…"; `tests/ai-missed-now.spec.ts` ›
  "moving chapter 5 after chapter 6…"; `tests/calendar-clash.spec.ts` › first
  test now expects the reviews to keep their order; `tests/live-dashboard.spec.ts`
  and `tests/ai-remove-blocks.spec.ts` updated for Remove vs Delete task.
- **Not done:** a task can't be saved with no day without knowing the
  `todos.date` column allows it, so a block taken off the clock keeps its day
  (Any time) rather than leaving the calendar entirely.

## 2026-11-20 (Missed work goes back by priority and in order; your words win; your blocks need a yes)

- **Why:** two blocks missed on Thursday (Physics reading 12.7–12.11, Review:
  CS 61A lecture from Mon 11-09) went to Sunday, because Friday and Saturday
  were full of old lecture reviews and Catch-Up only filled open time. Then
  "I'm doing the physics reading I missed yesterday right now til 1pm" made a
  second 12.7–12.9 block, couldn't link it ("already planned in another
  block"), and refused it ("overlaps a scheduled session") over an untouched
  11:00 review. The owner wants: high-priority missed work back right away with
  other work moving aside, low-priority work free to go far out; work that comes
  first kept first (a missed chapter 5 before chapter 6); the student's words
  over everything, and a block they placed never moved without a yes.
- **What:**
  - `src/lib/workOrder.ts` (new, pure): `priorityOf` (dated work keeps the
    Tasks order; missed undated work counts as due the day it was planned;
    undated work to come goes last, earlier day first) and `comesBefore`
    (reading-list position, a smaller number in the same title, an earlier
    "from <date>"; same course only).
  - `src/lib/catchUp.ts` `buildCatchUp`: most urgent first, with work that
    comes first ahead of what it comes before. What fell behind (missed,
    overdue, due today or tomorrow) takes an open slot from today on or else
    the slot of lower-priority, unstarted, unpinned blocks (up to three side
    by side), which move to the next open time, never past their due day.
    Work due later only takes open time. A last pass puts work that comes
    first into the slot of what it comes before, and moves that one after it.
    Scheduler sittings, started blocks and calendar events never move. Blocks
    the student placed come back as `offers`, never moved; `movePinned` is
    their yes. New `moves` and `offers` on the plan.
  - `src/components/DashboardV2/CatchUp.tsx`: a "Moved to make room" list,
    "You placed these yourself" with a Move it button, and the moves saved
    before the work that takes their time.
  - `src/lib/assistant.ts`: a stated time also clears an ordinary block whose
    time has come and that nobody started (it was sittings only). A new block
    whose sections all belong to one upcoming block becomes a move of that
    block, whole (replaces the "already planned in another block" unlink). A
    move of a block the student placed says "You set this time yourself" and
    is marked `confirm`: Accept all leaves it, and the cards that need it, for
    their own Accept. Prompt: work they missed or are doing now is the entry
    already in plan, moved by its id.
- **Tests:** `tests/catch-up-priority.spec.ts` (owner's Nov 20 board: both
  misses today, three old reviews to Sunday; due-later work only takes open
  time; chapter 5 before 6; pinned blocks offered, not moved; `comesBefore`,
  `priorityOf`); `tests/catch-up-dashboard.spec.ts` › "Catch-Up moves
  lower-priority work aside…"; `tests/ai-missed-now.spec.ts` (the reading moves
  to now–1 PM and the review moves; a pinned review says so and waits for its
  own Accept); `tests/reading-progress.spec.ts` › "sections already in an
  upcoming block move that block…" (was "cannot re-plan").

## 2026-11-19 (Soma's AI sees exam dates 60 days back and ahead)

- **Why:** asked to plan for finals "due on the date and time I put in my
  calendar", Soma said it couldn't see them. They were on the calendar four
  weeks out (Physics 5A Dec 15, CS 61A and MATH 53 Dec 18), but the AI only
  gets the next seven days of events. The owner asked for exam dates up to 60
  days ahead, and back.
- **What:** `askSoma` in `src/lib/assistant.ts` reads the calendar from 60
  days before to 60 days after today, alongside the plan. `examEvents` keeps
  events whose names say final, midterm, exam, quiz or test, drops repeats,
  sorts them and caps the list at 20. They go to the AI as CONTEXT `exams`,
  for example "Tue 2026-12-15 15:00–18:00 Physics 5A Final", with "past" on
  ones that are over. The prompt's EXAM PREP rule says to take exam dates
  from there and never say an exam listed there isn't on the calendar. A
  failed read goes without the list and never blocks a reply. Placement is
  unchanged: blocks still go only in the next seven days (the Nov 5 rule).
- **Tests:** `tests/ai-exam-dates.spec.ts`: exams 60 days back and ahead come
  through and classes and far-off events don't; no exams means no key; a
  failed read still replies.

## 2026-11-18 (AI page dictation works like the dashboard: no auto-send, no spoken replies)

- **Why:** on the AI page, dictation stopped at the first pause between words
  and sent the message by itself, then read Soma's reply aloud in the
  browser's voice. The owner wants it to work like voice-to-type: words go
  into the box and nothing is sent until they press Send. The mic button also
  looked different from the dashboard's.
- **What:** `src/components/AI/AITab.tsx` drops its own speech code
  (one-shot recognition, auto-send effect, `speechSynthesis` read-aloud) and
  uses the shared `src/lib/useSpeechInput.ts`, the same hook as the dashboard.
  It keeps listening through pauses until you press stop. Words are added to
  whatever is already typed. Pressing Send stops the mic. A blocked mic shows
  an alert, and browsers with no speech recognition show no mic button. The
  chat no longer asks the AI for the short "VOICE" reply, since nothing is
  read aloud. (The `voice` option in `src/lib/assistant.ts` is now unused but
  was left in place.) The button is the dashboard's: an outlined square with
  a mic icon, which becomes a stop square with a red pulse while listening
  (`.micBtn`/`.micOn` in `AITab.module.css`, sized 40px to the AI composer).
- **Tests:** `tests/dashboard-voice.spec.ts`: "AI page: dictation keeps
  listening through pauses, never sends by itself, and nothing is read aloud"
  and "AI page: stopping dictation leaves the words in the box unsent".
- **Setup:** none.

## 2026-11-18 (Landing logo wall trimmed to 8 schools for now)

- **Why:** the owner wants a shorter "Used by students at" wall for now.
- **What:** the wall's list moved to `src/components/Landing/universityWall.ts`.
  `UNIVERSITY_WALL_FULL` keeps all 11 schools; `UNIVERSITY_LOGOS` (what shows)
  is UC Berkeley, Cornell, UC Irvine, Rutgers, UC Davis, Emory and Carnegie
  Mellon. To restore the full wall, point `UNIVERSITY_LOGOS` at
  `UNIVERSITY_WALL_FULL`. No logo files were deleted.
- **Boston College:** added as `public/university-logos/boston-college.svg`,
  the public-domain "Boston College Logotype.svg" from Wikimedia Commons
  (checked: no scripts). It's on the wall now, so 8 schools show, and it's
  in `UNIVERSITY_WALL_FULL` too.
- **Tests:** none; `npm run build` passes.
- **Setup:** none.

## 2026-11-18 (Pieces of one task cut up by breaks join back into one sitting)

- **Why:** after the fix below shipped, the owner's Project 4: Animator
  checkpoint 1 still sat as 3:00–3:40, 3:50–4:05 and 4:15–4:20. These were the
  pieces earlier runs had left. Once out from under the math block, each one was
  "fine where it is", so nothing put them back together.
- **What:** `src/lib/taskScheduler.ts` step 1 (`joinPieces`) runs before
  sittings are kept. Sittings of the same task on one day join into the first
  one when all of these hold:
  - they are back to back, apart by no more than the break (+5 min);
  - none is Focus-started, pinned, done or past (one whose time has come but
    nobody started counts);
  - the joined sitting stays within the longest sitting.

  Joined sittings then go through the normal checks: if the joined time is
  free it's saved there, otherwise it moves whole. The others are removed.
  Tasks with steps or a set number of sittings are left alone. Sittings far
  apart on a day stay as they are. A sitting placed twice in one run keeps
  its last time.
- **Tests:** `tests/task-scheduler.spec.ts`: "back-to-back pieces of one task,
  apart only by breaks, join into one sitting" (the owner's board at 3:03 →
  3:00–4:00) and "sittings of one task far apart on a day, or with a set
  number, stay as they are".
- **Note:** `tests/ai-plan-changes.spec.ts` "renaming one block of a task with
  two blocks…" fails on and off with or without this change (strict-mode
  locator, timing). `tests/ai-load-limit.spec.ts` was already failing.
- **Setup:** none. The owner's pieces join on the next dashboard load.

## 2026-11-18 (A sitting whose time has come no longer splits into shards or stays under your block)

- **Why:** at 12:29 PM the owner said "im doing the math homework ... from now
  until the math discussion". Math went in at 12:29–2:00, but Project 4:
  Animator checkpoint 1 was left as 1:00–1:15 and 1:25–1:30 under it, plus
  3:00–3:40, so the dashboard drew the overlaps side by side.
  - The task scheduler treated an unstarted sitting whose start had passed
    as under way. It held its time whatever covered it, and counted only the
    minutes left, while the task's total counted all of it. So every run
    during that sitting added a new one for the minutes that went by (a
    1:00–1:15 run at 1:05 added 1:25–1:35).
  - The stated time couldn't move it: blocks starting within 5 minutes of
    now are never movable.
- **What:** `src/lib/taskScheduler.ts` step 1: only pinned or Focus-started
  sittings hold their time no matter what. An unstarted one whose time has come
  counts whole if its time is still free, and moves like any clash if a block
  now covers it. Re-placing missed work takes a remainder too small to be its
  own sitting (under the shortest piece) into the missed one. Missed sittings
  left over then come off instead of staying as a missed 5 minutes.
  `src/lib/assistant.ts` `movable`: a time the student states also moves a
  scheduled sitting whose time has come but has no Focus on it. Soma's own
  picks keep the 5-minute rule.
- **Tests:** tests/task-scheduler.spec.ts (no sitting added for passing
  minutes; a covered one moves and a Focus-started one holds; the Nov 18 board
  at 1:10, 1:22 and 1:27 ends with nothing under math, nothing under 15
  minutes, 60 in all). tests/ai-reschedule-pipeline.spec.ts (a stated time
  at 1:05 offers "Moves from 1:00 PM–1:45 PM" and Accept puts it after 2:00).
  All 4 fail on the old code.
- **Setup:** none. The owner's existing pieces are fixed on the next scheduler
  run (dashboard load).

## 2026-11-17 (Ask Soma reschedules in one fixed order; Accept places a card again)

- **Why:** at 5:23 PM the owner sent "push project 4 for later, im doing math
  right now for 2 hours, then oral presentations. im not attending large
  group." Soma put Project 4 between math and Oral Presentations. Each block
  took the first gap that fit it, so there was no "then", and "later" named no
  other day, so the move was pulled back onto today. The follow-up "now oral
  presentations immediately after math" (typed "no") got a break added and
  Project 4 sent to Thursday, which the reply claimed without a card. Earlier
  a Lab 10 card had no room at Accept and could only be dismissed. Owner's rules:
  "later" is the next open time before it's due (later today if there's
  room, else ask about another day), leaving room for a task's later steps;
  work being rescheduled pushes aside only lower-priority work; a card whose
  time is gone is placed again and asked about again.
- **What:** placement now runs in one fixed order (`src/lib/replan.ts`, pure,
  wired into `interpret` in `src/lib/assistant.ts`):
  1. The model reports intent: new `"sequence":{anchor, items}` for an order
     the student gave, and `"later":true` on a move. There's also a prompt
     rule for reading fast typos in context.
  2. A sequence is laid back to back from its anchor (`layChain`). It flows
     past classes they attend and started/done/on-timer work. Their other work
     in the way is moved by `clearFor`, as for a stated time (Keep both still
     offered).
  3. `later` (`placeLater`) goes in the first open time after now, after where
     the block was and after the sequence. It must end before its due time
     and leave room for later steps (`fitsAfter`, steps read from the sitting
     row). With no room that day, the card asks "No room left today after
     8:20 PM. Put it Wed 8:00 AM–8:45 AM?".
  4. Soma's own picks (`makeRoom`) move only work ranked below what is being
     placed (`movable` + `outranks`, rank from `effectiveRank` with the
     student's own deadline). Stated times and sequences aren't limited by
     rank (your words first).
  5. Whole-board check before any card shows: this reply's cards (every
     split piece), cards from earlier turns that stay, the plan, and classes
     not skipped (unless allowed by overlapOk or a stated time). A card that
     lands on an earlier waiting card is read again with that card held;
     anything still clashing is asked about.
  6. A reply that says it moves something no card changes goes back to the
     model once; if it stays, that sentence is cut (`unbackedClaims`).
  - Accept (`applyProposal` → `placeAgain`): a move or new block whose time is
    taken or already over is placed again against the current plan. The card
    gets the new time and the student is asked again ("…now fits 6:30
    PM–7:30 PM. Accept again to keep it." / "Put it Wed 8:00 AM–9:00 AM? It's
    waiting on Wed: accept it there, or Accept all."). A move whose block
    moved since (the task scheduler) is checked where the student wants it,
    not refused. A stale delete is still refused. Accept all leaves re-placed
    cards for a second Accept (`PlacedAgain`).
  - `statedRange` (`src/lib/statedTime.ts`): a bare number right after a name
    word is part of the name. "Move project 4 to 5:30 pm until 6:15 pm" read
    as 4:00–5:30 PM before.
- **Tests:** tests/ai-reschedule-pipeline.spec.ts (the Nov 17 replay comes out
  math 5:23–7:23, oral 7:23–8:23, Project 4 8:25–9:10; later with no room asks
  about tomorrow; later on a step that leaves no room for the next step asks;
  only lower-ranked work moves; Accept re-places, and on a full day offers
  tomorrow; a new card never lands on a waiting one; an unbacked claim is
  retried and cut). All 8 fail on the old code. tests/replan.spec.ts (pure
  steps, the name-number parse). A real-model check of the same messages is in
  the pipeline spec, skipped without ANTHROPIC_API_KEY.
- **Not verified:** the real-model check (needs the owner's key). The prompt
  rules for `sequence`, `later` and typos only work if the model follows them.
- **Setup:** none. No schema change.

## 2026-11-17 (Habits: one add row after removing the last habit)

- **Why:** the owner saw two "Gym / 5× a week / Add" rows. Removing the last
  habit in Edit left Edit on, so the empty widget's add row and Edit's both
  showed, and Edit's button (only shown with habits) was gone.
- **What:** `Habits.tsx`: Edit's add row only shows with habits listed, and
  Edit ends when the last habit goes.
- **Tests:** habits.spec.ts ("the Habits widget: add a habit…": one add row
  after removing the last; fails on the old code).

## 2026-11-17 (another account on the same browser saw the last one's habits)

- **Why:** the owner saw habits shared across accounts. Signing in as a
  second account on the same browser cleared the last account's Canvas and
  Google caches (`claimLocalCache`, 2026-10-30) but not `soma_settings`, this
  browser's settings copy. The Habits widget starts from that copy and kept it
  when the new account had no habits on the server, so the last account's
  habits showed (and Soma read them), and adding or checking one saved the
  whole list into the new account. The same copy carried the dashboard layout,
  study hours and scheduling preferences across accounts.
- **What:** `claimLocalCache` (`src/lib/storage.ts`) resets `soma_settings`
  to just theme and time format when a different account signs in.
  `habits_leak_check.sql` (read-only) lists accounts whose saved habits match
  another account's, with a commented one-account clean-up.
- **Tests:** habits.spec.ts ("another account signing in on this browser
  never sees or saves the last account’s habits": fails on the old code).

## 2026-11-17 (Message the developer: a reply preview beside the bubble)

- **Why:** the owner asked for a clear notification when a student gets a reply.
- **What:** `SupportChat.tsx`: besides the red count on the bubble (it pops in
  now), the newest unread reply shows as a card beside it ("The developer
  replied" + two lines); clicking opens the chat, × hides it for that reply
  (`soma_support_preview_<user id>`). Checked every 30 s (was 60) and at once
  when the tab comes back. `unreadReplies` returns the count and the newest.
- **Tests:** referrals-support.spec.ts (preview opens the chat and clears;
  a hidden preview stays hidden, the badge stays until read).

## 2026-11-17 (Message the developer: an automatic reply)

- **Why:** the owner asked for an automatic message telling students their
  message was sent and the developer replies within 48 hours.
- **What:** `SupportChat.tsx`: while a student's last message has no answer,
  a bubble under it says "Got it, your message was sent. The developer reads
  every message and replies within 48 hours…", marked "Automatic reply". It's
  drawn in the chat only, never saved: no unread badge, nothing in the
  owner's inbox or Discord. It goes away once the owner replies.
- **Tests:** referrals-support.spec.ts ("a student messages the developer…":
  shown after sending, gone after the reply, no row saved).

## 2026-11-17 (a free week takes 5 friends, not 3)

- **Why:** the owner changed the rule: 5 friends within 2 months earn a free
  week (still at most one every 2 months; 10 at once is still one week).
- **What:** `FRIENDS_NEEDED = 5` in `api/_referrals.ts` and in
  `src/lib/referrals.ts` (the copy on sign-up, the daily popup and Settings
  reads it). Keep the two in step.
- **Tests:** referrals-support.spec.ts (5 earn one, 4 don't; the fifth
  grants, the sixth through tenth don't), onboarding.spec.ts.

## 2026-11-17 (the invite link at the end of sign-up, and once a day for non-payers)

- **Why:** the owner asked for Invite friends in sign-up and as a popup for
  every non-paying user once a day, the first time they open Soma.
- **What:**
  - Sign-up's last step ("You're all set") shows the invite link with Copy
    and the progress dots (`src/components/shared/InviteLink.tsx`).
  - `src/components/shared/InviteNudge.tsx`: "Get a free week of Soma", 1.5 s
    after opening an app page, once a calendar day per account on this browser
    (`soma_invite_nudge_<user id>`, set when it opens, so a refresh doesn't
    bring it back). Only for free, trialing, trial_extended and ended-trial
    statuses; never for active subscribers or accounts given access by hand
    (a paying student's free week reads as active). Not on the day the
    account was made (sign-up showed it), not during sign-up or the tour, not
    on Settings → Invite friends. Esc, "Maybe later" or a click outside closes it.
  - Neither shows anything if the link can't load (migration not run).
- **Tests:** referrals-support.spec.ts (popup once a day and back the next;
  none for a subscriber; none on the sign-up day), onboarding.spec.ts (the
  last step shows the link).

## 2026-11-17 (Invite friends: a free week; Message the developer: a chat bubble)

- **Why:** the owner asked for a referral reward and a way for students to
  reach them right away about a bug, in a chat box like Reclaim's, answered
  by the owner (no AI) with a notification.
- **What:**
  - Invite friends (Settings → Invite friends, `?section=invite`): each
    student gets `somastudy.app/?ref=<code>`. The visit keeps the code on the
    browser (`src/lib/referrals.ts`); a new account (≤7 days old, email
    confirmed) that signs in there counts once for the sharer. **Rule (owner):
    3 friends within 2 months = 1 free week, at most one every 2 months**; 6 at
    once is still one week, and friends from before the last week never count
    again (`api/_referrals.ts` `referralProgress`).
  - The free week (`planReward`): a Stripe trial runs 7 days longer; **a
    paying subscriber's next charge moves 7 days later** (owner's choice):
    Stripe `trial_end`, no proration. Stripe calls that a trial, so
    `subscriptions.free_week_until` keeps them a subscriber in Soma:
    `computeStatus` (`_trial.ts` `paidFreeWeek`) says active, and the AI
    budget stays monthly (`_budget.ts`), not the trial's. A card-free trial
    starts a week later; accounts free by hand get nothing (`not_needed`);
    anyone else keeps it `pending` and their next checkout adds 7 trial days
    per week (marked given by the webhook).
  - Message the developer (`src/components/Support/SupportChat.tsx`): a
    bubble bottom-right on every signed-in page, below the Focus pill. Students
    send through the server (`api/_support.ts`), which saves first, then posts
    to Discord (`DISCORD_SUPPORT_WEBHOOK_URL`, mentions off, a reply link
    `/dashboard?support=<id>`). The owner's bubble (is_soma_owner) is an inbox
    of every conversation; replies go straight to the table (RLS). Unread
    replies show a badge (checked every minute; every 8 s while open).
  - Both live as actions in `api/stripe.ts` (referral-status, referral-claim,
    support-send): the project is at Vercel's 12-function limit.
  - Subscription reads use `select('*')` so the new column is read once the
    migration runs and nothing breaks before. Top-ups check `computeStatus`.
  - Delete account clears referral_codes and referral_rewards; referrals and
    support_messages cascade. The Data Deletion page lists them.
- **Tests:** tests/referrals-support.spec.ts (the rule, the free week by plan,
  a paying free week is still a subscriber, claims only from new accounts,
  the third friend grants once, a message survives Discord failing, the
  chat for a student and the owner, the invite card, the ?ref= claim).
- **Setup still needed:** run `referrals_support_migration.sql` in Supabase;
  add `DISCORD_SUPPORT_WEBHOOK_URL` in Vercel (Production) and redeploy.

## 2026-11-17 (a step worked on counts as placed; the timer shows on its own sitting)

- **Why:** with Quiz 12's step 1 focused on 1–2 PM and step 2 at 3–4 PM, the
  dashboard still said "doesn't fit before it's due" and Tasks "1h doesn't
  fit". An ended sitting that was worked on was neither missed nor counted, so
  its step looked unplaced and, having to come before step 2's 3 PM, didn't
  fit. And "Paused" showed on the 3 PM sitting, not the 1 PM one the timer was on.
- **What:** `taskScheduler.ts`: an ended, started step sitting sets its step's
  end (`stepEnd`), as a kept one does. `LiveDashboard.tsx` `timedBlock`: with
  several same-named sittings that day, the timer belongs to the one its
  session started in, else the nearest (used for the live time and Focus).
- **Tests:** task-scheduler.spec.ts ("a step worked on in its sitting, now
  over, counts as placed"), tasks-page.spec.ts ("the running timer shows on
  the one it started in"); both fail on the old code.

## 2026-11-17 (a sitting being focused on is never missed)

- **Why:** the owner moved Physics 5A Quiz 12's sitting to 1–2 PM and
  focused on it. With the timer still running at 2 PM, the dashboard called
  the sitting missed and the scheduler moved it to 3 PM; the block they were
  working in disappeared. A Focus session is saved only when the timer stops,
  so neither check saw it: `runReclaim` looked at `focusedSeconds`, and
  `sittingsOf` at saved history. A pin holds only until a sitting is missed
  (2026-11-16), so it didn't help.
- **What:** `sittingsOf` (`src/lib/taskSchedule.ts`) counts a sitting as
  started when the running timer (`readMirror`, this student's, same course
  and task) overlaps it (`liveFocus`). `runReclaim` (`LiveDashboard.tsx`)
  leaves out the block whose task the timer is on. Started sittings never move.
- **Tests:** tests/tasks-page.spec.ts ("a sitting being focused on past its end
  time is not missed": fails on the old code).

## 2026-11-17 (step-named sittings, done cards open, no Plan it, Add task button, steady drag, steps re-placed)

- **Why:** the owner's review of the 2026-11-16 release, and Physics 5A Quiz
  12 still had a step "not on your plan" beside an open hour before its due
  time.
- **What:**
  - Scheduler (`taskScheduler.ts` `placeSteps` / `trySteps`): when a step
    finds no room after the one before it, the task's movable step sittings
    are placed again, in order, from a saved state. Quiz 12's first step had
    kept 3–4 PM (1–2 PM was held by a suggestion when it was placed), so the
    second had nowhere before 4 PM; now they go 1–2 and 3–4.
  - Due cards: no "Plan it" button. Imported work is scheduled on its own, and
    the card's own click opens Task details (Deadlines still opens Plan it).
  - A step's sitting leads with the step's name; "Planned · <task>" under it
    (`step` on the block, from liveData). The title stays the task's, so Focus
    logging and Insights don't change.
  - A checked-off due card opens its details like an open one; a done Canvas
    assignment opens its own task (`duePanel`). Completed blocks already did.
  - Tasks page: "+ Add task" opens Task details, empty ("Add a task"), in place
    of the add row; a new task gets its kind from the title as before.
    "Finish a day early" copy now says it's an aim.
  - Add popup: it no longer shook while dragging. Its note changed length as
    the block moved, so the centred popup moved under the pointer. The popup
    now sits at the top and the note has room for two lines. The calendar is
    the whole day, scrolled to the block, so its hours never shift.
- **Tests:** task-scheduler.spec.ts (a later step with no room re-places the
  steps; fails on the old code), tasks-page.spec.ts (step heading; a done due
  card opens details, no Plan it; a completed block opens Edit block; Add task
  through the dialog), brain-dump.spec.ts (the block stays under the pointer
  through a drag into the early morning; fails on the old code).
  ai-make-room.spec.ts reads the card instead of the removed time list.

## 2026-11-16 (your words first: chat, scheduler, add popup, drag to move)

- **Why:** the owner asked Ask Soma for physics until the 4 PM discussion,
  the 1–2 PM oral presentation sitting pushed to tomorrow, and yesterday's
  missed math homework after tonight's 7:45–8:45 sitting. The scheduler
  pulled the oral sitting back to today 3 PM and pushed tonight's to Tue;
  math was refused ("study hours end at 9 PM"); Accept hit "That time
  overlaps a scheduled session"; "2 tasks don't fit" showed for work that
  fit by its real due date; a task due 4 PM today with two 1 h steps stayed
  unscheduled beside two open hours; Quiz 7, moved to Tue, had no Due card
  there. The owner also wanted the brain-dump add popup free of presets and
  slots, and drag to move in edit mode. Study hours and "finish a day early"
  are guides for Soma's own placing, never limits on the student's.
- **What:**
  - Scheduler (`src/lib/taskScheduler.ts`): each task has `dueT`, its real
    deadline. Placement tries Soma's finish day first, then spills to `dueT`;
    only what misses `dueT` is at risk. A sitting already placed is fine up to
    `dueT`. `safe()` judges lower tasks by their real deadlines, and work due
    today wins today's time. "Work on it until" stays hard (the student's own
    choice). A set number of sittings re-cuts only when there are too many;
    one moving no longer releases the others (`placedN` counts this run's). A
    pinned sitting holds until it passes unstarted, then moves like any miss.
  - Runner (`src/lib/taskSchedule.ts`): waiting chat moves, and every piece of
    a split one, hold their time; at-risk task names are passed to the note.
  - Ask Soma (`src/lib/assistant.ts`, `statedTime.ts`): "after" a plan entry
    the student named (`afterNamed`) goes right when it ends, as a stated time:
    past study hours, moving what's in the way. Chained moves stay bounds. A
    typed range that is exactly a block's time names that block, not the new
    work's time. Yesterday's missed blocks carry ids (`missedYesterday`) and
    can be moved; "yesterday" no longer counts as another day. Every move the
    student asked for is pinned, in the browser and on the sitting row. The
    "Review the suggested changes…" and "Times from your open slots" lines are
    gone; the prompt caps a proposal reply at three short sentences and never
    refuses over study hours.
  - Dashboard: a "Planning" bubble in the chat and Send off while a message
    is in flight (`thinking`, `sending`). Due cards for scheduled or moved
    work show at the top of their day even with a same-named sitting there.
    MoveNote names the tasks that don't fit, spaced from the moves list.
  - Add popup (`BrainDump.tsx`, `planDump`): no length or day chips. The
    day's calendar is the picker: drag the block anywhere (over events, past
    study hours, past midnight), drag its bottom edge for the length, tap to
    start it elsewhere, or type Start/End; arrows step through 14 days.
    Overlaps and "outside your usual study hours" are notes, never blocks.
    "No set time" and "Make it a task" are checkboxes at the bottom.
  - Edit mode (`DashboardV2.tsx`): a grip on each editable timed block drags
    it to a new start on the same day, onto open time or any block (5-minute
    steps, live "Move to …" label, Escape cancels). Saved like an edit, which
    pins; a sitting moved by hand is also pinned on its row (`LiveDashboard`).
- **Tests:** tests/task-scheduler.spec.ts (finish-early spills to the due
  date; the count re-cut leaves a fine sitting; the Nov 16 Quiz 12 case gets
  1–2 and 3–4 PM, fails on the old code; a pin holds until missed),
  tests/ai-follow-your-words.spec.ts (math to 8:45–10:45 PM past a 9 PM study
  end, pinned; the Planning bubble and Send), tests/brain-dump.spec.ts (the
  popup's drag, edge, typed times, next day past study hours; drag in edit
  mode pins). Tests that read the removed reply lines now read the cards.
- **Not done:** `claude-connector.spec.ts:440` failed once in a full run and
  passes alone, before and after these changes.

## 2026-11-15 (blocks not started on time move again)

- **Why:** the owner noticed blocks they didn't start on time had stopped
  moving. Not intended. Since the task scheduler, a scheduled task's sittings
  are held fixed by same-day reclaim and moved by the scheduler instead, and
  with imported work scheduled by default nearly every block is a sitting.
  The hand-off waited on `block.ended`, which liveData sets when the plan is
  read; with the dashboard left open it never flipped, so the scheduler never
  heard about the miss.
- **What:**
  - `runReclaim` (LiveDashboard.tsx) finds missed sittings by the clock:
    today, Planned, no Focus, and `rangeOf(time)[1] <= nowMinutes()`.
  - `plannedOn` (moved to the pure src/lib/taskScheduler.ts, re-exported
    from taskSchedule.ts) counts a sitting that passed unstarted, within the
    14-day lookback, as still owed. Before, a task with no length set could
    work out that nothing was owed and leave the missed sitting in the past.
- **Tests:** tests/tasks-page.spec.ts ("a sitting not started on time moves,
  with the dashboard left open": fails on the old check), and
  tests/task-scheduler.spec.ts (plannedOn counts misses, not old history).

## 2026-11-15 (audit fixes: three server checks, two scheduler bugs)

- **Why:** a read-through of master for bugs and security flaws; the owner
  picked these five to fix first. The others are listed, unfixed, at the end.
- **What:**
  - Canvas feed (`api/canvas-ical.ts`): the feed is read through `safeFetch`
    (`readFeed`), like the course-site import. Its own check followed
    redirects without looking where they led, missed some private address
    forms, and had no size limit. Feeds over 5 MB are refused.
  - Document text (`api/extract-document.ts`): `ownsPath` refuses a file path
    outside the student's own folder. The path is on a row the student can
    write and the download uses the service role.
  - Delete account (`api/delete-account.ts`): `stopBilling`. If the Stripe
    subscription can't be canceled, nothing is deleted and the student is
    told to retry. A failed cancel used to be ignored, leaving a subscription
    charging an account that no longer existed. A subscription Stripe no
    longer has, or one already canceled, doesn't block.
  - Scheduler (`src/lib/taskSchedule.ts` `plannedOn`): Focus logged and a
    ticked sitting were added together, so a task with a guessed length
    (all auto-added Canvas work) doubled when its sitting was focused through
    and ticked: it stayed open and got another sitting. Work done is now the
    larger of the two, as "what's left" already counted it.
  - Scheduler (`closeHandedIn`, same file): a task linked to a Canvas
    assignment that Canvas shows as handed in is checked off and its future
    sittings removed, on every run. Before, the sittings stayed and each
    missed one moved to the next open time until the due date. Only `status`
    is written.
- **Tests:** tests/import-schedule.spec.ts (feed redirect to a private
  address, feed shape), tests/delete-account.spec.ts (`stopBilling`,
  `ownsPath`), tests/tasks-page.spec.ts ("Focus through a sitting, then
  ticking it…", "work handed in on Canvas…"; both fail on the old code).
- **Setup:** none.
- **Found, not fixed:** Google Calendar tokens readable from the browser
  (`google_calendar_connections` policy; needs a migration); the session
  token in the calendar OAuth `state`; rules for `subscriptions` and other
  base tables aren't in the repo to check; tasks due over ~60 days out are
  re-placed daily; a typed task with a `kind` opens as imported in details;
  finishing on Deadlines leaves future sittings, and Undo on Tasks reopens
  only one task; hand-moved blocks are pinned in one browser only; sittings
  read an hour off across a clock change; two tabs can double-place.

## 2026-11-15 (walkthrough, landing page and legal pages catch up with task scheduling)

- **Why:** the owner asked for the tour, the landing page and the legal notes
  to reflect the task scheduler and task details.
- **What:**
  - Walkthrough: a new Tasks stop after Deadlines (`data-tour="tasks"` on the
    Tasks add row, fallback the sidebar item); Today's plan mentions due
    cards opening task details; Brain dump mentions "Make it a task"; Due
    soon's Plan it says what it does now; Settings mentions Scheduling; the
    last stop mentions Tasks.
  - Landing: "Nothing moves until you accept it" was no longer true and now
    says AI suggestions wait, scheduled sittings move only when they must;
    step 2 is "Your work schedules itself"; the sittings feature drops Plan
    it and the "1 of 3" names for named steps; FAQ: free list includes
    self-scheduling tasks, "How does the plan adapt?" corrected, new "Do I
    need the AI to get a schedule?".
  - Legal (in-app LegalPage.tsx and the static public/privacy.html,
    public/terms.html, which tests/legal-pages.spec.ts keeps identical):
    Privacy lists task details and the brain dump list among stored data;
    Terms' free tier includes tasks and automatic scheduling (no AI), and the
    warranty disclaimer covers automatically scheduled study times; Billing's
    free-tier line likewise; the AI page says scheduling uses no AI and sends
    nothing to Anthropic; Data deletion lists task details and the brain dump
    list. Dates: November 15, 2026 on privacy, terms, ai, data-deletion.
    No new third party, no new kind of data sent anywhere.
- **Tests:** tests/walkthrough.spec.ts (Tasks stop), tests/legal-pages.spec.ts.

## 2026-11-15 (a set number of sittings is a hard limit)

- **Why:** the owner set HW9.5 to 4h in 2 sittings and the card said "0 of 3
  sittings done". Reproduced: with one open 2-hour stretch before the finish
  day, the second 2h piece didn't fit whole, and the "fill what's left" pass
  split it into 75 + 45 minutes. The count was only the first cut.
- **What:** in `schedule()` (src/lib/taskScheduler.ts), with `count` set:
  sittings still owed take the largest open stretches, one each (window days
  before earlier ones; not capped by the longest-sitting setting); the
  generic tight pass is skipped; bumping is limited to the sittings left;
  and when the count is already on the plan, minutes still owed are reported
  as at risk, never added as another sitting. Sittings that were started,
  even if over, count toward the number.
- **Tests:** tests/task-scheduler.spec.ts ("a set number of sittings holds on
  a crowded day": 120 + 75 placed, 45 reported, stable on the next run).

## 2026-11-15 (a finished due card looks like a completed block)

- **Why:** the owner: "why's the check mark like this, we had one working
  already". The done due card had a filled accent button, a struck title and
  "Done"; completed blocks already show "Completed ✓" and a bare check.
- **What:** DashboardV2 `dueCard`'s done card uses the same look: "Completed"
  with the small check, and a bare 18px check in the actions. That check is
  still a button ("Undo done: …"), styled by `.dueDoneCheck`. No strike, no
  fade, no filled button.
- **Tests:** tests/tasks-page.spec.ts (done card + undo) still covers it.

## 2026-11-15 (sitting count re-cuts; undo a check-off; finished assignments stay, checked) · merged to master with task-details

- **Why:** the owner tested the preview. Oral Presentations set to 2 sittings
  still had 4 on the plan ("0 of 4 sittings done"); a task checked off on
  Tasks couldn't be unchecked; and marking an assignment complete removed
  its card from the dashboard instead of checking it.
- **What:**
  - Scheduler: with a set count, movable sittings that don't add up to it are
    pooled and cut again (`sittingsSettled`: done, pinned, started and missed
    ones count as they are). Before, sittings that were "fine" stayed, so a
    new count only applied to new work.
  - Tasks: "Done: …" carries an Undo that reopens the task; Soma places its
    sittings again.
  - Dashboard: a checked-off assignment stays on its due day as a quieter
    card with the check filled ("Undo done: …" reopens it). Canvas ones come
    from `doneDueItems` (marked done here, not handed in); course-site ones
    from `taskDues`. A Canvas check-off now also finishes its linked task and
    clears its future sittings, which stayed on the plan before. Done cards
    aren't counted in the week strip, progress bar or Due soon.
- **Tests:** tests/task-scheduler.spec.ts (count re-cut, pinned counts),
  tests/tasks-page.spec.ts (undo on Tasks; 4 → 2 sittings; done card + undo).
- **Setup:** `task_details_migration.sql` (and task_scheduler_migration.sql before it).

## 2026-11-15 (a due card moves to your own deadline; a faint one stays on the posted day) · branch task-details, preview

- **Why:** owner: "when I change the due date on a Canvas assignment, the
  block should move to that day; maybe leave a faint block where the original
  belongs."
- **What:** with `myDue` set, the due card (Canvas or course-site) shows on
  that day ("Your deadline (posted for Wed, Nov 18)"), and a faint dashed
  card stays on the posted day ("Posted as due this day · you moved it to
  …"). The faint card opens the details and has no Focus/done; it isn't
  counted in the week strip, the progress bar or the Due soon widget
  (`ghost` on runtime.due; LiveDashboard builds both, DashboardV2 `dueCard`).
- **Tests:** tests/tasks-page.spec.ts (course-site task and Canvas assignment
  both move and leave the faint card).

## 2026-11-15 (course-site tasks on their due day, for real; typed lengths; step times) · branch task-details, preview

- **Why:** Lab 10 was right on Deadlines (Wed Nov 18) but still missing from
  the dashboard's Wednesday. The owner also wanted lengths typed, not picked
  from a dropdown, each step to say when it's scheduled, and asked whether
  "Soma picks" uses AI (it doesn't).
- **What:**
  - The due-card bug: `taskDues` skipped tasks with `assignmentId !==
    undefined`, but a row with no Canvas link carries `null`, so every
    course-site task was skipped. Now `!= null`, and liveData's `todoRow`
    maps null to undefined as storage does. The first fix's test passed only
    because its mock rows left the field out; test rows now carry
    `assignment_id: null`. A managed task with no sittings yet also gets its
    due card (unless it already shows as an untimed block that day).
  - Task details: "How long" and each step's length are typed (`parseLength`
    in lib/taskDetails.ts: "45", "45 min", "1h 30m", "1.5h", "1:30"; a bare
    number is minutes); Sittings is a typed number, empty = automatic. Each
    step shows its sitting's day and time, "Done", or that it gets a time on
    save. "Soma picks" / "Let Soma pick" became "Automatic" / "Clear", and
    the hints say it follows the Scheduling settings, no AI.
  - My guess last entry that Lab 10 was filed under Monday was wrong: its
    date was right. The "(due …)" import rule stays as a real safeguard.
- **Tests:** tests/tasks-page.spec.ts (due card with realistic rows and with
  no sittings; typed step length and sittings; step times),
  tests/task-scheduler.spec.ts (parseLength).

## 2026-11-15 (due card opens like a block; stated times ask; course-site "(due …)" dates) · branch task-details, preview

- **Why:** on the preview the owner found the due card's title a small boxed
  button, its course shown by Canvas's long name in another colour than its
  sittings ("Introductory Mechanics and Relativity" in blue vs PHYSICS 5A in
  purple), and wanted the whole card to open like a block. They also set the
  rule for the AI: what the student says comes first; a stated time over
  something already there should ask whether to move it. And Lab 10 (cs61a,
  "LAB 10 SQL (due Wed 11/18)" in the Mon 11/16 row) wasn't on Wednesday.
- **What:**
  - Due card: its whole body is a button ("Details: …", like a block's
    "Edit: …") that opens task details in the side panel where Edit block
    opens (TaskDetail `variant="panel"`, runtime `duePanel`). The brain dump
    and Tasks page keep the dialog.
  - A Canvas due card shows its task's course name and colour; the due list
    is read again when the courses load (the course match ran before them).
  - Keep both: a suggestion that moves blocks to make room gets a "Keep both"
    button. It adds the block over them (`keepBoth` lets the accept check pass
    the overlap), drops the moves, and pins what stayed so the task scheduler
    leaves it too. A stated time may now offer to move a block the student
    pinned (Soma's own picks still never move pinned blocks).
  - Course-site import: the prompt says a schedule row's date is the lecture
    day and an item's own "(due …)" date wins; `statedDue` in
    api/import-schedule.ts applies it in code from the title or quoted
    evidence (same_as matching uses the corrected date too), and drops the
    "(due …)" from the title. Existing tasks move on the next reread (every
    2 hours) through same_as; no reimport needed.
- **Tests:** tests/tasks-page.spec.ts (panel from the due card; Canvas card
  under the task's course), tests/ai-make-room.spec.ts (Keep both; stated time
  over a pinned block), tests/import-schedule.spec.ts (stated due dates,
  across New Year).

## 2026-11-15 (task details: your deadline, work days, sittings, steps) · branch task-details, preview

- **Why:** the owner wanted to open a due assignment like a block and say how
  it's scheduled: how many sittings, named steps instead of generic sittings,
  their own deadline ("due Wednesday could be due Tuesday for me"), and the
  earliest and latest days to work on it. Brain dump lines could become such
  a task, or stay a one-step to-do.
- **What:**
  - `task_details_migration.sql` (new, NOT run yet): `todos.my_due`,
    `work_from`, `work_until`, `sitting_count`, `steps` (JSONB) and
    `todo_sessions.step_id`. src/lib/taskDetails.ts reads and writes them
    (`detailsFromRow`, `detailsToRow`, `deadlineOf`); saveTodo sends them only
    when set, with a "run the migration" message if the columns are missing.
  - Tasks/TaskDetail.tsx: a dialog opened from a due card's title (Canvas or
    course-site), a Tasks row's title, or the brain dump's "Make it a task".
    Imported work keeps its name, course and posted date; "Your deadline"
    differs from it only when changed ("Use the posted date" resets). Work on
    it from/until, steps (name, length, done), or how long + sittings when
    there are no steps. Saving turns scheduling on and places it again.
  - Scheduler (taskScheduler.ts): `steps` (each open step one sitting of its
    length, after the step before; generic sittings are reused for steps or
    removed; a kept step sitting out of order moves), `count` (that many
    equal sittings), `from` / `until` (replace the start window and finish
    day; no earlier days at all with a chosen start). Runner uses
    `deadlineOf` for the due moment and priority, and writes `step_id`.
  - Fixed while here: a short window put a sitting on a day before the window
    rather than doubling up inside it. The window (one a day, then doubling
    up) now always comes before earlier days.
  - Step sittings show the step after their state ("Planned · Problems 1–3");
    due cards show "Due for you Tue 11:59 PM"; Tasks shows "Due for you" and
    the step count, and its ± buttons are off for tasks with steps.
- **Tests:** tests/task-scheduler.spec.ts (steps in order and reused; done
  step's sitting goes; order kept; count; deadline and work days), and
  tests/tasks-page.spec.ts (steps from Tasks, your deadline from the due
  card, work days + count, brain dump → task).
- **Setup:** run `task_details_migration.sql` (after task_scheduler_migration.sql).

## 2026-11-15 (task scheduler: today stays as planned; due day shows scheduled tasks)

- **Why:** the owner moved a quiz sitting off today to Tuesday (no prep needed
  until hours before). The time it left open made Soma pull Lab 10 (due Wed)
  into today. "It should not touch today's work sesh... I don't want to do
  more work today just cuz I'm done earlier"; the student should be asked
  whether to get later work done. Separately, Lab 10 vanished from Wednesday:
  due cards came only from Canvas, and a course-site task showed on its due
  day only while it had no sittings.
- **What:**
  - `schedule()` (src/lib/taskScheduler.ts) never puts more task time on
    today than today already had (`todayRoom`: the minutes of task sittings
    planned on today, missed ones included). Sittings can shift within today;
    freed time stays free. Exceptions: missed work (behind, not ahead: still
    ASAP) and work whose finish day is today. Work that would only fit with
    today is reported at risk, not moved in.
  - It also returns `todayOpen` and `ahead`: the most important at-risk task,
    else the most important task's next sitting after today, that fits in
    today's open time. The runner (src/lib/taskSchedule.ts) passes it on only
    when today's open time grew since the last run (time opened up, not just
    time passing) and the student hasn't said "Not today" today
    (localStorage `soma_ahead_declined:<user>:<date>`).
  - The dashboard shows "1h opened up today · Get ahead on Lab 10?" with
    "Move it to today" (moves that sitting in, pinned; or adds one for an
    at-risk task) and "Not today" (`AheadNote` in MoveNote.tsx).
  - Due cards include managed course-site tasks with sittings, on their due
    day: "Scheduled by Soma · Sitting planned", no Plan it; the check marks
    the task done and clears its future sittings (LiveDashboard `taskDues`).
  - Moves by hand were already pinned (pinnedBlocks), so the moved quiz stays.
- **Tests:** tests/task-scheduler.spec.ts (freed time stays free and is
  offered; forced-off sittings move within today; missed and due-tonight work
  may use today; only-fits-with-today is offered, at risk), and
  tests/tasks-page.spec.ts (due card on the due day; offer → Move it to today;
  Not today). The add-a-task test now expects "Next: Tomorrow".
- **Setup:** none beyond task_scheduler_migration.sql.

## 2026-11-15 (task scheduler: work starts near its due date; Tasks lists real tasks)

- **Why:** on the preview, the dashboard had Project 4 checkpoint 2 and other
  work due weeks out sitting on today ("I don't want to work on something due
  three weeks later right now"). "Evenly" spread sittings from today to the
  finish day, so the first one always landed today. Separately, Tasks listed
  old open to-dos from June ("K&K Ch.2 — End-of-chapter problem set",
  Personal, overdue Jun 28): every open to-do with a due date was listed,
  including ones never checked off from Day View and earlier versions.
- **What:**
  - Each task has a start window (`startDayOf`): about two days per sitting
    before the finish day, 2 to 14 days (an hour or less is one sitting). A
    45-minute quiz starts 2 days out; six hours, two weeks out. Sittings go
    in the window first; earlier days, closest first, only when the window
    has no room. A missed sitting goes to the earliest time in its window. A
    sitting already placed before its window has to move (that clears the
    ones the first version put on today). "As late as safe" is one day per
    sitting; "As soon as there's time" keeps the old start-today behaviour.
    Settings → Scheduling calls it "Start working" and says what each does.
  - Tasks lists what Soma schedules, plus unscheduled tasks not yet overdue.
    The old to-dos are untouched (still on Deadlines and Day View).
- **Where:** `lib/taskScheduler.ts`, `components/Tasks/TasksTab.tsx`,
  `Settings/SettingsTab.tsx`.
- **Guard:** `task-scheduler.spec.ts` › "work starts near its due date…",
  "a sitting placed before its window has to move…"; `tasks-page.spec.ts` ›
  "open to-dos long past their date are not listed…". Earlier scheduler tests
  now give their tasks the near due dates they meant.

---

## 2026-11-15 (task scheduler: tasks place themselves, no AI)

- **Why:** the owner wanted Soma usable without AI, on a Reclaim-style base:
  write a task with a due date and it lands in a good spot, and keeps a good
  spot as the week changes. Agreed with the owner before building:
  auto-place (no Accept), done a day early, for everyone, Plan it becomes
  this, sittings move only when they have to, no "· 1 of 3" names, a silent
  priority order changed by dragging, more Scheduling settings, a Tasks page
  alongside Deadlines (Deadlines stays).
- **What:**
  - **Scheduler** (`lib/taskScheduler.ts`, pure): a task is a todo with a due
    date and a length; its sittings are its `todo_sessions`, all under the
    task's own name and id. Each run keeps every sitting that is still fine,
    and only moves one that was missed (ended with no Focus and no check, up
    to 14 days back), clashes with something new, runs past the finish day,
    or is no longer needed (logged Focus and checked sittings count; extra
    sittings are dropped or shortened). New time is placed most important
    task first: spread one sitting a day toward the finish day (evenly / early
    / late), then two a day, then any open stretch, then a lower task's slot.
    A missed sitting goes to the earliest open time, taking a lower-ranked
    unstarted sitting's slot if that comes first. Nothing is placed or bumped
    if it would leave a lower task without enough open time before its own
    finish day. Pinned, started and done sittings, calendar events, other
    blocks and waiting suggestions never move. What doesn't fit is "at risk".
  - **Priority:** one list, no labels. Until dragged, a task's place is its
    due date pulled earlier by kind (exam 5 days, project/essay 3, quiz 1,
    reading/discussion a day later). Dragging sets `todos.rank` between its
    neighbours on the same scale, so new tasks still slot in by due date.
  - **Which tasks:** ones the student scheduled (Tasks, Plan it:
    `auto_schedule = true`), and imported work with a due date still ahead
    when "Schedule imported assignments" is on (default). Canvas assignments
    due in the next 21 days, not handed in or marked done, get a linked task
    (by `assignment_id`) so they can be scheduled.
  - **Runner** (`lib/taskSchedule.ts`): reads todos, then the plan out to the
    furthest due date (7–60 days); skips the run if the calendar didn't fully
    load; writes removes, then moves, then new sittings.
  - **Dashboard:** runs on load, after any plan change, Canvas sync or timer
    stop, and when a sitting is missed; waits while a save or the editor is
    open. A note above today's plan lists what moved (day and time) and how
    many tasks don't fit, with "See tasks". Checking off a sitting checks off
    only that sitting (`todo_sessions.done_at`); the task is in progress
    until nothing is left, then done, and its future sittings come off.
    Same-day reclaim leaves sittings alone (they count as fixed there).
  - **Plan it:** asks only how long, then "Schedule it": the assignment
    becomes (or already is) a scheduled task, and the panel lists where its
    sittings went and what doesn't fit. Old waiting Plan it suggestions for
    it are dropped. The due card counts the task's sittings.
  - **Tasks page** (`/tasks`, nav after Deadlines): every open task with a
    due date in priority order; drag (or arrow keys on the handle) to
    reorder; add row (name, course, due, length with Soma's guess); ± 30 min;
    next sitting; "doesn't fit"; check off; expand for sittings with Pin, and
    Stop scheduling / Schedule.
  - **Settings → Scheduling:** finish on the due day / 1 / 2 days early;
    spread evenly / start early / as late as safe; schedule imported
    assignments; usual and longest sitting; break after a sitting; most study
    in a day; hours by weekday (a day off, or other hours). Saved in
    `settings.schedule`; Save reschedules.
- **Where:** `lib/taskScheduler.ts`, `lib/taskSchedule.ts` (new);
  `components/Tasks/` (new); `DashboardV2/LiveDashboard.tsx`, `PlanIt.tsx`,
  `MoveNote.tsx`, `DashboardV2.tsx`, `liveData.ts` (`sitting` blocks, rank,
  `done_at`, `pinned`); `Settings/SettingsTab.tsx`; `lib/storage.ts`
  (`schedule`, rank/auto_schedule sent only when set); `types/index.ts`;
  `App.tsx`.
- **Guard:** `tests/task-scheduler.spec.ts` (spread, stays put, missed moves,
  priority bump and its deadline limit, clashes, pins, logged time, at risk,
  settings, finish-by, rank guess, which tasks); `tests/tasks-page.spec.ts`
  (adding places sittings, arrow-key reorder saves rank, a missed sitting
  moves on the dashboard, checking off one sitting). `ai-plan-changes.spec.ts`
  › "an unscheduled deadline…" now marks its lab `auto_schedule: false`:
  imported work is scheduled on load, and that test is about one that isn't.
  The dashboard's first run starts on load, not on a timer, and never runs
  while a message to Soma is in flight (a timer firing then broke
  `ai-load-limit.spec.ts`).
- **Setup still needed:** run `task_scheduler_migration.sql` in Supabase
  (adds `todos.rank`, `todos.auto_schedule`, `todo_sessions.done_at`,
  `todo_sessions.pinned`). Until then tasks load and save as before, but
  Schedule it, dragging, checking off one sitting and pinning say to run it.
- **Not done:** the priority guess doesn't yet use syllabus weights from
  Grades.

---

## 2026-11-12 (course-site import: "couldn't read that schedule")

- **Why:** right after the renamed-work change shipped, importing cs61a.org
  showed "Soma couldn't read that schedule" (`unreadable_response`). The
  parser accepted only bare JSON or one code fence. With existing tasks in the
  request, the reply most likely carried a sentence around the JSON (not seen
  directly; the logs weren't reachable from here).
- **What:** `replyJson` reads the object even when text surrounds it. The
  existing-tasks rules end with the full reply shape, including `same_as` and
  `gone`, and "nothing before or after it". The task list now comes before
  the page, so the reply follows the page. An unreadable reply now logs its
  first 300 characters and stop reason in the function logs.
- **Where:** `api/import-schedule.ts`.
- **Guard:** `import-schedule.spec.ts` › "a reply with a sentence or fence
  around its JSON is still read". Full suite: 761 passed, 8 skipped; build passes.

---

## 2026-11-12 (course-site import recognizes renamed and moved work)

- **Why:** the owner's CS 61A list showed "Project 4: Animator (TypeScript)
  checkpoint · Nov 13", "Project 4: Animator · Nov 23" and "Homework 9 ·
  Nov 25". cs61a.org now says checkpoint 1 Thu 11/19, checkpoint 2 Tue 11/24,
  final Wed 12/2, and Homework 9 Sun 11/29. The page has no hidden text:
  `htmlToText` of today's page is correct and contains no "TypeScript". These
  tasks came from the 2026-10-28 import (see that entry), and the course
  renamed and moved the work after it. Matching (exact title, or the same
  title words on the same day) can't link a task that was renamed and moved
  together. A re-import, and the new 2-hour re-check, added
  "checkpoint 1 · 11/19" beside the stale Nov 13 task.
- **What:** a read now sends the student's imported tasks (`existing`: the
  ones with a kind, so hand-written tasks are never sent; at most 150; the
  chosen course, or all courses before one is chosen). The model returns
  `same_as` for an item that is an existing task renamed or moved, and `gone`
  for tasks the page no longer lists. `matchExisting` keeps only titles that
  were actually sent, uses one existing task per item, and doesn't list a
  matched task as gone.
  - **Saving:** a same_as item updates that task. It takes the page's name
    only while untouched (not started and no `timer_sessions` under its
    title, because Focus time is filed by title). Otherwise only the date moves.
  - **Import screen:** shows "replaces “old title”" and a "No longer on the
    site" list. Not-started tasks are ticked for removal; started ones are
    unticked. The receipt shows Renamed / Removed.
  - **Re-check:** applies same_as matches; it never deletes.
- **Where:** `api/import-schedule.ts` (`readExisting`, `matchExisting`,
  `EXISTING_RULES`), `lib/courseSites.ts` (`saveSiteItems` rename rule,
  `removeGoneTasks`, `existingForRead`), `lib/courseSiteMatch.ts`,
  `Settings/CourseSiteImport.tsx`.
- **Guard:** `course-site-import.spec.ts` › "a renamed and moved assignment
  replaces its old task…" (the owner's Animator case);
  `import-schedule.spec.ts` › same_as/gone validation, and no change to the
  prompt without existing tasks; `course-site-recheck.spec.ts` › "a
  re-check sends the course's imported tasks…" (Focus time blocks a rename).
- **Verification:** build passes; full suite 759 passed, 8 skipped, 1 failed:
  `ai-plan-changes.spec.ts:254` (renaming one block of two). It is flaky
  without this change too (1 of 9 runs failed on the previous commit).
- **For the owner's stale tasks:** re-import cs61a.org once from Settings ›
  Courses. That fixes these tasks and turns on the 2-hour re-check.

---

## 2026-11-12 (course websites are reread every 2 hours)

- **Why:** the owner asked for imported course websites (cs61a.org) to be
  checked for updates the way Canvas is. An import was one-off and the
  address wasn't saved, so moved dates and new homework never arrived.
- **What:** importing from a web address saves `{url, courseId, pageHash,
  seen}` in `settings.courseSites`, so all devices share it. While Soma is open and visible,
  `checkCourseSites` (App.tsx: 60 s after sign-in, every 10 min, and when
  the tab is shown) rereads any site last checked 2+ hours ago. The server
  fingerprints the page text (sha256). An unchanged page returns
  `{unchanged:true}` before the budget check or model call, so the AI only
  runs when the page changed. On a change, Soma applies without asking:
  date moves for tasks already in the course, and upcoming items whose dates
  are quoted on the page and are new since the last read. Items left unticked
  at import or deleted since are in `seen`, so they're never re-added.
  Nothing is deleted. A site whose course is gone or archived stops being
  checked. Pasted text and documents aren't saved. Settings › Courses lists
  watched sites: last check, last change, and Stop.
- **Where:** `src/lib/courseSites.ts` (check, saved list, `saveSiteItems`,
  moved out of the import screen unchanged), `src/lib/courseSiteMatch.ts`
  (pure matching rules), `Settings/CourseSiteImport.tsx`, `App.tsx`,
  `lib/storage.ts` (`courseSites` setting), `api/import-schedule.ts`
  (`known` → `unchanged`, `pageHash` in every reply).
- **Guard:** `tests/course-site-recheck.spec.ts` (save on import, Stop, no
  save for pasted text, date move + new item + no re-adding of unticked,
  unchanged page writes nothing, gone course untracked, the apply rule) and
  `tests/import-schedule.spec.ts` › "an unchanged page is answered from its
  fingerprint…". Existing `course-site-import.spec.ts` passes unchanged.
- **Timer cost:** the timer reads the site list cached at sign-in
  (`storage.getCachedCourseSites`, filled by `loadTokens`) and makes no
  request when nothing is due. The first check waits 60 s; at 15 s it fired
  inside the 20 s plan-load window and broke `ai-load-limit.spec.ts` ›
  "documents that never load…" under the fake clock. Full suite: 756 passed,
  8 skipped; build passes.
- **Not a server cron:** checks run only while a student has Soma open. A cron
  would need a thirteenth function (the plan's limit is 12) and server-side
  writes without the student's session. No migration needed.

---

## 2026-11-11 (exam suggestions saved before exam ids still match their exam)

- **Why:** the six-bug pass matched pending exam suggestions only by
  `examPlanId`. Suggestions already waiting in a browser from before that
  change carry only the "Exam plan · <title>" note, so Rebuild/Add today would
  duplicate them and removing the exam would leave them behind.
- **What:** `fromExam` in `examPlansStore.ts`: a suggestion with an id matches
  by id only (same-title exams stay separate); one without an id falls back
  to the title note.
- **Guard:** `tests/branch-regressions.spec.ts` › "suggestions saved before
  exam ids still belong to their exam" (fails without the fallback). Full
  suite: 772 passed, 8 skipped; build passes.

---

## 2026-11-11 (fix six bugs found in the exam-prep branch review)

- **Request:** review the branch additions, then fix the six reproduced bugs.
  The owner also asked for a Markdown record of all edits, rationale, logic,
  and their request for continuing with other AIs. Full handoff:
  [BRANCH_FIX_HANDOFF.md](BRANCH_FIX_HANDOFF.md).
- **Calendar:** automatic moves stop on a fresh calendar error. Completion
  still saves during an outage, without shifting other blocks. Reclaim can
  recover after a successful calendar reload.
- **Requested dates:** Accept retains the exact date the student explicitly
  named, as app-derived proposal metadata. It cannot authorize a different day
  or bypass exam/prep deadlines.
- **Priorities:** saved exam blocks resolve the highest priority among linked
  open exam items. Reclaim uses that value instead of losing it with the
  temporary proposal note.
- **Pending plans:** regeneration excludes the suggestions being replaced
  before calculating free time; other pending suggestions count once. Unique
  exam IDs identify suggestions, so same-named exams cannot delete each other.
- **Focus:** task-matched seconds are separate from distributed subject credit.
  Progress still receives that credit; unrelated study no longer protects an
  untouched missed block from reclaim.
- **Where:** `DashboardV2/{PlanEditor,liveData,LiveDashboard}.tsx/.ts`,
  `lib/{assistant,reclaimToday,examPlan,examPlansStore}.ts`.
- **Guard:** `tests/branch-regressions.spec.ts`: six review reproductions plus
  requested-date/exam boundary checks and completion during a calendar outage.
  The original six failed on `8f800a4` before implementation. Existing Focus,
  deadline, exam checklist, and reclaim tests remain intact.
- **Test clock:** the run crossed midnight and exposed an existing assumption
  in `dashboard-ai-context.spec.ts` > “a block Soma cannot place keeps the rest
  of the answer.” Its 00:01 block was not yet safely in the past. The same
  failure reproduced on `8f800a4`; the test now fixes its clock to noon, with
  all assertions unchanged.
- **Verification:** build passed; 50 targeted checks passed, then all 8 new
  regression checks passed with deletion isolation. Full suite: 770 passed,
  8 skipped, and the existing midnight-dependent failure above. After fixing
  its clock, `npm test -- --last-failed` passed that check (771 verified total).
  No schema change or setup required.
- **Release:** fix commit `8d1f5a4` pushed to `exam-prep-v1`; Vercel preview
  `soma-kzez034w4-jacrwans-projects.vercel.app` reached READY. Handoff updated
  with the verified release and continuation instructions. No production merge.

---

## 2026-11-10 (exam planner form alignment and course recovery)

- **Exam details:** Name, Course, Date and Time use equal-height inputs and
  aligned captions; “Time (optional)” stays on one line. The form switches to
  two columns on smaller screens, with full-width name/course fields on phones.
  The modal scrolls within the viewport so its actions remain reachable.
- **Less clutter:** shortened the explanation, grouped Cancel and checklist
  actions in a footer, and removed inherited bold styling from the braindump.
- **Courses:** an empty auth-time cache now triggers a scoped account reload
  when the planner opens. Loading, a failed request (with Retry courses), and
  an account with no active courses are separate states. Retry preserves the
  exam details. A stalled request offers retry after ten seconds.
- **Where:** `Documents/ExamPlans.tsx` and `ExamPlans.module.css`.
- **Guard:** `tests/exam-plans.spec.ts`: field alignment/phone bounds,
  failed course load and retry, loading versus an empty account. The original
  alignment check failed with a 21.5px offset; the original cache-only picker
  could not recover from a failed initial load.
- **Visual check:** 1280×720 light/dark and 390px phone screenshots with
  synthetic account data. No schema changes or setup required.
- **Test stability:** `ai-proposal-reliability.spec.ts` now fixes its browser
  clock to noon for the seven-day free-slot assertion. After study hours,
  today correctly has no slots and only six dates appear. That existing failure
  was reproduced on an isolated copy of `fd29247`; assertions remain unchanged.
- **Verification:** production build passed. All 19 affected exam/checklist
  checks passed. The full suite passed 762 checks with 8 skipped and the
  clock-dependent failure above; `npm test -- --last-failed` passed that check
  after fixing its clock (763 checks verified in total).

---

## 2026-11-10 (finish the UI pass: priority dragging, phone alignment, and Rebuild sync)

- **Priority slider:** one green-to-red track with a knob and visible priority
  labels. Dragging previews the value, then saves once on release. Canceling
  leaves the saved priority alone. Previously each pointer move wrote to the
  database, and the first write could disable the slider mid-drag.
- **Phone rows:** fixed columns keep sliders aligned whether or not an item
  has a Planned tag; the desktop column headings stay aligned too.
- **Rebuild:** keeps the full brain dump (up to the generator's 8,000-character
  limit, previously saved as only 4,000), loads the account copy on a fresh
  device, and preserves edits made while that copy loads. A failed sync shows
  an announced error and keeps the editor open; retry uses the same exam id.
- **Compare:** explicit Now and Earlier labels on the split plan. Gaps under
  15 minutes no longer clutter the read view; editing still shows them.
- **Edit plan:** automatic moves wait while the student edits. Moving a Focus
  session to yesterday could otherwise turn today's block into missed work
  and move it while its editor was still open, making its session list vanish.
- **Where:** `Documents/{ExamPlans,PriorityBar}.*`,
  `DashboardV2/{DashboardV2,LiveDashboard}.tsx`, `DashboardV2.module.css`.
- **Guard:** `tests/exam-ui-continuation.spec.ts` (drag, cancel, account copy
  after clearing the device cache, save failure and retry). Drag, cancel and
  long-text checks reproduced the previous failures before the fixes.
  `tests/session-times-and-calendar.spec.ts` > "editing a session can move it
  to another date, keeping or changing its times" failed on the baseline and
  passes when automatic moves pause for editing; no test was weakened.
- **Visual check:** desktop light/dark and 390px phone screenshots; no
  horizontal overflow. No schema changes or setup required.
- **Verification:** production build passed; full Playwright suite passed
  (760 passed, 8 skipped). Temporary screenshot tests and server configs were
  removed before that run.

---

## 2026-11-10 (owner's UI pass: slider, rows, lengths from history, Rebuild, Compare)

- **Priority** is one slider (track fills to a knob; click, drag, arrows),
  not five pills. **Checklist rows**: detail under the name, a fixed right
  column so every slider and length lines up; Cursor's old `.body li` row
  styles removed (they broke the phone layout and cut details short).
- **Lengths from history** (`examPlan.ts` `historyEstimates`): past/practice
  exams use the student's median time per exam and split "Past finals 1–3"
  into one item per exam; weekly sets use their per-week pace; the rest stay
  guesses, and the checklist note says which is which.
- **Rebuild keeps the braindump**: saved per exam in the settings row
  (`examBraindumps`, no schema change) and filled back in.
- **Compare splits today's plan**: now on the left, the earlier version on
  the right, moved blocks marked "Now 1:00 PM"; no separate section.
- **Guard:** `tests/exam-plans.spec.ts` (slider, rows line up, Rebuild,
  lengths), `tests/reclaim-ui.spec.ts` (split Compare).
- **Not run:** the full suite (usage limit); the affected files pass (67).

---

## 2026-11-10 (routines: per-lecture guides and split habits)

- **Why:** testing on the preview with the owner's account, Physics reading
  said "always the previous week's set; that's 11.1, 11.3", where the same
  code had said "same week" earlier. The Physics guide has a row per lecture
  with ranges written "11.1 - 11.3": only the range ends were read, only a
  week's first lecture counted, and each week kept one vote, whichever
  sitting came last.
- **What:** guide ranges expand ("11.1 - 11.3" is 11.1, 11.2, 11.3); a week
  with several lecture rows merges them ("Nov 3 & Nov 5: 11.1–11.4"); each
  week votes once for every gap it shows, and a steady gap must win outright
  (3+ weeks, 60% of voting weeks, more than any other gap). A tie is no
  pattern. On the owner's history: Physics reading is now "same week as the
  lectures" (5 weeks against 3); Math 53 is unchanged (previous week's set,
  15.6–15.9).
- **Where:** `src/lib/{weekGuide,routines}.ts`.
- **Guard:** `tests/routines.spec.ts` › "a guide with a row per lecture…",
  › "a habit split evenly between two gaps is no week pattern" (both fail on
  the code before).
- **Preview check (owner's account):** "im gonna do the math homework after
  ruf large group today" → Soma suggested renaming the 9:30 PM block to
  15.6–15.9, "per your Math guide and your usual Tuesday-night routine";
  "do lab 9 coding agents on thursday afternoon" (due Wednesday) → a Thursday
  card flagged "After its due date (Wed 2026-11-11), still open".

## 2026-11-10 (a day you name passes the due date, with a warning)

- **Why:** exam prep v1's deadline anchors refused "do the lab tomorrow" for a
  lab due today ("can't schedule after its due date while it isn't late
  yet"); before, Soma placed it with "After its due date" on the card. The
  owner chose: what the student asks now wins, with a warning; a day Soma
  picks itself never lands past the due date.
- **What:** `checkScheduleDay` takes `asked`: when the student's message names
  that exact day (`namesDate`: "tomorrow", "the day after tomorrow", a weekday
  in the next 7 days, "11/12", "Nov 12", "the 12th"), an open assignment may
  land after its due date, flagged "After its due date (…), still open".
  "Some other day" names no day, so Soma's pick stays bound. Exam prep (never
  on or after the exam), exams and quizzes, and finished work stay hard.
- **Where:** `src/lib/{deadlineAnchor,statedTime,assistant}.ts`,
  `docs/exam-prep-build.md`, `docs/exam-prep-log.md`.
- **Guard:** `tests/ai-whole-day.spec.ts` › "work moved past its due date says
  so on the card" (passes again), › "a day Soma picks itself never lands past
  the due date", › "the day the student names is read exactly";
  `tests/deadline-anchor.spec.ts` › "a day the student asked for…".

## 2026-11-10 (exam prep v2 UI review fixes)

- **Why:** a design review of the new screens (23/40; snapshot in
  `.impeccable/critique/`) found five issues; the owner asked for all five.
- **What:**
  - **Only missed blocks move** (`dayReclaim.ts`). A missed block takes the
    next free time; later blocks stay where they were planned (an untouched
    8 PM block was pulled to 2:59 PM). Only when a missed block fits nowhere
    does later never-started study make room by priority; anything that then
    fits nowhere comes off the clock (it used to keep its old time and
    overlap).
  - **Starts on the next 5 minutes.** Moved blocks started the minute a class
    ended (12:59 PM) and left 1-minute gaps.
  - **The note is on today's plan** (`MoveNote.tsx`): each block by name,
    from and to, with Undo and Dismiss; it stays until dismissed. Undo puts
    the blocks back and keeps them there for the rest of the day, reloads
    included (`loadKept`/`saveKept` in `dayVersions.ts`). It was one line
    above the page, gone after 8 seconds, with no way back.
  - **Compare lists only what changed** ("Changes since Original · 12:28 PM":
    each block, Moved / Off the clock / Added / Removed, from → to), opens at
    the top of the plan, and starts from the original. It was two full lists
    with moved rows a shade darker, below the whole day.
  - **Priority bar** (`PriorityBar.*`): one calm color filled to the level
    (was green to red), 24px hit areas (were 14×10px), one Tab stop with
    arrows/Home/End (was six per row); "low to high" once in the column
    header instead of LOW/HIGH on every row.
- **Where:** `src/lib/{dayReclaim,dayVersions}.ts`,
  `DashboardV2/{MoveNote,DayCompare,DashboardV2,LiveDashboard}.tsx`,
  `DashboardV2.module.css`, `Documents/{PriorityBar,ExamPlans}.*`.
- **Guard:** `tests/reclaim-ui.spec.ts` (note, Undo that sticks, Compare),
  `tests/exam-plans.spec.ts` › priority bar, `tests/day-reclaim.spec.ts`
  (later blocks stay, make room only when needed, 5-minute starts). All fail
  on the code before this change.
- **Intended test changes:** `day-reclaim.spec.ts` "a missed block takes the
  next free time…" and `reclaim-today.spec.ts` now expect the missed block
  after the later one instead of bumping it.
- **Not done (minor review notes):** em dashes in exam copy, two primary
  buttons side by side, the bare "−" collapse control, "If the day runs
  long" wording, the Settings toggle saving instantly.

## 2026-11-10 (Soma learns routines, and reads guides by week)

- **Why:** asked for "the math homework" or "all of last week's math
  homework", Soma said it couldn't tell which sections, though the homework
  guide was uploaded, and once titled the block with a month-old task's
  sections ("14.3–14.6"). The owner has done Math 53's previous-week set on
  Tuesday nights and Wednesday mornings for weeks; Soma should learn that
  from what they did, for every course. Plan: `docs/MUSE_PLAN.md`.
- **What:**
  - `weekGuide.ts`: a dated guide (4+ rows of "Nov 3, 5 15.6 … 15.7 …")
    becomes week rows. Replies get `guideWeeks`: each course guide's rows for
    this week and last week. No search, so a typo can't drop the row.
  - `routines.ts`: the last 8 weeks of Focus (10+ min) and checked-off blocks
    by course and kind of work. A weekday held in 3+ weeks (and half the
    weeks with that work) is a routine, reported with its usual start time
    ("Tue around 20:00"); parts of the day split the owner's 11:30–12:40
    Wednesday habit in two. Section numbers in titles,
    matched to the guide, give which week's set and the set it points to now.
    Replies get one line per routine. No model.
  - ROUTINES rule: name the work from routines/guideWeeks instead of asking,
    prefer the routine's days when no time is given, say so briefly; what the
    student says now wins.
  - "Same work" matching: a task over a week old whose name pins sections the
    new title doesn't is no longer taken as the new block.
- **Where:** `src/lib/{weekGuide,routines,assistant}.ts`, `docs/MUSE_PLAN.md`.
- **Guard:** `tests/routines.spec.ts`, `tests/ai-routines.spec.ts` (the
  stale-title case fails without the matching change).
- **Checked on the owner's real history** (read-only, in the browser):
  MATH 53 homework "Tue around 20:00, Wed around 12:00 (5 of the last 6
  weeks); always the previous week's set; that's 15.6–15.9 now"; Physics
  reading Sunday evenings, same week; CS 61A lab Wednesday evenings.

## 2026-11-10 (within-day reclaim: review fixes)

- **Why:** a review of exam prep v2 against a real day found the reclaim
  reshuffling and over-firing, and the full suite went from 1 failure to 15
  (which ones changed with the time of day the tests ran).
- **What:**
  - **Order kept on ties.** Equal priorities were re-sorted by title, so one
    missed block reordered the rest of the day. Ties now keep the planned
    order, the missed block first (`dayReclaim.ts` `byPriority`).
  - **15-minute wait** (`GRACE_MIN`). A block counts as missed 15 minutes
    after it ends, then moves however long ago it ended (owner's choice: the
    student often studies without Focus and checks off a little later).
  - **Running long needs Focus.** A late checkmark with no Focus only marks
    the block done. Stretch-and-shift happens only when Focus ran past the
    end, and the block ends when Focus stopped (now if still running)
    (`reclaimToday.ts` `focusEndMinutes`; owner's choice).
  - **No reload every minute.** The check runs on the plan already on
    screen; the plan (five database reads and a calendar fetch) is read again
    only when something must move. It used to be read every minute per tab.
  - **No retry loop.** A move that didn't stick (the plan read back still had
    the old time) marked the block missed again on every reload, so the
    dashboard saved forever and every chat message was refused ("Please wait
    for your plan to finish saving"). Such blocks are now left alone for the
    day (`ReclaimOpts.stuck`), and a message sent during a background move
    waits for it (up to 10s) instead of being turned away.
  - **Tests on the real clock.** `live-dashboard.spec.ts` now runs at 8 AM
    (before its 9:00 and 16:00 blocks); the reading-progress "ended with no
    Focus" test runs at 00:10, inside the wait, where that state still
    exists; its title lookup takes the plan entry (`.first()`), since a moved
    block also shows in Up next. No assertion was dropped.
- **Where:** `src/lib/{dayReclaim,reclaimToday}.ts`, `LiveDashboard.tsx`.
- **Guard:** `tests/day-reclaim.spec.ts` (order, wait),
  `tests/reclaim-today.spec.ts` (late checkmark, Focus end),
  `tests/reclaim-quiet.spec.ts` (no reload), `tests/dashboard-ai-context.spec.ts`
  (the chat works while a move can't stick; it failed without the fix).
- **Intended change to a test:** the study-hours test in `day-reclaim.spec.ts`
  now checks at 21:15, not 21:00 (a block that just ended isn't missed yet).

## 2026-11-10 (exam prep v2: within-day reclaim on the dashboard)

- **Why:** a missed study block should move inside the same day by priority,
  without a model call, and the student should still see the earlier plan.
- **What:** the live dashboard applies `reclaimDay` about once a minute and
  on each plan reload. Never-started missed work and later never-started
  study are saved into today's gaps (not Accept cards). Pinned times, started
  blocks, and classes stay. Focus running past the end holds the day;
  checking the block off sets that end and shifts the overlap. Settings →
  Study hours: "Stop at study hours" (default) or "Use personal time".
  Today's plan has Compare: now on the left, an earlier version on the right.
  Versions stay in this browser. Story: `docs/exam-prep-log.md`.
- **Where:** `src/lib/{dayReclaim,reclaimToday,dayVersions}.ts`,
  `LiveDashboard.tsx`, `DayCompare.tsx`, `DashboardV2.tsx`, `SettingsTab.tsx`.
- **Guard:** `tests/day-reclaim.spec.ts`, `tests/reclaim-today.spec.ts`.

## 2026-11-10 (a stalled load before a reply now ends in a retry message)

- **Why:** on the exam-prep preview, "im gonna do the math homework after ruf
  large group today" got its first pass (logged) and then nothing: the full
  Soma request never reached the server (Vercel logs show no reply request at
  all, while the test runs afterwards on the same build were logged and
  streamed in ~2s). After the first pass the app loads the plan, study
  history, documents and exam lists; those loads have no time limit, so one
  that never finished left the message waiting forever with no error. The
  same loads exist on master, so live could hit it too. It was not the model
  and not `thinking`: the build that sent `between_tools` answered fine once
  it was reached.
- **What:** each load in `askSoma` has a 20s limit (`LOAD_LIMIT_MS`). The plan
  is required: past the limit the chat says "Soma couldn't load your plan …
  Nothing was sent; please retry." Study history, documents, settings and exam
  lists are extras: past the limit the reply goes without them and the console
  says which one stalled. Exam lists that time out leave the day check to
  Accept, which loads them again. The Muse-style memory (portrait, open
  threads) is unchanged.
- **Where:** `src/lib/assistant.ts`.
- **Guard:** `tests/ai-load-limit.spec.ts`.
- **Note:** previews have no Soma memory: `SOMA_MEMORY_ENABLED` is set for
  Production only in Vercel, so the portrait only shows on somastudy.app.
- **Was failing on this branch (not from this change):**
  `tests/ai-whole-day.spec.ts` › "work moved past its due date says so on the
  card". Resolved the same day: see "a day you name passes the due date".

## 2026-11-10 (never send Sonnet 5.5 `thinking`)

- **Why:** `thinking: { type: 'between_tools' }` was added to make replies
  start sooner, but the wait was never the model (see the entry above). With
  thinking off, plans got worse (a reply said "until 11:30" and proposed
  9:30–11:00). Production, which never sent it, was fine.
- **What:** `/api/chat` omits `thinking` again (same as production). Dashboard
  still sends `effort: 'low'`. Do not re-add `between_tools`.
- **Where:** `api/chat.ts`.
- **Guard:** `tests/ai-backend.spec.ts` (body has no `thinking` key).

## 2026-11-10 (Soma plan replies: low effort, not medium)

- **Why:** scheduling felt stuck for a minute+ and burned thinking tokens.
  Plan turns used Sonnet medium effort; the API even allowed ~150s. Exam-prep
  context made that worse; the real cost was the thinking budget.
- **What:** dashboard `ask` and `plan` both send `effort: 'low'`. `/api/chat`
  defaults to low unless the client asks for medium. Exam coverage lists still
  load only when the message is about an exam.
- **Where:** `src/lib/assistant.ts`, `api/chat.ts`.
- **Guard:** `tests/ai-triage.spec.ts`, `tests/ai-backend.spec.ts`.

## 2026-11-10 (exam prep v1: coverage list + priority bar)

- **Why:** the Nov 6 exam study plans felt like random blocks on random days
  with vague titles, and got reverted the same day. The owner wants long-term
  exam prep that starts from a braindump and/or uploaded materials, names work
  concretely, uses a 1–5 priority the AI defaults and they can change, and only
  places ~today / ~this week onto the real plan (within-day reclaim + compare
  view come later).
- **What:**
  - **Documents → Exam study plans** again: pick an exam, braindump and/or tick
    files, Soma drafts a concrete list (braindump is source of truth; files
    confirm) with a Low––––High priority bar per item; approve saves the **full**
    outline (not trimmed to time left). **Add today** / **Add this week** only
    schedules the horizon asked for, by priority, with detailed titles
    (`Calc midterm: Worksheet 3 — do problems 1–12`). "Use braindump as-is"
    skips the model.
  - **Hard deadline anchors** (`deadlineAnchor.ts`, no AI): exam prep never on
    or after the exam (code in `placeBlocks`, Soma propose, and Accept);
    exam/quiz tasks may land on their due day; assignments may not land after
    due unless already late and still open (unsubmitted). Bumps that make room
    also stop at the same last day.
  - **Soma context:** `exams` + EXAM STUDY PLANS — place by priority; the app
    enforces the anchors. Prefer lighter loads on quiz-heavy days; cite
    portrait rhythms; ask about odd calendar days. EXAM PREP defers when a list
    exists. Exam-task vs study-block matching still stands.
  - **Storage:** reuses `exam_plans` and `course_items.exam_id` / `study_day` /
    `minutes`. New optional `priority` (1–5) via `exam_priority_migration.sql`
    (anchors need no new columns). Reading lists ignore exam rows (`isReading`).
- **Where:** `src/lib/{examPlan,examPlansStore,deadlineAnchor,courseItems}.ts`,
  `components/Documents/{ExamPlans,PriorityBar,DocumentsTab}.*`, `assistant.ts`,
  `exam_priority_migration.sql`.
- **Guard:** `tests/exam-plans.spec.ts`, `tests/deadline-anchor.spec.ts`.
  `tests/exam-task-blocks.spec.ts` still covers the exam-task and reading-list
  leave-alone cases.
- **Setup:** run `exam_priority_migration.sql` in Supabase once so priorities
  persist (lists still save without it; priority stays at the app default).
  `exam_study_migration.sql` must already have been run (it was, 2026-11-06).
  Deadline anchors work without that SQL.

---

## 2026-11-10 (Soma remembers like a person)

- **Why:** the owner wants Soma's AI to feel more like Meta's Muse: not more
  things it can do, but memory and context that make every reply sound like it
  already knows the student. Outbound messaging (Soma texting first) comes
  later on the same brain.
- **What:**
  - **Student portrait** (`api/_memory.ts`, `api/_notes.ts`): every full reply
    now gets a standing picture — up to 8 preferences/goals/recent facts, and
    up to 3 newest conversation notes — whether or not the latest message
    shares their words. Keyword search still adds matching memories and notes
    beside it for "what did we decide about the midterm".
  - **Permission to use one fact** (`src/lib/assistant.ts`): the writing rules
    allow one short sentence from the portrait when it changes the answer or
    plan; still no recap, no markdown essay.
  - **Voice and personal ask** (`assistant.ts` triage): spoken messages skip
    the empty first pass and go to the full assistant (which has the portrait).
    Bare "hi"/"thanks" stay cheap; questions about how they're doing or what
    Soma remembers route to the full pass. Voice replies may be a few natural
    spoken sentences, not two clipped ones.
- **Where:** `api/_memory.ts`, `api/_notes.ts`, `src/lib/assistant.ts`,
  `tests/ai-memory.spec.ts`, `tests/conversation-notes.spec.ts`.
- **Guard:** `tests/ai-memory.spec.ts` › standing portrait beside matching
  facts; `tests/conversation-notes.spec.ts` › open threads always included,
  search failure keeps the portrait, list+search failure costs only the notes.
- **Not done (on purpose):** outbound messaging, sending email, writing the
  calendar, background goal loops.
- **Setup:** none (`SOMA_MEMORY_ENABLED=true` already required for memory).

---

## 2026-11-09 (tests that failed before a block's start time)

- **Why:** the owner asked to fix the 23 tests that were failing on master.
  None was an app bug. Since the Up next widget arrived (2026-10-30), the next
  block today shows twice: in the plan and in Up next. These tests' blocks
  start at 9:00 AM or 1:00 PM, so before that time of day each lookup found
  two matches and Playwright refused to pick one. Run later in the day, they
  passed, which is why the widget's own full-suite run was green.
- **What:** those lookups take the first match, which is always the plan
  (`.first()`, the same fix `ai-past-work.spec.ts` already used). Each one
  has a comment saying why. No assertion was dropped or loosened: "not
  shown" checks (`toHaveCount(0)`) are unchanged.
- **Where:** `tests/block-editing.spec.ts`, `courses.spec.ts`,
  `dashboard-ai-context.spec.ts`, `live-dashboard.spec.ts`,
  `study-features.spec.ts`, `time-format.spec.ts`,
  `timer-multi-window.spec.ts`. No app code changed.
- **Setup:** none.

---

## 2026-11-09 (a pause over 30 minutes stops and saves the focus timer)

- **Why:** the owner asked: "when pausing exceeds 30 minutes, then just stop
  and save the focus timer (do not count the paused minutes)". A forgotten
  pause left the timer open for hours, and the calendar block ran to whenever
  Stop was finally pressed.
- **What:** once the current pause reaches 30 minutes, the session is saved
  as if Stop had been pressed **when the pause began**. Focus time is what
  ran before the pause (paused time never counted). The saved session, its
  calendar block and the `soma_timer_stopped` stop time all end at the pause
  start, so that last pause isn't saved or drawn faint. Earlier pauses in
  the same session stay as before. It also works when coming back to the
  page after a long time away, or to a pause made on another device: the
  session is saved on load.
  - Only a visible window does it. A hidden tab does it when you come back,
    with the same result, and two windows don't both save.
  - It waits for the load-time `active_timer` read. Saving before that read
    came back let it restore the saved session as a fresh pause (found by
    the guard test below).
  - If the save fails (offline), it doesn't retry every few seconds. The
    existing "press Stop to retry" message shows, and Stop saves the same
    session, still ending at the pause start.
- **Where:** `src/contexts/TimerContext.tsx` (`AUTO_STOP_PAUSE_MS`,
  `finishSession(endAtMs)`, which `stopSession` now calls, `loadChecked`, and
  the auto-stop effect). No UI change: the Focus card just goes back to
  "Ready when you are".
- **Guard:** `tests/timer-recovery.spec.ts` › "a pause of 30 minutes stops
  and saves the session, without the paused time", "earlier pauses stay;
  only the abandoned one is cut off", "coming back to a pause left over 30
  minutes saves it on load" (all three fail without the change).
- **Tests changed:** "a pause shows how long it has lasted…" now checks
  "Paused 28:0x" instead of an hour-long pause, which can't happen any more.
  `startFocus` clicks the first "Start focus" button, because the Up next
  widget repeats it. All 25 tests in this file failed on that click before
  this change. "a resume made elsewhere after the unsent pause still wins"
  now waits for the re-sent pause to fail before faking the other device's
  resume. It had been passing on timing luck.
- **Setup:** none.

---

## 2026-11-06 (exam study plans taken out)

- **Why:** the owner tried exam study plans the day they shipped and asked for
  them to be reverted ("i dont like this.. can we revert ?").
- **What:** the Documents panel, its list builder, the day planner, Soma's
  `exams` context and its EXAM STUDY PLANS rules are gone; reading lists,
  Soma's prompt and `courseItems.ts` are back to how they were before
  (`src/lib/examPlan.ts`, `examPlansStore.ts`, `components/Documents/ExamPlans.*`
  deleted). Two things stay:
  - **The exam-task fix** (`assistant.ts`, `sameWork`): a Soma block named after
    an unscheduled exam or quiz task ("Calc midterm: Worksheet 3") is new work,
    never that task moved into the study slot. That bug came before exam plans.
  - **Leftover rows are skipped:** `loadCourseItems` ignores `course_items` rows
    with an `exam_id`, so anything saved with an exam plan doesn't show up as
    reading, and rebuilding a reading list doesn't delete it.
- **Guard:** `tests/exam-task-blocks.spec.ts` (both tests fail without their
  fix). `tests/exam-plans.spec.ts` is deleted with the feature.
- **Setup:** none. `exam_study_migration.sql` was run on production the same
  day; its `exam_plans` table and the `exam_id` / `study_day` / `minutes`
  columns on `course_items` stay, unused. The file now says not to run it again.
  Dropping them is a separate schema change and needs the owner's yes.

---

## 2026-11-06 (exam study plans)

> Taken out the same day: see "exam study plans taken out" above.

- **Why:** the owner's design (2026-11-05). Quizzes Monday to Wednesday make
  Sunday to Tuesday busy, and Wednesday to Saturday get wasted for lack of a
  plan. They want Soma to know exactly what to study for a midterm or final
  ("concrete, not abstract … what study materials to use exactly"), list
  first, then a day-by-day plan to the exam, scheduled a week at a time.
- **What:**
  - **Documents → Exam study plans → Plan an exam:** pick an exam or quiz from
    your tasks (next 60 days), or type one, and tick the course's uploads to
    use (the syllabus is unticked by default). Soma (Sonnet, low effort) makes
    a concrete list from those files, the course's lowest scores and its
    reading list: worksheets, textbook problems with numbers, practice exams,
    each with what to do and minutes. Vague items are against its rules. You
    edit, remove or add items, then **Approve list**.
  - **Days, decided in code (no AI):** the list is spread over the days from
    today to the day before the exam, in order, by each day's open study time
    (half of it, at most 3 hours). A day with another exam or quiz due on it
    or the next day keeps about a third of that. The plan says why in one line
    ("Light on Sun, Mon and Tue, with Physics quiz Mon, Chem quiz Tue and Bio
    quiz Wed. Most on Wed and Thu, your most open days."), and says when the
    list is longer than the open time.
  - **Add this week to my plan:** this week's items become suggestions on the
    dashboard, one block per sitting of up to two hours on its day, titled
    "Calc midterm: Worksheet 3, Textbook 3.4", in the first open slot. Accept
    links the items to the block, and checking the block off marks them done,
    the same way reading-list sections work. Items whose day passed undone
    show as missed; **Re-plan from today** spreads what's left again. Items can
    also be checked off in the panel. Rebuild list keeps what's done by name.
  - **Soma knows the plan:** an `exams` context key (progress, missed, this
    week's items by day, with short ids) and an EXAM STUDY PLANS rule: put a
    day's items on that day with covers, missed ones first, nothing extra for
    that exam unless asked. EXAM PREP defers to it.
  - **Fix found on the way:** a new block named after an unscheduled exam task
    ("Calc midterm: Worksheet 3" vs the task "Calc midterm") was read as that
    task and moved it to the study slot. An exam or quiz task is no longer
    matched by a longer-named block.
- **Storage:** exam study items are rows in `course_items` with `exam_id`,
  `study_day` and `minutes`; each exam is a row in the new `exam_plans` table.
  Reading lists ignore exam items (`isReading`), and rebuilding a reading list
  no longer touches them: `saveCourseList` used to delete every other row for
  the course. Progress changes and covers stay inside one list (`sameList`).
- **Where:** `src/lib/examPlan.ts` (new, pure: prompt, list check, days,
  weekly blocks, Soma's lines), `src/lib/examPlansStore.ts` (new),
  `src/components/Documents/ExamPlans.tsx` + `.module.css` (new),
  `src/components/Documents/{DocumentsTab,ReadingLists}.tsx`,
  `src/lib/courseItems.ts`, `src/lib/assistant.ts`, `exam_study_migration.sql`
  (new).
- **Guard:** `tests/exam-plans.spec.ts`. "rebuilding a course's reading list
  leaves its exam study items alone" fails without the `isReading` filter;
  "Soma sees the exam plan…" fails without the exam-task fix.
- **Limits:** the list's quality depends on the uploads having readable text
  and was checked with a mocked reply only; try it on the live site. Days
  more than 60 out can't be planned. Suggestions live for the session, like
  Soma's. The panel is on Documents only, not the dashboard.
- **Setup:** run `exam_study_migration.sql` in the Supabase SQL editor (new
  `exam_plans` table, three nullable columns on `course_items`; no existing row
  changes). Until then, Approve says it needs the update and nothing else
  changes.

---

## 2026-11-05 (habits replace the weekly routine)

- **Why:** the owner's call, the same day: "a habit thing ... as like a widget
  thing for the gym and eat healthy type of stuff", and "Habits replace it" for
  the routine. Their gym is on their Google Calendar already, so routine blocks
  only repeated it.
- **What:**
  - **The weekly routine is removed:** its blocks, the routine card, the
    Settings editor and Soma's ROUTINE prompt. `routine` is a retired setting
    now, dropped when settings are read.
  - **A Habits widget** (Customize → Add widgets): each habit has a weekly target
    ("Gym, 6× a week"), today's checkbox, this week's days as dots (tap a past
    day to fix it; future days can't be checked) and a count, highlighted when
    the target is met. Edit adds (name, times a week) and removes, up to 8
    habits. Weeks run Monday to Sunday.
  - **Kept in settings** (`settings.habits`), no migration: the habits plus ten
    weeks of check-off dates. Saved server-first with the merging save, then
    this browser; a failed save puts the check back and says so. Saves run one
    at a time. A check tapped while a habit was still saving otherwise raced it,
    and the older save could land last and undo the check; the widget test
    caught this. The widget reads the server copy on load, so another device's
    checks show.
  - **Soma knows habits:** `habits` in its context ("Gym · 6 a week · 3 so far
    this week · not yet today") and a short HABITS rule: never blocks or tasks
    for them, mention one only when it helps.
- **Where:** `src/lib/habits.ts` (new), `src/lib/habitsStore.ts` (new),
  `src/components/DashboardV2/Habits.tsx` + `.module.css` (new),
  `src/lib/dashboardLayout.ts`, `src/components/DashboardV2/{DashboardV2,LiveDashboard}.tsx`,
  `src/lib/assistant.ts`, `src/lib/storage.ts`. Removed: `src/lib/routine.ts`,
  `src/lib/routineStore.ts`, `src/components/Settings/RoutineSettings.*`, and
  the routine parts of `liveData.ts`, `agentActions.ts`, `ActionCards.tsx`,
  `SettingsTab.tsx`, `PlanEditor.tsx` (those five match before 2026-11-05 again).
- **Guard:** `tests/habits.spec.ts`. `tests/routine.spec.ts` is now
  `tests/soma-context.spec.ts`, keeping the grade, first-pass and seven-day tests;
  the routine tests went with the routine.
- **Limits:** two devices checking at the same moment can still overwrite each
  other (last save wins); the widget lives on the dashboard only.
- **Setup:** none.

---

## 2026-11-05 (the 30-day view is taken out)

- **Why:** the owner's call, the same day it shipped: "this way of making so so
  many vague blocks at once is bad". What they want instead is concrete study
  lists per exam, scheduled week by week (still being designed).
- **What:** Soma plans the next seven days again, always. The first pass no
  longer marks messages `month`, and one that does is ignored. A long message
  it tries to answer goes to the full Soma at seven days. The LONGER PLANS prompt
  section, the 80-block cap and the far-ahead reads on Accept and on the
  dashboard are gone. The routine, the use-what-you-know rule, the 160-character
  first-pass limit and the "what a course still needs" grade lines stay.
- **Where:** `src/lib/assistant.ts`, `src/components/DashboardV2/LiveDashboard.tsx`.
- **Guard:** `tests/routine.spec.ts` › "even \"plan my month\" sees seven days…"
  (replaces the test that checked thirty days; the long-message test now
  expects seven). `tests/ai-proposal-dates.spec.ts` still guards the refusal.
- **Setup:** none.

---

## 2026-11-05 (a vent reaches the full Soma, which uses what it knows before asking)

- **Why:** a bug, found on the first try of the routine feature. The owner
  pasted their whole vent (classes, gym, food, grades, a retake next Tuesday,
  finals) and got "That's a great plan! … What are your exact class times and
  locations?" The cheap first pass (`triage`) took it for small talk and
  answered it alone. It never sees the calendar, grades or plan, so it asked
  for class times and gym times that were on the student's Google Calendar.
- **What:**
  - The first pass may answer only short messages (160 characters or fewer).
    A longer one it tries to answer goes to the full Soma, with the 30-day view
    so a plan over weeks is possible. Its prompt also says never to answer
    messages about classes, the week, routine, grades or goals, and never to ask
    the student a question.
  - New prompt rule USE WHAT YOU KNOW: class times are the calendar events,
    activities already on the calendar or in the routine are known, grades are
    in CURRENT COURSE GRADES, goals are in the message. Never ask for those or
    for locations. Plan everything possible first, then ask in one line only
    for what's missing; never answer a plan request with only questions.
  - The routine leaves out anything already on the calendar (a gym session
    there isn't added twice). LONGER PLANS now plans past this week only when
    asked, since the 30-day view can come from a long message alone.
- **Where:** `src/lib/assistant.ts` (`triage`, `SMALL_TALK_MAX`, prompt).
- **Guard:** `tests/routine.spec.ts` › "a long message about classes, gym and
  grades reaches the full Soma…" (fails without the fix), "a short hello is
  still answered by the first pass alone", "Soma is told to use what it already
  knows…". `tests/ai-triage.spec.ts` unchanged and passing.
- **Limits:** the prompt rule is checked only for being sent; how well Sonnet
  follows it needs a try on the live site. A long message that's only chat
  ("thanks so much, …" over 160 characters) now costs a full Soma reply.
- **Setup:** none.

---

## 2026-11-05 (a weekly routine, and plans that reach a month ahead)

- **Why:** a new feature. The owner vented a month to another AI ("classes +
  gym + food + study all done by 9pm. then 9-11 ill do work on ... soma and
  studymate") and it "pretty much just built my life", from nothing but the
  vent. Soma couldn't: it only knew study blocks, planned seven days at most,
  and its chat box cut messages at 1,000 characters. The owner chose week by
  week, but able to "combine month ahead max".
- **What:**
  - **Weekly routine** (`settings.routine`): gym, cardio, meals with the walk,
    evening projects. An item has a fixed start or a window, and it is placed
    each day around that day's calendar events (never around study blocks, so
    it doesn't move when study is added; all-day events don't count). Its
    blocks come from `readPlan`, so the dashboard, Soma and placement all see
    the same ones. They act like calendar events: neutral, labelled
    "Routine", study goes around them, and Soma can skip one for a day. An item
    with no room that day still shows, with no time. No migration: it's part of
    the settings JSON.
  - **Soma proposes a routine** as a card ("Weekly routine · saved in Soma")
    on the AI page and in the dashboard chat. Save writes it (and new study
    hours, if the student said "done by 9pm"). Study in the same reply is
    already placed around the proposed routine and hours. Checked like any AI
    output (`parseActions`): known days, 5 min–12 h, a window that can hold it,
    12 items at most.
  - **Settings → Study hours → Weekly routine**: list, add, remove, clear, each
    saved at once. Saving study hours afterwards no longer drops the routine
    from this browser. The dashboard copies a routine saved on another device.
  - **Plans over weeks**: when the first pass marks a message `month` ("until
    finals", "the next few weeks"), Soma sees 30 days (dates, free time, plan)
    and may send up to 80 blocks. Otherwise it's seven days, as before. New
    prompt sections ROUTINE and LONGER PLANS. Accepting a block far out reads
    far enough ahead to check it. The dashboard jumps to the day far-out
    proposals landed on.
  - **What a course still needs**: a weighted grade line now says what's not
    graded yet and the score needed on it for each letter from the current one
    up ("Final 30% not graded yet: needs 90% on it for B"), worked out in code
    (`gradeMath.ts`), not by the model.
  - The dashboard's Ask Soma box takes 4,000 characters (was 1,000; the server
    allows 10,000).
- **Where:** `src/lib/routine.ts` (new), `src/lib/routineStore.ts` (new),
  `src/lib/gradeMath.ts` (new), `src/components/Settings/RoutineSettings.tsx`
  (new), `src/lib/assistant.ts`, `src/lib/agentActions.ts`,
  `src/lib/aiContext.ts`, `src/components/AI/ActionCards.tsx`,
  `src/components/DashboardV2/{liveData.ts,LiveDashboard.tsx,DashboardV2.tsx,PlanEditor.tsx}`,
  `src/components/Settings/SettingsTab.tsx`, `src/lib/storage.ts`.
- **Guard:** `tests/routine.spec.ts` (all of it): routine checks and
  placement, the card and Save, study placed around a saved and a proposed
  routine, 30 days only when asked, the grade sums, the Settings editor.
  `tests/ai-proposal-dates.spec.ts` still guards the seven-day refusal.
- **Limits:** the Claude connector (`api/_connector.ts`) doesn't know the
  routine yet, so tasks Claude adds can land on gym or meal times. A routine
  edit changes past days' routine blocks too (display only). Not checked
  against the real model yet: the mocked tests check the wiring, not how well
  Sonnet builds a month.
- **Setup:** none.

---

## 2026-11-03 (last week's homework comes from what has dates, not an old open task)

- **Why:** an old gap, not a regression. Asked to "schedule me to do the math
  homework from last week", Soma proposed "Math 53 homework: 14.3-14.6" when last
  week's was 15.1-15.4. A task whose block is more than seven days old drops out
  of `plan` and `lastWeek` and lands in `tasks` as if it were new, with nothing
  saying how old it is, and the prompt says never to make a new block for work
  already in `tasks`. The guide couldn't correct it: the search looks for the
  words "last week", which a guide listing work by lecture date doesn't contain,
  and "math" didn't count as naming the course "Math 53".
- **What:**
  - An open task's line says the day it was added or last planned for ("from Wed
    10-21") when that's before today.
  - A new prompt rule: work picked by its week or date is identified from what
    carries dates (documents, Canvas, courses), not from a task's title, a note
    or the chat. If those name different work it's a new block under its own
    name, and the reply says the older task is still open. If nothing dated says,
    Soma plans the likeliest and says which one, how old, and that it couldn't check.
  - The first pass is told such a message needs the documents.
  - Document search reads dates ("Oct 27 & 29", "27 October", "10/27",
    "2026-10-27"). The best word matches keep the first half of the 9,000
    characters, then passages dated last week or this week come next. From a
    course the message names they count whatever their words; otherwise they
    must match something. The first word of a course name now names it.
- **Where:** `src/lib/assistant.ts` (prompt, first pass, `tasks`, `named`),
  `src/lib/docSearch.ts` (`datesIn`, `daysAround`, `search`), `src/lib/aiContext.ts`.
- **Guard:** `tests/ai-work-by-week.spec.ts` › "\"the math homework from last
  week\" sends the part of the guide dated last week", "an open task says how old
  it is, so an old one can't pass for last week's" (both fail without the fix),
  "dates are read the ways a guide writes them", "work dated around now doesn't
  push out the passages that best answer the question".
  `tests/ai-real-model.spec.ts` › "last week's homework comes from the guide, not
  an old open task" needs `ANTHROPIC_API_KEY`, and calls the real model.
- **Limits:** the date preference covers last week and this week only; "two weeks
  ago" or "next week" still rely on word matches. A guide with no dates in it
  gets no help. The owner's stale "14.3-14.6" task and the wrong block stay until
  they're changed or removed.
- **Setup:** none.

---

## 2026-11-02 (a pause that doesn't reach the account is no longer undone)

- **Why:** an old bug, not a regression, found while testing the paused count
  and fixed at the owner's request. If a Pause never reached `active_timer` (no
  connection, or leaving the page right away), the 5-second sync saw the row
  still saying "running", took that as a resume from another window, and counted
  the break as studied. A lost Resume paused the timer again the same way.
- **What:** a pause, resume or stop is marked unconfirmed in the local mirror
  until its write succeeds, so the mark survives a reload. When the row is older
  than that change, the sync sends the change again, with its original time and
  clock value, and clears the "could not sync" warning once it lands. A row newer
  than the change is a later change elsewhere, and is still followed.
- **Where:** `src/contexts/TimerContext.tsx` (`unsyncedRef`, `sendChange`,
  `settled`, the sync), `src/lib/activeTimerMirror.ts` (`unsynced`).
- **Guard:** `tests/timer-recovery.spec.ts` › "a pause that never reached the
  account stays a pause, and is sent again", "a pause that failed while the page
  stayed open is sent again and clears its warning", "a resume that never reached
  the account keeps running, and is sent again" (all three fail without the fix),
  "a resume made elsewhere after the unsent pause still wins".
- **Limits:** this compares device clocks, so with an unconfirmed change on a
  device whose clock is well off, the wrong side can win. Sessions already saved
  with a break counted as study are not corrected.
- **Setup:** none.

---

## 2026-11-02 (the focus timer shows how long it's been paused)

- **Why:** the owner asked for a timer of how long the focus timer has been
  paused. The clock freezes on pause, with nothing showing how long the break
  has run.
- **What:** while paused, "Paused 2:13" counts up beside the frozen clock, on
  the dashboard's Focus card and the floating timer. It counts the current
  pause only: Resume clears it and the next pause starts at 0:00. It carries
  through a reload and to another window or device, using the pause start the
  calendar's faint stretches already record. Nothing new is saved.
- **Where:** `src/components/Timer/PausedFor.tsx` (new), `TimerContext.tsx`
  (`pausedSince`), `TimerOverlay.tsx` + `.module.css`, `LiveDashboard.tsx`,
  `DashboardV2.module.css`. On the Focus card it sits beside the digits, not
  under them, so the Resume button doesn't move under the cursor.
- **Guard:** `tests/timer-recovery.spec.ts` › "a pause shows how long it has
  lasted, through a reload, and starts over on the next pause", "the floating
  timer shows the pause count too".
- **Setup:** none.

---

## 2026-10-30 (a lighter demo for promo videos: npm run promo)

- **Why:** the owner is making a promo video, and the demo student
  (`npm run demo`) has so much on screen that it looks messy.
- **What:** `npm run promo` opens the same demo student at
  http://localhost:5175 with much less on screen. `npm run demo` is
  unchanged (store screenshots use it).
  - **4 courses** (Organic Chemistry, Calculus III, Physics II, Intro to
    Psychology), not 6.
  - **Calendar:** the four lectures and Friday dinner, not 17 weekly events;
    three one-offs (coffee, the orgo review, the midterm).
  - **Study:** about 2.5–3.5 hours a day in the past and 2–3 hours ahead, in
    60–100 minute blocks with open time between, so today's plan is about
    seven items.
  - **Deadlines:** a problem set, a WebAssign and a physics HW a week, a psych
    post every other week, and Midterm 1: about six upcoming. The next orgo
    problem set is in progress.
  - **Grades** have scores (the regular demo's show "No scores yet").
  - 5 documents, 2 saved AI chats (the week plan reworded to match about 3
    hours a day), one physics reading block instead of two, and two brain
    dump lines so that card isn't empty.
  - The demo AI's suggestions use Psych instead of Cell Bio.
- **Where:** `src/demo/seed.ts` (`PROMO` and the trimmed lists),
  `src/demo/api.ts`, `src/demo/client.ts` (scores in the Canvas snapshot),
  `src/lib/supabase.ts` (promo mode uses the demo client), `package.json`
  (`promo` script).
- **Test:** none new; demo data isn't under test. Checked every page in the
  promo build, and that the regular demo's dashboard still shows its full
  plan. Both `npm run build` and `vite build --mode promo` build.
- **Setup:** none. Run `npm run promo` and open http://localhost:5175/dashboard.

---

## 2026-10-30 (widget ideas: green to build, red to turn down)

- **Why:** the owner wanted the decisions told apart at a glance.
- **What:** in the owner's Widget ideas list, **Build it** and **Mark built**
  are filled with the app's green (`--success`) and **Not planned** with its
  red (`--danger`), white text. In the dark theme, where both colours are
  light, the text is dark. The student's form is unchanged.
- **Where:** `WidgetIdeas.tsx` (`.build`, `.reject`), `WidgetIdeas.module.css`
  (the two classes; the unused `.secondary` removed).
- **Test:** `tests/widget-ideas.spec.ts`, "the owner sees how many ideas are
  waiting and decides them, with a note", now checks Build it is
  `--success` and Not planned is `--danger`.
- **Setup:** none.

---

## 2026-10-30 (widget ideas: jacrwan@gmail.com is a developer account)

- **Why:** the owner asked for jacrwan@gmail.com to be the developer account
  that reviews widget ideas.
- **What:** `is_soma_owner()` is true for jacrwan@gmail.com as well as
  jacrwan1k@gmail.com (kept so the account already set up doesn't lose
  access); either needs a confirmed email. No app code changed: the Widget
  ideas button follows whatever the function says.
- **Where:** `widget_requests_migration.sql` (the function only).
- **Test:** none; the function lives in the database. Signed in as
  jacrwan@gmail.com, the dashboard shows Widget ideas beside Customize.
- **Setup:** run the function part of `widget_requests_migration.sql`
  (CREATE OR REPLACE FUNCTION through the GRANT line) in the Supabase SQL
  editor. The table is already there and isn't touched.

---

## 2026-10-30 (widget ideas: a card in Add widgets)

- **Why:** the owner wanted suggesting a widget to be obvious. The small text
  link after the Customize hint was easy to miss.
- **What:** Add widgets now ends with a **Missing a widget?** card ("Tell us
  what you'd want on your dashboard. You'll see whether it gets built.") and
  a **Suggest** button, laid out like the widget cards but with a dashed
  accent outline, a light accent tint and a filled button. It shows even when
  every widget is already on the dashboard, under "Every widget is on your
  dashboard." The text link is gone; the dialog is unchanged.
- **Where:** `WidgetGrid.tsx` (new `onSuggest` prop, the card),
  `DashboardV2.tsx` (passes it; link removed), `DashboardV2.module.css`
  (`.suggestCard`; `.suggestWidget` removed).
- **Test:** `tests/widget-ideas.spec.ts` now opens the dialog from the
  card's Suggest button.
- **Setup:** none.

---

## 2026-10-30 (widget ideas: students suggest, the owner decides)

- **Why:** the owner wants students to be able to suggest a dashboard widget,
  with each idea coming to them to decide whether to build it.
- **What:**
  - **Students:** Customize shows **Missing a widget? Suggest one**. It
    opens a dialog: "What should it show?" (up to 80 characters), "How would
    you use it?" (optional, up to 1000), **Send idea**. Below the form is
    **Your ideas**, each with what was decided (Waiting for review, Will be
    built, Built: add it in Customize, Not planned) and the owner's note, if
    any. A student can have ten ideas waiting at once.
  - **Owner:** a **Widget ideas** button beside Customize, shown only to the
    owner's account, with a count of ideas waiting. It lists every idea,
    waiting ones first: **Build it** or **Not planned**, then **Mark built**
    once it ships, each with an optional note the student sees. Decided
    ideas fold away; a declined one can be reconsidered.
  - **Who the owner is** is decided in the database: `is_soma_owner()` is
    true only for jacrwan1k@gmail.com with a confirmed email. The app asks
    it to decide whether to show the button; the table's policies enforce
    it (students insert and read only their own ideas, and only the owner
    updates).
  - The dialog is drawn on `document.body`, so the dashboard's button styles
    don't reach it. `widgetRequests.ts` loads the database client on first
    use, so the standalone dashboard preview still makes no backend request.
  - No email is sent: new ideas show as the count on the button. Email
    alerts would need a mail service; none is set up.
- **Where:** `widget_requests_migration.sql` (new), `src/lib/widgetRequests.ts`
  (new), `src/components/DashboardV2/WidgetIdeas.tsx` and `.module.css`
  (new), `DashboardV2.tsx` (the link, the button, the dialog state),
  `DashboardV2.module.css` (`.suggestWidget`).
- **Test:** `tests/widget-ideas.spec.ts`: "a student suggests a widget from
  Customize and sees it waiting, with past decisions and notes", "the owner
  sees how many ideas are waiting and decides them, with a note", "before
  the migration runs, the student is told widget ideas aren't set up yet".
- **Setup:** run `widget_requests_migration.sql` in the Supabase SQL editor.
  Until then the dialog says widget ideas aren't set up yet, and the owner
  button stays hidden.

---

## 2026-10-30 (the tour walks through every page)

- **Why:** the owner said the tour gave too little guidance. It had five
  stops, all on the dashboard, and said nothing about Grades, Documents,
  Calendar, the AI page, Settings, the brief, the brain dump or Customize.
- **What:** `Walkthrough.tsx` is now a tour of the whole app, 17 stops in
  sidebar order: a welcome; on the dashboard, Today's plan, Focus, the
  timer, Ask Soma, the brief, Brain dump, Due soon and Customize; then one
  stop each on Deadlines, Grades, Documents, Calendar, AI, Insights and
  Settings; and a closing stop back on the dashboard. Each says what the
  part is for and what to press. The tour moves to each page itself; the
  card shows the page name, "n of 17" and a thin progress line.
  - **Finding things:** each stop waits for its page to load. If its own
    part hasn't shown after 1.2s it lights the page's sidebar item and keeps
    looking for up to 4s, so a slow page still gets its own spotlight (the
    AI page behind the Premium screen keeps the sidebar item). The card
    stays hidden while a stop looks, so it doesn't flash in the centre.
  - **Parts a student can hide** (the timer, Ask Soma, brief, brain dump,
    Due soon and Customize stops) are passed over when they aren't on the
    dashboard, in whichever direction the student was going, so Back
    doesn't bounce forward again.
  - **Calendar:** its header and filter row share `data-tour="calendar"`
    and the spotlight covers both, so the card doesn't hide the Google
    Calendar / Courses / Soma buttons.
  - Skip tour, Escape and Start studying all end on the dashboard. The first
    button reads "Show me around". Settings → Appearance now says "Tour of
    Soma" (was "Dashboard tour"); same Replay tour button and `?walkthrough`.
- **Where:** `src/components/Onboarding/Walkthrough.tsx` and `.module.css`.
  `data-tour` attributes only, no behaviour change, on: the sidebar items
  in `src/App.tsx`, Customize in `DashboardV2.tsx`, the filter bar in
  `DeadlinesTab.tsx`, the course list and empty state in `GradesTab.tsx`,
  the header in `DocumentsTab.tsx`, the header and filter bar in
  `CalendarTab.tsx`, the composer in `AITab.tsx`, and the section list in
  `SettingsTab.tsx` (plus its label).
- **Test:** `tests/walkthrough.spec.ts`: "the tour walks through every page
  and spotlights each one", "the tour passes over a widget the student has
  hidden", "Back returns to the previous page, and Skip tour ends it on
  the dashboard".
- **Setup:** none.

---

## 2026-10-30 (This week widget redrawn as a real mini calendar)

- **Why:** the owner said the This week widget looked bad. It had grey bars
  with no labels, no hours, saturated blocks, and back-to-back blocks that ran
  together. Overlapping blocks were drawn on top of each other.
- **What:**
  - Hour labels down the side (every 2 or 3 hours) with faint gridlines.
  - Blocks are tinted in their course's color with a colored left edge, as
    in Today's plan, and titled on one line when there's room. Calendar events
    are quieter grey, and waiting suggestions are dashed.
  - A 1px gap separates back-to-back blocks.
  - Overlapping blocks sit side by side in lanes (`lanes`).
  - A block too thin to read shows color only (a container query on the
    block).
  - Today's date is in an accent circle. The picked day is shaded in its
    header and column, and clicking a column picks that day too. Due counts
    sit under the dates.
  - The current-time line has a dot at its start.
  - The day buttons keep their names ("Friday, Oct 30: 1 block").
- **Where:** `WeekGlance` and `lanes` in `src/components/DashboardV2/Widgets.tsx`,
  and the `.glance*` rules in `DashboardV2.module.css`.
- **Guarded by:** `tests/dashboard-widgets.spec.ts` ("This week opens a day in
  Today's plan"). Screenshots were checked at full width, in dark mode, and on
  a phone.
- **Setup:** none.

---

## 2026-10-30 (Brain dump: pick the time on a calendar)

- **Why:** the owner wanted to see the calendar rather than a list of times.
  They also asked whether the time suggestion uses AI. It doesn't, and it
  never did: `freeTime` works out the open time from the plan, the calendar
  and the student's study hours.
- **What:** "When" in "Add to your plan" is now the day's calendar.
  - **Choosing a day:** buttons for the next seven days; a day with no room
    for the length is disabled. "No set time" is a button too.
  - **The calendar:** a scrolling day view with hours down the side. What's
    already on the day is shown in grey: plan blocks, calendar events, and
    waiting suggestions (dashed). Open time is shaded.
  - **The marker:** a blue block for the line, labelled with its time.
    Tapping or dragging the calendar moves it to the nearest open start, in
    15-minute steps; its middle goes where you tap. Earlier and Later move it
    one step from the keyboard, and the time is read out above.
  - **Starting point:** the week's first open time, as before. A new length
    keeps the day and stays as near the same time as fits, unless "No set
    time" was chosen.
- **Where:** `BrainDump.tsx` (`DumpDay`, `startsOf`, `pick`, the calendar),
  `BrainDump.module.css` (`.calendar`, `.track`, `.open`, `.busy`, `.marker`),
  and `planDump` in `LiveDashboard.tsx`, which now returns `days(minutes)` and
  `clock` instead of a slot list.
- **Guarded by:** `tests/brain-dump.spec.ts`. One test checks that the day's
  calendar shows the block already on it, that Today is selected, and that
  the first time is read out. Another taps just under 10 AM, then uses Later
  and Earlier, and checks the saved time. A third covers No set time hiding the
  calendar. The first test now also waits for the three lines to be saved
  before reloading; under load, a reload could cut a save off.
- **Setup:** none.

---

## 2026-10-30 (sign-up: whole video, Canvas only with a yes, Google Calendar, trial)

- **Why:** the owner wants most setup finished during sign-up, so students
  arrive at a working app. Four things: (1) the Canvas walkthrough video was
  cut off at the top; (2) signing up for a new account in a browser that
  already had the extension showed "You're connected" with another
  account's Canvas, and undoing it meant the all-or-nothing "Remove synced
  data"; (3) sign-up should ask for Google Calendar; (4) the free trial
  should be offered once in sign-up, not as a popup on every visit.
- **Why (2) happened:** the extension belongs to the browser, not to a Soma
  account. Its bridge posts every snapshot it holds to any open Soma tab,
  and `startCanvasBridge` saved each one under whoever was signed in, with
  no check (the extension never knows the account; by design it holds no
  Soma session). On top of that, the browser's copy
  (`soma_canvas_deep_sync`) outlived sign-out, so a new account read the
  last account's Canvas the moment it opened. Not a regression: both were
  there since the extension shipped.
- **What:**
  - **Video:** the sign-up overlay centred its card with `align-items:
    center`, which pushes a card taller than the window past the top edge,
    out of scroll reach. The card now centres with `margin: auto 0`, so a
    tall card starts at the top and scrolls.
  - **Canvas needs a yes:** a site is saved to an account only when the
    account already has its row in `canvas_snapshots`, or after the student
    taps **Yes, use it** (sign-up) or **Connect** (Settings). Anything else
    the extension offers waits in memory as pending and is never saved.
    Existing students keep syncing untouched: their sites already have
    rows. If the table is missing, everything is saved as before; any other
    failed read holds everything as pending. Sign-up's Canvas step shows
    "Soma for Canvas already has Canvas from … Is it yours?", with how to
    sync their own Canvas instead.
  - **Local cache per account:** `storage.claimLocalCache` records which
    account the browser's Canvas and Google caches belong to; another
    account signing in starts without them (its own come back from the
    server). A browser with no owner recorded keeps its cache for the
    first account that signs in, so nobody loses anything on deploy.
  - **Settings → Integrations → Canvas extension:** each site is listed with
    its counts and its own **Disconnect** (removes that site's row and this
    browser's copy; the extension keeps it, since another account may use
    it, so it shows again under **Connect**). "Remove synced data" is gone
    from this row; Clear local data still removes everything everywhere.
  - **Google Calendar step** (step 4) after Canvas: **Connect Google
    Calendar**, or Skip. Google returns to Settings, where sign-up reopens
    on this step. A new connection shows no calendars until some are
    picked, so sign-up picks the account's primary calendar for them.
  - **Free trial step** (step 5), only for an account that has never had a
    trial (status free, no trial start): the same plan cards and Stripe
    checkout as the modal (`TrialPlanForm`, split out of
    `TrialSetupModal`), or **Not now**. Answers are saved before leaving
    for Stripe; Stripe comes back to `/dashboard?walkthrough` (new
    `from: 'onboarding'` on the checkout call; Pricing's return is
    unchanged).
  - **No trial popup on visits:** App no longer shows `TrialSetupModal` to
    free users. The trial stays on Pricing, Settings → Subscription and the
    AI tab.
  - **Sign-up survives leaving the page:** App only shows sign-up to
    accounts made in the last five minutes; a tab partway through sign-up
    (`soma_ob_progress`) now gets it back regardless, since installing the
    extension or connecting Google can take longer. Finishing sign-up from
    Settings goes to the dashboard for the tour.
- **Where:** `src/lib/canvasExtension.ts` (`receive`, `pendingCanvasSites`,
  `connectPendingSites`, `disconnectCanvasSite`), `src/lib/canvasDeepSync.ts`
  (`removeLocalSnapshot`), `src/lib/storage.ts` (`claimLocalCache`),
  `src/App.tsx`, `src/components/Onboarding/OnboardingFlow.tsx` and
  `.module.css`, `ExtensionSetup.tsx` and `.module.css`,
  `src/components/Settings/CanvasDeepSyncRow.tsx`, `SettingsTab.module.css`
  (`.siteRow`), `src/components/Trial/TrialSetupModal.tsx`,
  `src/lib/subscription.ts`, `api/stripe.ts`, `src/demo/client.ts` (marks
  the demo's caches as the demo account's).
- **Guard:** new `tests/onboarding.spec.ts`: "a new account does not take
  the Canvas the extension already has until the student says yes",
  "another account's Canvas left in this browser does not show for a new
  sign-in", "the walkthrough video is whole…", "Google Calendar and the
  free trial come after Canvas…", "a connected Google account shows, and
  its main calendar is picked…", "the trial step is skipped for an account
  that already had a trial", "sign-up picks up after leaving for Google…",
  "a free account is not asked to start a trial every time…", "Settings
  disconnects one Canvas site…". Changed: `canvas-extension.spec.ts`
  ("Settings shows the sync and removes it everywhere" becomes "…shows each
  synced site and disconnects one from this account"; its mock account has
  the test sites connected, as do `grades.spec.ts` and
  `canvas-course-mapping.spec.ts`), `regressions.spec.ts` (the two
  trial-popup tests now check there is no popup; the onboarding test walks
  the Calendar step).
- **Setup:** none. No schema change. Not checked on a phone or in dark mode
  in a real browser. Accounts that already received another account's
  Canvas keep it until the student taps Disconnect in Settings.

---

## 2026-10-30 (education level and university readable in Supabase)

- **Why:** the owner wants to look up, in the Supabase dashboard, who is in
  high school, college or grad school and which university, as a lookup for
  themselves rather than a feature. The answers sit inside the `settings`
  table's JSON `data` column (`educationLevel`, `university {name,
  country}`, since 2026-09-24), which the Table Editor can't filter.
- **What:** `user_education_view.sql` creates a read-only view,
  `admin.user_education`: user id, email, sign-up date, education level (as
  the app's label), university and its country (null unless the level is
  college or grad; students who never answered show null). It joins
  `auth.users`, so it lives in its own `admin` schema that the API doesn't
  expose, with no access for `anon` or `authenticated`; only the dashboard
  and the service role can read it. Nothing is copied or changed: the app
  keeps saving to `settings.data` and the view always shows the current
  answers. No app code changed.
- **Where:** `user_education_view.sql`.
- **Guard:** none; no app code changed.
- **Setup:** run `user_education_view.sql` in the SQL editor, then Table
  Editor → schema dropdown → `admin` → `user_education`. Never add `admin`
  to the API's exposed schemas. Remove with `DROP SCHEMA admin CASCADE;`.

---

## 2026-10-30 (Brain dump: + asks course, length and time)

- **Why:** the owner wanted + to show the open times rather than pick one
  silently. They also wanted it to suggest a length and to ask which course
  the item is for, instead of defaulting to Personal. This matters most for
  students without AI.
- **What:** + now opens "Add to your plan", which needs no AI. Soma's guesses
  are filled in, so Add is still one tap, and each guess can be changed:
  - **Course:** guessed from the words, as before. When the words don't name
    a course, the field is empty and Add stays disabled until one is picked.
    "Personal (not for a course)" is one of the choices.
  - **How long:** chips from 15 min to 2 hr. The suggestion uses Plan it's
    estimate for recognised kinds of work in a course (the student's past
    work of that kind, else their course average, else a guess). Anything else
    gets 30 min. The window says why ("Suggested: 45 min, your last 3 readings
    in … took about that"). Changing the course re-suggests the length, unless
    the student already picked one.
  - **When:** up to 8 open times this week that fit the length. Each open
    stretch offers its start time, then the next full hours inside it (up to
    3). Gaps come from `freeTime`, the same as Plan it: the plan, calendar
    events and waiting suggestions count as taken, inside the student's study
    hours. The first time is selected. "No set time: add it to today's list"
    is always offered.
- **Where:** `BrainDump.tsx` (the window, `DumpPlanner`), `BrainDump.module.css`,
  and `planDump` in `LiveDashboard.tsx`, which replaced `addFromDump`.
- **Guarded by:** `tests/brain-dump.spec.ts`. One test picks a course before
  Add and checks the 30 min suggestion and first time. Another checks the
  guessed course with a 1 hr suggestion, then a changed length and time saved
  as chosen. A third covers Cancel and no set time.
- **Setup:** none.

---

## 2026-10-30 (Widget heights set row by row)

- **Why:** the owner wanted the plan to reach down to the Focus card. The preset
  sizes only allowed a few fixed heights.
- **What:**
  - In Customize, each widget has a handle on its bottom edge. Dragging it
    makes the widget taller or shorter in whole rows (one small card's
    height), never part of one, at any point in the drag; with the handle
    focused, the up and down arrow keys do the same.
  - Each widget has its own height range: plan and Ask Soma 2–6 rows,
    Brain dump and Due soon 1–5, This week 1–4, Focus 1–3, Up next and
    Study this week 1–2.
  - Widgets below a widget that grows move down, and they rise again when it
    shrinks.
  - Choosing a new size from the menu starts at that size's height.
  - The height is saved as `rows` in `dashboardLayout`, only when it differs
    from the size's own height. A stored height outside the range is clamped,
    and one that isn't a number is dropped.
  - Phones stack widgets at their natural height, so the handle is hidden
    there.
- **Where:** `src/lib/dashboardLayout.ts` (`rows` in `WIDGETS`, `rowsFor`,
  `placeAt`'s change argument), `WidgetGrid.tsx` (the handle), and
  `DashboardV2.module.css` (`.widgetHeight`, plus `.r4`–`.r6`).
- **Guarded by:** `tests/dashboard-widgets.spec.ts`. One test drags the plan
  to 3 rows so it ends level with Focus, and uses the keyboard on Focus. A
  placement test covers the height range, a size change resetting the height,
  and bad stored heights.
- **Setup:** none.
---

## 2026-10-30 (Dashboard widgets go anywhere on the grid)

- **Why:** the owner wanted to put Focus right under Ask Soma, and couldn't.
  Widgets only had an order, and the grid filled spots in that order.
- **What:**
  - Each widget now has its own column and row (`x`, `y` in
    `dashboardLayout`). Customize lets a widget be dragged to any spot.
  - Each widget's bar has four arrows (left, up, down, right). An arrow is
    disabled when that move would change nothing.
  - Placing works like a phone home screen:
    - Dropping a widget on one of the same size swaps the two.
    - Moving down onto widgets below goes under them.
    - Anything else the widget lands on moves down.
    - Then every widget rises into the space above it, so there are no holes.
  - Hiding a widget lets the ones below rise. Adding one puts it in the first
    free spot.
  - The block editor opens beside the plan, and whatever it lands on moves
    down.
  - Narrower screens (1100px and under) have fewer columns, so widgets flow
    in reading order there.
  - Saved layouts with no positions take the spots the old grid gave them.
- **Where:** `src/lib/dashboardLayout.ts` (`placeAt`, `settle`, `addWidget`,
  `hideWidget`, `readLayout`), `WidgetGrid.tsx`, `DashboardV2.module.css`
  (`.placed`), and the Customize hint in `DashboardV2.tsx`.
- **Guarded by:** `tests/dashboard-widgets.spec.ts`. It covers dragging Focus
  under Ask Soma, plus Customize with hide, add, resize, the right arrow and a
  reload. Placement tests cover swaps, moving down and up, staying on the grid,
  and stored layouts with overlaps or bad spots.
- **Setup:** none; the layout still lives in settings.

---

## 2026-10-30 (Dashboard widgets and Customize; live)

- **Why:** the owner wants the dashboard turned into widgets the student
  chooses from, each in preset sizes, plus a few new useful widgets. Preview
  only first.
- **What:**
  - The live dashboard is a grid of widgets: 3 columns on desktop, 2 under
    1100px, 1 on phones, where widgets take their natural height. Sizes are
    columns × rows: Small 1×1, Wide 2×1, Tall 1×2, Large 2×2, Extra large 2×3,
    Full width 3×2. A widget never grows with its content; it scrolls inside.
  - Widgets: **Today's plan** (the old plan column: subject progress, week
    strip, agenda), **This week** (a small week calendar of the seven days on
    screen; picking a day opens it in Today's plan), **Focus timer**, **Ask
    Soma**, **Brain dump**, and three new ones: **Up next** (the block on now,
    or the next one today, with Focus), **Due soon** (Canvas work due in the
    days on screen, with Plan it), and **Study this week** (focus minutes for
    each of the last seven days).
  - Default layout (new students, or anyone without a saved one): Today's
    plan Extra large beside Ask Soma Tall and Focus Small, then Brain dump, Up
    next and Due soon. That's the old two-column dashboard, plus two widgets.
  - **Customize** (header): each widget gets a bar with its name, a size menu
    (only that widget's sizes), move earlier/later, and Hide. Widgets can also
    be dragged. "Add widgets" lists the hidden ones. Widgets can't be used
    while customizing (`inert`). Done saves, Cancel discards, Reset brings the
    default back. A failed save says so and stays open.
  - The block editor and Plan it open as a panel right after Today's plan,
    beside it on desktop, where they used to replace the right column.
  - The layout is saved in the student's settings (`dashboardLayout`, through
    the merging `saveSettings`) and read back through `readLayout`, which
    drops unknown widgets, sizes it doesn't offer, and repeats. No migration.
  - The standalone `/dashboard-v2` preview keeps its fixed two columns.
- **Where:** `src/lib/dashboardLayout.ts`, `src/components/DashboardV2/WidgetGrid.tsx`
  and `Widgets.tsx` (new); `DashboardV2.tsx` (the render split into parts,
  Customize state, `layout`/`onLayout` in the runtime); `DashboardV2.module.css`
  (widget styles); `LiveDashboard.tsx` (loads and saves the layout);
  `src/lib/storage.ts` (`dashboardLayout` on SomaSettings).
- **Guard:** `tests/dashboard-widgets.spec.ts`. Default widgets, with the
  plan beside Ask Soma. Hide, add, resize and move save nothing until Done,
  then save with every other setting kept and survive a reload. Cancel and
  Reset work. A failed save stays open. This week opens a day. Study this
  week totals. The editor opens beside the plan. `readLayout` drops bad
  entries. Changed on purpose: `tests/dashboard-ai-context.spec.ts` (the
  chat's panel is now its widget, not the old right column) and
  `tests/ai-past-work.spec.ts` (its load check takes the first match, since
  Up next names the block too). Full suite: 654 passed, 7 skipped.
- **Setup:** tried on the preview first, then merged to master on the
  owner's go-ahead. The layout lives in settings (`dashboardLayout`), so no
  migration. Layouts saved on the preview were written to real settings and
  now take effect live.

---

## 2026-10-30 (Brain dump syncs across devices)

- **Why:** the owner wants the brain dump list to be the same on every device.
  It was kept in each browser.
- **What:** the list is saved to the account in a new `brain_dump_items`
  table, one row per line. The dashboard reads it on load and again whenever
  the tab comes back into view. Adding, removing (×) and scheduling (+) save
  right away. A save that fails puts the list back and says so. Lines aren't
  left on one device that the account doesn't have. This browser keeps a copy
  to show at once. The first time a browser reaches the table, the lines it
  kept on its own (from before this change) are added to the account's list.
  Until the table exists, the brain dump keeps working in the browser as
  before, with no error. Deleting an account deletes its rows (cascade, and
  the table is in the account-deletion list).
- **Where:** `brain_dump_migration.sql` (new), `src/lib/brainDump.ts` (new),
  `src/components/DashboardV2/BrainDump.tsx`, `api/_deleteUserData.ts`
  (`USER_TABLES`).
- **Guard:** `tests/brain-dump.spec.ts`. Lines added in one browser show in
  another, and a removal there shows here after coming back to the tab. A
  browser's own lines are uploaded once. With no table, the list stays in the
  browser with no error. A failed save takes the line off and says so.
  `tests/delete-account.spec.ts` now checks `brain_dump_items` too.
- **Setup / not done:** **run `brain_dump_migration.sql` in the Supabase SQL
  editor.** It's a new table only, with RLS so each student reads and writes
  only their own rows, and lines are capped at 200 characters in the database.
  Until it runs, nothing syncs. There's no live push: an open tab picks up
  another device's change when it comes back into view. The 100-line cap is
  in the app, not the database.

---

## 2026-10-30 (Brain dump card; a hidden morning brief can come back)

- **Why:** the owner found no way to bring the morning brief back after
  pressing Hide. They also want a place to jot down everything they have to
  do and put each thing on the schedule with a +, especially for students
  without the AI.
- **What:**
  - **Hidden brief:** a hidden "Good morning" brief now leaves a slim line,
    "Today's brief is hidden. Show today's brief". If Catch-Up has something,
    the line keeps the Catch-Up text and button too. "Show" clears the hide for
    today. Before, it stayed hidden until the next day.
  - **Brain dump:** a card at the bottom of the dashboard's right column (under
    Focus). Type a thing and press Enter. Pasting a list adds each line and
    drops bullets and numbers. + puts that line on the plan with no AI: the
    first open time this week that fits (the same `freeTime` slot finder Plan
    it uses, with waiting suggestions counted as taken), saved as a block the
    student made, like "+ Add block". Course is guessed from the words: the
    course's name, or its first word such as "math" for MATH 221; otherwise
    Personal. Length is Plan it's estimate for work it can name (homework,
    reading, lab…) with a known course, capped at 2h; otherwise 30 min. With no
    open time this week, it goes on today's list with no time. The line leaves
    the dump once it's on the plan, and a status line says where it went. ×
    removes a line. Shown to everyone, AI or not.
- **Where:** `src/components/DashboardV2/BrainDump.tsx` and
  `BrainDump.module.css` (new); `LiveDashboard.tsx` (`addFromDump`, the `dump`
  slot); `DashboardV2.tsx` (`dump` in the runtime, after Focus);
  `AgentBrief.tsx` and `AgentBrief.module.css` (the hidden line);
  `src/lib/brief.ts` (`showBriefAgain`); `src/lib/planIt.ts` (`kindOf`
  exported).
- **Guard:** `tests/brain-dump.spec.ts`. Lines survive a reload. + saves one
  block today after the taken 9–10 slot, 30 min. × removes. A pasted list
  becomes separate lines, and "math pset 4" lands in MATH 221. A hidden brief
  comes back with "Show today's brief" and stays back after a reload.
- **Setup / not done:** the brain dump list is kept in this browser's
  localStorage (`soma_brain_dump:<user>`), not the database, so a phone and a
  laptop each have their own list. Syncing it would need a new table or
  column (a migration), so ask first.

---

## 2026-10-30 (Catch-Up's button moves into the morning brief)

- **Why:** the owner meant the "Good morning. Here's your day." card, not the
  yesterday card: Catch-Up should be a button inside that card, not something
  separate.
- **What:** "Catch up on N things" now sits in the morning brief next to "Plan
  my day". The yesterday card no longer has it. When the brief is hidden or has
  nothing in it, the button gets the slim line of its own instead. The plan
  still opens under the brief when pressed. The button now also needs the plan
  to have something to offer (a slot, or "no room before it's due"), so it no
  longer appears as a bare "Catch up" that opens to only the "not worth
  catching up on" list (the owner's screenshot showed that case).
  `?catchup` is unchanged.
- **Where:** `CatchUp.tsx` (hands the button to its child via a render
  function), `AgentBrief.tsx` (`catchUp` prop), `LiveDashboard.tsx` (the brief
  slot), `AgentBrief.module.css` (`.bar`, moved from `CatchUp.module.css`).
- **Guard:** `tests/catch-up-dashboard.spec.ts`: the button is in the morning
  brief beside "Plan my day" and not in the yesterday card. The other
  Catch-Up checks are unchanged.
- **Setup / not done:** none.

---

## 2026-10-30 (Catch-Up becomes a button beside the yesterday card)

- **Why:** the owner asked for Catch-Up to show as a button with the day
  review block (the yesterday card), not as a card that opens by itself.
- **What:** Catch-Up no longer appears on its own. A "Catch up on N things"
  button (N = what the plan would add; plain "Catch up" if it adds nothing,
  only lists things left out) sits in the
  yesterday card next to "Looks right". With no yesterday card, it gets a slim
  line of its own ("Some of your work slipped. Soma can plan a way to catch
  up."). The button opens the plan right away; "See the plan" and "Later" are
  gone, and "Not now" closes the plan with the button still there. It shows
  whenever at least one thing is behind (overdue, or planned and didn't
  happen), since a button costs nothing to
  ignore (the old 3+/6+ and "away 2+ days" thresholds only decided when the card
  opened by itself). After "Add to my plan" the button goes away; after "Looks
  right" on the yesterday card it stays. The plan's rules are unchanged.
  `/dashboard?catchup` still opens the plan straight away.
- **Where:** `src/components/DashboardV2/CatchUp.tsx`, `CatchUp.module.css`
  (`.bar`).
- **Guard:** `tests/catch-up-dashboard.spec.ts`. The plan opens only from the
  button, and its count leaves out what isn't worth catching up on. One missed block shows just the button, and "Not now" closes the
  plan. With a yesterday card, the button is inside it and the card stays when
  the plan opens. The "nothing saved until accepting" and "moved, not copied"
  checks are unchanged.
- **Setup / not done:** none. The old `soma_catchup_hidden` localStorage key
  is no longer read.

---

## 2026-10-29 (Catch-Up and the yesterday card; branch catch-up-preview, not on master)

- **Why:** the owner wants a forgiving way back for a student who fell
  behind. Store reviews and forum posts show people stop opening a planner once
  it becomes a pile of overdue work. Two mockup rounds settled the shape:
  Soma decides and the student accepts in one tap, with plain reasons and no
  labels like "shrink" or "park". The owner chose never to check work off
  automatically.
- **What:**
  - **Catch-Up** (in the morning brief's place): when 3+ things are behind
    (overdue, or planned in the last week and didn't happen with under 5 min
    logged) and the student was away 2+ days, or 6+ things are behind, a card
    says Soma made a plan to catch them up by a day. "See the plan" shows it by
    day with one reason per item; "Add to my plan" accepts it all. Rules,
    with no AI call: overdue first, then by due day, and the bigger grade
    weight wins a tie. At most 3 things a day; never placed after the due day;
    long work that won't fit gets a first hour. A block that didn't happen is
    *moved* forward, not copied; Canvas work with no task gets a new block (as
    Plan it does). Not worth catching up on: Canvas work over a week late with
    no late window, and the student's own undated task from 3+ days ago; "Do it
    anyway" brings either back. "Skip" on any item, plus "Move one thing to
    tomorrow". `/dashboard?catchup` shows it whenever there's anything to plan
    (for testing).
  - **Yesterday card:** yesterday's blocks with 5+ min logged and not checked
    off. Soma suggests the rest (planned minus logged, or 20 min to wrap up)
    today, or tomorrow if today is full. "Not right?" offers I finished it, do
    the rest today/tomorrow, or Leave it. Nothing is saved until "Looks
    right", and only "I finished it" checks anything off.
  - Both save through the existing Accept all path (`applyAll`), so validation
    and the same-named-block rules are unchanged.
- **Where:** `src/lib/catchUp.ts` (new), `src/components/DashboardV2/CatchUp.tsx`
  and `CatchUp.module.css` (new), `LiveDashboard.tsx` (`applyBatch`, and the
  card goes above `AgentBrief`).
- **Guard:** `tests/catch-up.spec.ts` (the rules) and
  `tests/catch-up-dashboard.spec.ts` (nothing saved before accepting; a
  missed block moves rather than being copied; the yesterday card checks nothing
  off). `npm run build` passes. Full suite: 639 passed, 7 skipped.
- **Setup / not done:** skips, "Leave it", and "last opened" are kept in
  this browser's localStorage, not the database (no migration), so a phone and
  a laptop each have their own. "Away 2+ days" counts from the last time this
  browser opened the dashboard, so a first visit on a new domain (such as the
  preview) never counts as away; use `?catchup`. Not checked in dark mode or
  at phone width in a real browser yet.

---

## 2026-10-29 (Deadlines: tasks with no kind get a "Not sorted" group)

- **Why:** the owner saw "49 tasks are not sorted… Re-import the course site
  to sort them" and asked what it meant. The notice counted every dated task
  with no kind and no Canvas link, which includes tasks written by hand or
  added by the AI, not only course-site imports from before the kind column
  (2026-09-22). No re-import ever gives those a kind, so the count never went
  down. Nothing on a row says where a task came from, so the app cannot tell
  the two apart; the owner chose a sortable group over showing them all
  (old imported readings would bury the deadlines again) or only rewording.
- **What:** the notice at the top is gone. Below the deadlines, a **Not
  sorted** group (with a count; Show/Hide, hidden by default) lists dated
  tasks with no kind that aren't done, in non-archived courses, following
  the course filter; not shown under the Done filter. Each row has **Hand
  in** (sets a kind read from the name: exam, quiz, lab, project, else
  homework; the task joins the deadlines and the morning brief) and
  **Prepare** (sets kind `other`; it leaves the page). Saved like a status
  change: optimistic, rolled back with an error if the save fails. The hint
  still says re-importing a course site sorts tasks from that site. On a
  phone the name gets its own line.
- **Where:** `src/components/Deadlines/DeadlinesTab.tsx` (`handInKind`,
  `sortTask`, `unsorted`), `DeadlinesTab.module.css` (Not sorted styles).
- **Guard:** `tests/deadlines.spec.ts`: "tasks with no kind are named in
  their own group, not silently dropped" (replaces "tasks saved before the
  kind column are named…", whose notice no longer exists; the behaviour it
  protected, nothing dropped silently, still holds), "a hand-written task
  can be sorted into deadlines with Hand in", "Prepare takes a task with no
  kind off the page". All three fail on the old code.
- **Setup:** none. No schema change: `todos.kind` already exists.

---

## 2026-10-29 (Legal links move to Settings)

- **Why:** the owner wanted the legal footer off the bottom of every app
  screen. No law requires legal links on every signed-in page; they must be
  easy to find, on the public homepage (Google OAuth review, Chrome Web Store,
  CalOPPA), at sign-up (consent), and where people pay (Stripe).
- **What:** the footer under every signed-in page is gone. Settings gains a
  **Legal** section (last in its menu) with the same seven links (Privacy,
  Terms, Billing, Refunds, Data Deletion, AI Disclaimer, Contact), each with
  a one-line description, and the "Not affiliated with Canvas, Instructure,
  Google, or any school" notice. The Pricing page, which only had these
  links through that footer, now has Terms · Billing · Refunds · Privacy
  under its button. Not changed: the landing page footer and the sign-up
  consent line.
- **Where:** `src/App.tsx` + `App.module.css` (footer removed),
  `src/components/Settings/SettingsTab.tsx` + `.module.css` (`LEGAL_LINKS`,
  Legal section), `src/components/Pricing/PricingPage.tsx` + `.module.css`.
- **Guard:** none. Checked in the browser: Settings → Legal lists all seven
  and they open; Pricing (signed out) shows its links.
- **Setup:** none.

---

## 2026-10-29 (Deadlines tab title)

- The browser tab now reads "Deadlines | Soma" on the Deadlines page. The
  title map in `src/App.tsx` only had the old `/canvas` path (as "Canvas |
  Soma"), so `/deadlines` fell back to plain "Soma". Both paths now say
  Deadlines. Guard: none. Setup: none.

---

## 2026-10-28 (Landing page: one place, a plan that adapts)

### The landing page tells the new story
- **Why:** the owner asked to update the landing page for everything that
  shipped since it was written, leading with two points: Soma brings
  everything together in one place, and it builds a plan that adapts to you.
- **What:**
  - Hero: "Your whole semester, in one plan"; the subline names Canvas,
    syllabi, course websites, grades and calendar. The app mock's sidebar
    gains Grades. Nav: One place, Adapts to you, Features, Pricing, FAQ.
  - New "Every class, wherever it lives" section (replaces "Planning the
    week takes longer than the work"): six sources (Canvas, syllabi, course
    websites, Gradescope scores, Google Calendar, your own to-dos) wired by
    lines that draw in on scroll into one "This week" list with each row's
    source. Gradescope is described as pasted or imported, never synced:
    the store extension reads Canvas only (2026-10-26).
  - New "A plan that adapts to you" section: a looping demo of a day where a
    "What changed" notice (Problem set 5 due a day earlier) arrives and Soma
    suggests swapping two blocks, with Accept/Dismiss; beside it, five ways
    it adapts (notices changes, learns your pace from logged sessions, works
    around your week and the times you set, weighs what counts more, picks
    up yesterday's unchecked blocks in the morning brief). Plays only while
    on screen; reduced motion shows the final state.
  - Features now: morning brief, Plan it, Grades (syllabus-weighted, Canvas
    plus pasted Gradescope plus typed scores), focus timer, insights. The
    "Every assignment, synced" and "Classes, commitments and course files"
    rows moved into the one-place section. How it works copy updated (Plan
    it, the plan learns from sessions). Section eyebrow labels dropped.
  - FAQ: Gradescope and non-Canvas classes in one answer; new "How does the
    plan adapt?" and "Will Soma do my homework?" (no: organizer only);
    privacy answer says Canvas through the extension, not a feed. CTA and
    footer copy follow the new message. No em dashes.
  - Not changed: the page `<title>` and `index.html` meta (SEO wording, the
    owner's call), the trust strip, pricing numbers (still from `pricing.ts`).
- **Where:** `src/components/Landing/LandingPage.tsx` only (`SOURCES`,
  `ONE_LIST`, `AdaptDemo`, new CSS under "One place" and "Adapts").
- **Guard:** none for landing copy. Checked in the browser at desktop and
  375px (no sideways scroll; the demo plays and shows its suggestion).
  `npm run build` passes. Full suite: 625 passed, 7 skipped, 1 failed:
  `ai-proposal-reliability.spec.ts:77` expects 7 days of free slots and gets
  6 late in the evening; it fails the same with this change stashed.
- **Setup:** none.

---

## 2026-10-28 (Blog: planner apps comparison)

### Post: the best student planner apps in 2026
- **Why:** the owner asked for a post on the best academic scheduling apps
  of 2026 that puts Soma forward.
- **What:** `content/blog/best-student-planner-apps-2026.md`. Ranks
  MyStudyLife, Soma (#2, "best for bringing everything together"), Shovel,
  Power Planner, Notion, Motion, Reclaim.ai and Google Calendar, each
  section about the same length, Soma's a little longer. Shaped by the
  owner's review: no disclaimer or "the one we build", no "dark horse";
  Soma is "used by students at Stanford, Cornell, UC Berkeley, Emory and
  more" (as the landing page says), brings Canvas, Gradescope, syllabus
  dates, course files, grades and Google Calendar into one plan, and adapts
  (learns from logged sessions, the `history` the planner gets; its
  calendar shows the hours studied). Priced as free with a monthly or
  semester upgrade (the Free plan on /pricing; Premium adds the AI). Two
  screenshots from the demo account (`npm run demo`: dashboard, calendar
  week) and a 1200×630 cover used when the post is shared. Facts about other
  apps were checked on their own sites on 2026-10-28; their prices are kept
  loose because they change often. No screenshots of other apps (their
  images aren't ours to use).
  Posts can now have images: `![alt](/blog/images/… "caption")` on its own
  line is a captioned figure with its width and height read from the file,
  lazy-loaded; a missing image fails the build. `image:` in the front
  matter sets og:image, a large Twitter card and the structured data image.
  Posts can write `{{MONTHLY_PRICE}}`, `{{SEMESTER_PRICE}}` and
  `{{TRIAL_DAYS}}`, filled in from `src/lib/pricing.ts` at build time, so a
  price change can't leave a post out of date (an unknown placeholder fails
  the build). Tables in posts now wrap to fit the column instead of
  scrolling sideways.
- **Where:** `content/blog/best-student-planner-apps-2026.md`,
  `public/blog/images/best-student-planner-apps-2026/`, `config/blog.ts`.
- **Guard:** `tests/blog.spec.ts` (the post's prices match `pricing.ts`, no
  placeholder left, share image, figures with sizes and captions). Full suite: 625 passed, 7 skipped; the
  ai-wiring study-hours test failed once at 9:55 PM and passes alone.
- **Setup:** none. Re-check competitor facts if the post is updated.

---

## 2026-10-28 (Blog for search)

### A blog at /blog, built as plain HTML pages
- **Why:** the owner asked for an SEO blog. The app is a React page that
  search engines see as an empty `<div id="root">`, so posts rendered by
  React would barely be indexed.
- **What:** each Markdown file in `content/blog/` becomes a static page at
  `/blog/<file name>`: title, description, canonical link, Open Graph tags,
  BlogPosting and breadcrumb structured data, reading time, a "Try Soma free"
  box and links to other posts. Also `/blog` (the list), `/blog/rss.xml` and
  `/blog/sitemap.xml` (added to `robots.txt`; `/blog` added to the main
  sitemap). Styled like the landing page (light, Figtree, slate and blue).
  Production pages load Vercel Web Analytics with the same path-only rule as
  the app. A "Blog" link was added to the landing page footer. Three starter
  posts: weighted grades, making a study schedule, keeping track of Canvas
  assignments. To add a post: a new `.md` file with `title`, `description`
  and `date` at the top (see the comment in `config/blog.ts`); `draft: true`
  leaves it out.
- **Where:** `config/blog.ts` (a Vite plugin: `vite build` writes
  `dist/blog/`, `vite` serves the pages from memory), `vite.config.ts`,
  `content/blog/`, `vercel.json` (`/blog` and `/blog/<slug>` rewrites before
  the app's catch-all), `public/robots.txt`, `public/sitemap.xml`,
  `src/components/Landing/LandingPage.tsx` (footer link only). `marked`
  added as a dev dependency (build time only, nothing ships to the browser).
- **Guard:** `tests/blog.spec.ts` (pages are server HTML, every post listed,
  meta and structured data, RSS, sitemap, unknown post is a 404). Full
  suite: 625 passed, 7 skipped.
- **Setup:** after deploy, submit `https://somastudy.app/blog/sitemap.xml`
  in Google Search Console. Posts have no share image: `index.html` points at
  `/og-image.png`, which isn't in `public/`.

---

## 2026-10-28 (Deadlines: no "Everything due" button)

### The lone "Everything due" tab is gone
- **Why:** the owner asked what it was. It did nothing: the only tab left of
  the old sub-nav when the page became "everything due" (2026-09-22,
  07bfdc1), drawn as selected, with nothing to switch to.
- **What:** removed with its styles. The top bar keeps the Canvas sync line
  and refresh button at the right, at the same height (45px), and is left out
  when there's nothing to show in it (no sync, no extension, no error).
- **Where:** `src/components/Deadlines/DeadlinesTab.tsx` and its CSS.
- **Guard:** none for a removed button; `tests/deadlines.spec.ts` and the full
  suite pass: 622 passed, 7 skipped.
- **Setup:** none. The onboarding guide's drawing of Soma (`CanvasGuide.tsx`)
  still labels its mock page "Everything due"; left as is.

---

## 2026-10-28 (Grades: two decimals)

### Percents show two decimals
- **Why:** the owner asked for grades with two digits after the point, not one.
- **What:** every percent on the Grades page (course grade, category
  averages, each score, "Canvas shows …") and in the AI's grade line shows
  two decimals: 85.11%, 88.50%; whole numbers stay "90%". Scores, category
  averages and the course grade are rounded to two decimals instead of one,
  and a weighted grade is worked out from the unrounded category averages.
- **Where:** `src/lib/grades.ts` (`round2`, `showPercent`).
- **Guard:** `tests/grades.spec.ts` (74.67% weighted, 66.67% on a score;
  expectations moved to 88.50% and 85.11%). Full suite: 622 passed, 7 skipped.
- **Setup:** none.

---

## 2026-10-28 (Grades: sort the scores)

### Scores sort by date, name, category or score
- **Why:** the owner asked to order a course's assignments by a click: by
  date, category, score.
- **What:** the Scores headers are buttons: Assignment (A–Z), Date (newest
  first), Category (syllabus order; Canvas group name without categories)
  and Score (by percent, highest first). A second click reverses; an arrow
  marks the one in use. Ties fall back to newest first; work with no date or
  no percent goes last. The choice is remembered on this device
  (`soma_scores_sort`), for every course. Default is newest first, as before.
- **Where:** `src/components/Grades/CourseGrades.tsx` (`sortItems`,
  `SortButton`), `GradesTab.module.css`.
- **Guard:** `tests/grades.spec.ts` (each order, reversing, remembered after a
  reload). Full suite: 621 passed, 7 skipped.
- **Setup:** none.

---

## 2026-10-28 (Grades: spreadsheet import, Grading folds)

### Import scores from a spreadsheet
- **Why:** the owner asked for a way to bring in a sheet of grades instead of
  typing each one.
- **What:** "Import spreadsheet" beside "+ Add a score". Takes a .csv/.tsv
  file, an .xlsx (Google Sheets and Excel downloads), or pasted cells
  (Sheets, Excel, or the table on a Gradescope course page). Read in the
  browser only: no AI, no upload; only the imported scores are saved, as
  typed-in scores. The .xlsx reader is ours (`readXlsx`: the zip's central
  directory, the browser's `DecompressionStream`, `DOMParser`), not the npm
  `xlsx` package, which has unpatched advisories. Columns are found by header
  ("Name/Assignment", "Score/Status/Points", "Out of/Possible",
  "Category/Type", "Date/Due/Released") or by what they hold, and can be
  changed; scores read as "18.0 / 20.0", "18/20", "92%" or a number with an
  Out of column; dates as ISO, 9/5/2026, "Sep 05 at 11:59PM" or a sheet day
  number. A preview says per row: New, Replaces yours (a typed-in score of
  the same name, keeping its category unless the sheet names one), No score
  yet, or Already synced (Canvas or Gradescope has it, so it never counts
  twice), all left out but the first two. A Category column picks the
  syllabus category it names; otherwise Soma guesses by name as for typed
  scores. Up to 500 rows, 5 MB.
- **Where:** `src/lib/gradeImport.ts` (new), `src/components/Grades/ScoreImport.tsx`
  (new), `CourseGrades.tsx`, `GradesTab.module.css`.
- **Guard:** `tests/grade-import.spec.ts` (CSV quoting, tabs, semicolons;
  score and date formats; "9/1/2026" is a date, not 9 out of 1; columns by
  header and by content; row statuses). `tests/grades.spec.ts` (Gradescope
  paste → preview → import, replacing a score by name; an .xlsx built in the
  test, with a Canvas duplicate left out).
- **Setup:** none.

### Grading folds to one line
- **Why:** the owner asked for the weights/points section to be collapsible.
- **What:** once a course's grading is set up, the Grading heading is a
  toggle; folded it reads "Total points · 300 pts · 4 categories" or
  "Weights · 9 categories". Folded by default; opening is remembered per
  course on this device (`soma_grading_open`). Setting up, editing, Read
  again and just saving always show it open.
- **Where:** `CourseGrades.tsx`, `GradesTab.module.css`.
- **Guard:** `tests/grades.spec.ts` (folded summary, opening it). Full suite:
  620 passed, 7 skipped.

---

## 2026-10-28 (Grades: courses graded by a total of points)

### A points course stays in points
- **Why:** reading CS 61A's syllabus gave "Midterm 1 6.67%, Projects
  33.33%…" adding to 99.99%. 61A has no weights: 300 points, each part worth
  some of them, letter cutoffs in points. The prompt told the AI to turn
  points into percents.
- **What:** a category can carry `points` (null in a weights course); a book
  is graded by points when every category has them (`byPoints`), and its
  weights are then each one's share of the total (`normalizeCategories`), so
  the two never disagree. No schema change: it rides in the categories JSON.
  - The AI replies in the course's own system (`"mode":"points"` with points
    and cutoffs in points, or weights), told never to convert; a stray
    number of the other kind is dropped.
  - `weigh` by points: the grade is points earned over points graded so far,
    after drops; a category's graded points never exceed what it's worth (a
    midterm scored 60/80 and worth 20 counts 15/20); the letter is where that
    pace lands on the total, against cutoffs in points.
  - Editor: "Graded by: Weights (%) / Total points", Points column in pts,
    "300 points in all"; cutoffs in points. View: "100 pts" per category,
    "15 / 20 pts" earned, "40 of 47 points graded so far, out of 300", "A
    285+ pts"; the list row says "by points". "Read again" re-reads the
    syllabus (nothing changes until saved). The example placeholders show on
    the first editor row only.
  - The AI context line says "graded the way the syllabus says".
- **Where:** `src/lib/gradeBooks.ts`, `src/lib/grades.ts`,
  `src/components/Grades/CourseGrades.tsx`, `GradesTab.tsx` and its CSS,
  `src/lib/aiContext.ts`.
- **Guard:** `tests/grades.spec.ts` (points course: total, scaled midterm,
  letter by points, editor keeps points; a points syllabus is read as points
  and saved with them). Full suite: 613 passed, 7 skipped.
- **Setup:** none. A course already saved in percents: Grading → Read again.

---

## 2026-10-28 (Grades: syllabus weights, typed-in scores, stars)

### One grade per course from Canvas, Gradescope and scores the student types in
- **Why:** Gradescope's terms bar reading it, so the store extension can't;
  students need to type those scores in. A course's scores come from several
  places and must add up to one grade, weighted the way its syllabus says.
  The owner also asked for stars to pick which courses show, the dot beside
  the name instead of above it, and less empty space at the sides.
- **What:**
  - **Grade books** (`grade_books`, one row per course): categories (name,
    weight, what counts, lowest N dropped, words that put an assignment in
    it), letter scale, typed-in scores, the category picked for each synced
    score, starred.
  - **Reading the syllabus:** on a course with no categories, "Read grading
    from <syllabus>" (the course's documents Soma has read, syllabus first),
    "Paste the grading section", "Use Canvas's weights" (when Canvas weights
    its groups; no AI) or "Add them yourself". One Haiku call through
    `/api/chat` (`readGrading`); a long syllabus is cut to the lines about
    grading (`gradingPart`). The result opens in an editor (weights total
    shown) and nothing is saved until "Save grading". Edit reopens it.
  - **One course, one grade:** courses are keyed by the Soma course
    (`subject:<id>`), else the synced one; every key a course is known by is
    an alias, so a book is found however it was saved. Every active Soma
    course has a row, synced or not, so scores can be typed in for any of
    them. With categories, the headline is weighted (`weigh`): points within
    a category after drops, categories by weight over those graded so far.
    A score goes in its picked category, else the Canvas group of that name,
    else the category whose words its name holds (`guessCategory`); "Not
    counted" keeps it out. Without categories the headline is Canvas's grade
    as before, and the course says how many outside scores it leaves out.
  - **Course page:** Grading (each category: weight, what counts, average,
    count; notes for weights not adding to 100, how much is graded so far,
    scores in no category, the scale) and Scores ("+ Add a score": name,
    score / out of, category from the syllabus's, date; Edit/Remove on typed
    ones; a category picker on every score). "Canvas shows 88.5%" when its
    own grade differs.
  - **Stars:** when any course is starred only those show, with "N other
    courses" to reveal the rest. Saves run one at a time, each on the last
    saved book.
  - **Layout:** dot in its own column left of the name; max width 1080px,
    side padding 16–28px; bar column next to the grade.
  - **Views agree:** the AI's CURRENT COURSE GRADES now come from the Grades
    page (`buildGrades`/`headline`), marked when weighted. It reads the books
    cached on this device (`soma_grade_books`, per account), refreshed when
    Grades opens; "Clear local Soma data" clears it.
  - Direct visits to /grades load the courses themselves (loading them
    announces nothing, so the page stayed on "No grades yet").
  - Account deletion clears `grade_books`; the privacy policy (both copies)
    and Data Deletion page list entered grades; both dated October 28, 2026.
- **Where:** `src/lib/gradeBooks.ts` (new), `src/lib/grades.ts`,
  `src/components/Grades/CourseGrades.tsx` (new), `GradesTab.tsx` and its
  CSS, `src/lib/aiContext.ts`, `src/lib/storage.ts`, `api/_deleteUserData.ts`,
  `public/privacy.html`, `src/components/Legal/LegalPage.tsx`.
- **Guard:** `tests/grades.spec.ts` (weighted grade from Canvas plus a typed-in
  score; adding a score in a picked category; Not counted; stars and "1 other
  course"; syllabus read → editor → save, nothing saved before; a course with
  nothing synced has a row; empty state). Full suite: 611 passed, 7 skipped.
  Checked in screenshots at 1280px and 375px.
- **Setup:** run `grade_books_migration.sql` in Supabase. Until then synced
  grades show as before, and starring or saving says it needs it.

---

## 2026-10-28 (Plan it)

### Plan it: spread a due assignment into sittings before it's due
- **Why:** the owner wants a manual way to put due work into time slots so
  it gets done before the due date, and to log time on it.
- **What:** "Plan it" on dashboard due cards and on Deadlines rows (not
  exams, which keep Plan review; Deadlines opens the dashboard with it). A
  panel: total time (Soma's guess from past work of the same kind in the
  course, else the course average, else a guess), sittings (one up to an
  hour, else ~50 min each), finish by (the day before it's due; today when
  due today). `placeSittings` puts them in open study time with `freeTime`
  (the slot finder Soma uses; no AI call), one a day where there's room,
  as ordinary suggestions to accept; finding times again replaces them.
  Sittings are tasks named "Title · 2 of 3"; the due card shows "1 of 3
  sittings done · 40 min logged", or "Not planned yet" within 3 days.
  "Already worked on it?" logs time under the assignment's name. One sitting
  of several doesn't count as finishing the assignment for Soma
  (`isPartSitting` in `aiContext.ts`). A due card stays beside a suggestion
  with its name until it's accepted. Demo mode now carries a Canvas sync
  (Canvas comes only from the extension since 2026-10-27; the demo still
  wrote the old feed cache, so it had no due cards).
- **Where:** `src/lib/planIt.ts`, `src/components/DashboardV2/PlanIt.tsx`,
  `DashboardV2.tsx`, `LiveDashboard.tsx`, `DashboardV2.module.css`,
  `src/components/Deadlines/DeadlinesTab.tsx`, `src/lib/aiContext.ts`,
  `src/demo/client.ts`.
- **Guard:** `tests/plan-it.spec.ts` (spread and order, never past the
  finish day, around classes and not before now, two on one day with a
  break, what doesn't fit is counted, defaults, estimate, sitting names).
  Checked in the demo preview. Full suite: 607 passed, 7 skipped.
- **Setup:** none (no schema change).

### Focus panel: no Start focus form
- **Why:** the owner asked to remove it. Focus starts from a study block or
  a due assignment; Plan it puts due work on the plan to focus on.
- **What:** the course picker, task field and Start focus button
  ("start focus anytime", 2026-10-27, b21acc9) are gone; the panel says
  "Choose Focus on a study block or a due assignment to begin." as it did
  before, now naming due assignments. `QuickFocus.tsx` and its styles
  deleted. `ai-plan-changes.spec.ts`'s past-days test checks for no Start
  focus button at all again.
- **Where:** `LiveDashboard.tsx`, `DashboardV2.module.css`.
- **Guard:** full suite 606 passed, 7 skipped; `calendar-deadline-colours`
  failed once under the full parallel run and passed three times alone
  (timing, it doesn't touch the Focus panel). Checked in the demo preview.

---

## 2026-10-28 (course-site import: no more reworded duplicates)

### Re-importing a course site matches the same deadline worded differently
- **Why:** the owner's Deadlines listed "Project 4: Animator - Checkpoint",
  "Project 4: Animator (TypeScript) checkpoint" and "Project 4: Animator
  checkpoint", all CS 61A, due Nov 13.
- **Cause:** only the course-site import (`CourseSiteImport.tsx`) gives
  tasks a deadline kind, so all three came from importing cs61a.org. Each
  read of a page words a deadline a little differently, and the import
  matched only titles equal apart from case and punctuation: "(TypeScript)"
  made a new task. The "- Checkpoint" / "checkpoint" pair needed even that,
  which came on 2026-10-06 (most likely imported before). Also, the import
  checked each item against the task cache from before it started
  (`saveTodo` doesn't update it), so two items of one import never saw
  each other.
- **What:** `sameDeadline`: the same title, or the same due day, the same
  kind (or one unknown) and every word of the shorter title in the longer
  (at least two words). Used to offer a deadline once when one read lists it
  twice, and to find the existing task on re-import (exact title first). An
  import keeps its own running list of the course's tasks. A match keeps
  the stored task's wording, and the receipt names it so.
- **Existing duplicates:** `dedupe_imported_deadlines.sql` (one-off, PART 1
  preview, PART 2 delete). Same rule; keeps a used task, else the fullest
  title; deletes only untouched ones (not started, no Canvas link, no notes,
  never scheduled, no reading sections, no study time under the title).
  Checked against sample data in PGlite (Postgres in WASM): the three
  Animator rows leave "(TypeScript)"; used tasks, other kinds, other days,
  other students and one-word titles stay.
- **Where:** `src/components/Settings/CourseSiteImport.tsx`,
  `dedupe_imported_deadlines.sql`.
- **Guard:** `tests/course-site-import.spec.ts` (a reworded re-import
  matches; one read listing it twice offers it once; another kind or day
  stays apart; the first two fail on the old code). Full suite: 600 passed,
  7 skipped.
- **Setup still needed (owner):** run `dedupe_imported_deadlines.sql` in the
  Supabase SQL editor, PART 1 first.

---

## 2026-10-28 (Deadlines: study blocks stay off, rows tidied)

### A deadline's study time under another name is its own task; What changed reads like the rows below it
- **Why:** the owner's Deadlines showed "Review: past midterm 3 missed
  problems", a study block, as overdue CS 61A work. Also: the "What changed"
  announcement read "Announcement · title · Learning about Translation thr ·
  Canvas"; the owner wants the kind on top, then the course's dot and name
  like the deadline rows, then the announcement. And "Plan review" sat
  between "All day" and the status, which looked off.
- **Cause (pre-existing):** `savePlanBlock` (`liveData.ts`) renames a task
  in place when the block is its only one, keeping its due date, kind and
  Canvas link. Renaming a deadline's block, or Soma scheduling an
  unscheduled deadline task under a new title (EXAM PREP titles review
  "Review: …" and schedules tasks by their id), turned the deadline itself
  into the study block: it stayed on Deadlines under the new name, and the
  real deadline's name was gone. The owner's own task couldn't be read (the
  Soma connector needs reconnecting), so the exact path for it is inferred.
  What changed: the extension cuts a change's course name to 30 characters,
  and the row showed that name, not the student's course.
- **What:**
  - A rename that gives a deadline's time (a block with a time, on a task
    with a due date) another piece of work's name makes that block its own
    task: no due date, no kind, no assignment; the block and the time
    logged during it move to it; the deadline keeps its name and stays on
    Deadlines. Same work (`sameWork`: "Hog project review" → "Hog project
    review: final") or a rename with no time still renames the deadline.
  - What changed rows: kind on its own line, then the course's dot (its
    colour) and name, then the change; the site only when not Canvas.
    `canvasCourseOfChange` finds the Canvas course from the synced
    assignment or announcement the change names (then by name or its cut
    prefix); the student's course name and colour come from
    `subjectForChange`. The dashboard brief's "Changed" uses the same name.
  - Deadlines: "Plan review" comes before the time label.
- **Where:** `src/components/DashboardV2/liveData.ts`,
  `src/lib/canvasDeepSync.ts`, `src/lib/brief.ts`,
  `src/components/Deadlines/WhatChanged.tsx`, `DeadlinesTab.tsx`,
  `DeadlinesTab.module.css`.
- **Guard:** `tests/ai-plan-changes.spec.ts` (a deadline's block renamed to
  other work is its own task and the deadline stays, also on the page; an
  unscheduled deadline scheduled under another name stays; the same work
  still renames it; the first two fail on the old code),
  `tests/canvas-course-mapping.spec.ts` (What changed: kind, course, title,
  in that order, by the student's course name and colour from a cut-off
  Canvas name). Checked by screenshot. Full suite: 597 passed, 7 skipped.
- **Setup still needed (owner):** the existing "Review: past midterm 3 missed
  problems" task keeps its due date until cleared (SQL given in chat). The
  deadline it was made from kept no record of its old name.

---

## 2026-10-28 (Canvas work under the student's own courses)

### Synced Canvas work and announcements go under the course the student already has
- **Why:** the owner asked whether assignments and announcements from the
  extension land on the right Soma courses. Not reliably (checked with a
  throwaway test before the fix):
  (1) a course the student made ("Physics 5A") got a Canvas twin
  ("PHYSICS 5A - LEC 001 - Fall 2026") holding all the synced work, because
  only an identical name counted as the same course; (2) a Canvas-made
  course the student renamed showed its Canvas name on Deadlines, in the
  Calendar's chips, the brief and to Soma, and lost its colour there;
  (3) archiving a renamed course didn't hide its work on Deadlines or from
  Soma, which checked "archived" by name. Pre-existing: the sync's
  name-only rule dates from the calendar feed; the pages each kept their own
  rule.
- **What:** one match, `subjectForCourse` in `src/lib/canvasDeepSync.ts`:
  the course linked by Canvas id, else the same name (any case), else the
  same department and number (`sameCourse`, Gradescope's matcher), never an
  archived course or one linked to another Canvas course by that last rule
  (last term's MATH 1A doesn't take this term's). `subjectForChange` does
  the same for "What changed" records, which carry only a course name.
  - Sync (`storage.syncCanvasSubjects`): a match is linked
    (`canvas_course_id` saved on it) instead of a new course being made. Its
    name, colour and `source` stay the student's, so disconnecting Canvas
    never archives a course they made.
  - Used by: dashboard due items (`liveData.ts`), Deadlines (name, colour,
    course filter, archived), Calendar's due chips, the brief (`brief.ts`),
    Grades colours (`grades.ts`), onboarding's course dots
    (`ExtensionSetup.tsx`), What changed (`WhatChanged.tsx`), Soma's
    context (`aiContext.ts`: assignments, grades, announcements and changes
    under the student's course name; archived by the match), a done task in
    the same course finishing its assignment, and `inferSubjectId`.
  - Not changed: Day View (retired, still routed) keeps its name match.
- **Where:** the files above.
- **Guard:** `tests/canvas-course-mapping.spec.ts` (the match's rules; a
  made course is linked, not duplicated, and its name reaches Deadlines and
  Soma; a renamed course keeps its name; an archived one hides its work and
  announcements; last term's archived course doesn't take this term's work).
  The three page tests fail on the old matching. `tests/ai-past-work.spec.ts`
  now expects the student's "COMLIT R1B", not Canvas's "COMLIT R1B-LEC-005".
  Full suite: 593 passed, 7 skipped.
- **Setup:** none. Duplicates the old rule already made stay until the
  student archives or deletes them: the sync now links new work to the
  Canvas twin (it holds the Canvas id), not back to their original.

---

## 2026-10-28 (tests run in a folder with a space)

### The extension, store-screenshot and past-days tests pass again
- **Why:** 22 tests failed on master before any change today (noted in the
  entry below).
- **Cause:** (1) `tests/extension-readers.spec.ts`,
  `tests/extension-reminders.spec.ts` and `tests/store-screenshots.spec.ts`
  found the project folder with `new URL(import.meta.url).pathname`, which
  keeps a space as "%20", so in "02. soma" they couldn't open their
  fixtures or the logo. (2) `ai-plan-changes.spec.ts` "past days … without
  Focus" checked for no button named like /Start focus/ at all, which the
  Focus panel's own "Start focus" (start anytime, 2026-10-27) now matches.
- **What:** the three files use `fileURLToPath(import.meta.url)`. The
  past-days test checks block buttons only (`/^Start focus:/`); the panel's
  button starts a session now, so it belongs on any day. No app code
  changed.
- **Also fixed (owner asked, same day):** `extension/build-release.mjs`
  (`npm run build:extension`) found its folder the same way and stopped at
  "no such file … 02.%20soma/extension/manifest.json". It uses
  `fileURLToPath` too, and builds `dist-extension/soma-for-canvas-0.1.0.zip`
  with its store checks passing. The zip's contents are unchanged by this.
- **Guard:** the full suite, 588 passed, 7 skipped (store screenshots run
  only with STORE_SHOTS=1).
- **Setup:** none.

---

## 2026-10-28

### Soma writes no study material: practice questions removed
- **Why:** the owner wants Soma to stay an academic life organizer (what to
  work on, when, for how long, what's done), not a maker of study material.
  Practice questions came in with "Study features and cheaper AI"
  (2026-10-25, bfa006f).
- **What:** the Focus panel's "Practice questions on this" card is gone
  (`PracticeCard.tsx`, `PracticeCard.module.css`, `src/lib/practice.ts`
  deleted; `LiveDashboard.tsx` no longer shows it). `api/chat.ts` refuses
  `purpose: 'study'` (400 invalid_purpose), so nothing can ask the server
  for it; `src/lib/ai.ts` no longer offers it. Soma's instructions gain a
  SCOPE rule (`assistant.ts`): no practice questions, quizzes, flashcards,
  summaries, notes, outlines, content explanations or answers; it says in
  one line that it plans rather than makes material, and offers to plan the
  time. Kept from the same change: exam mode (Plan review), grade-aware
  priorities, Find dates in a syllabus, document search, streaming, the
  metered importer. Those organize; they write nothing to study from.
  Today's cached practice sets in a browser's localStorage are left to
  expire with the day (the key holds the date).
- **Where:** `api/chat.ts`, `src/lib/ai.ts`, `src/lib/assistant.ts`,
  `src/components/DashboardV2/LiveDashboard.tsx`.
- **Guard:** `tests/study-features.spec.ts` (a running Focus block shows no
  practice and makes no AI call; the server refuses a study request). The
  two practice tests and the Haiku study-cost test were removed with the
  feature.
- **Pre-existing failures, not from this change** (same on origin/master;
  fixed the same day, entry above):
  `tests/store-screenshots.spec.ts` and the extension reader/reminder specs
  can't open their files when the project folder's path has a space ("02.
  soma" becomes "02.%20soma"); `ai-plan-changes.spec.ts` "past days … without
  Focus" fails because the new "Start focus anytime" button is on the page.
- **Setup:** none.

---

## 2026-10-27 (assignments show as blocks)

- Synced Canvas work that isn't handed in now shows in the dashboard agenda as
  a block on its due day, under "Due today", with its due time, a **Focus**
  button (starts the timer on that assignment) and a **Handed in** check that
  marks it done and removes it. An assignment that already has a plan block
  with the same title isn't shown twice. `liveData.ts` (`DueItem` gains id,
  subjectId, dueAt), `DashboardV2.tsx` (`dueCard`), `LiveDashboard.tsx`.
  No test yet (tests not run, per the owner's request).

## 2026-10-27 (start focus anytime)

- The Focus panel on `/dashboard` no longer needs a plan block. With no
  session running it shows a course picker (last used preselected), an
  optional "what are you working on" field and **Start focus**. With no
  courses at all the session is filed under a "General" subject so it still
  saves. The Focus button on blocks works as before.
  `src/components/DashboardV2/QuickFocus.tsx`, `LiveDashboard.tsx`,
  `DashboardV2.module.css`. Only `LiveDashboard` loads it, so the
  `/dashboard-v2` mock still makes no backend calls. No test yet (tests not
  run, per the owner's request).

## 2026-10-27 (dashboard shows synced work)

### Dashboard: the subject bar and week strip show what's due

They only counted study blocks planned on the dashboard, so with Canvas synced
but nothing planned the bar was empty and every day said "Open day" (the brief
above it listed the same work as due today). With nothing planned, the bar now
shows the day's due Canvas work by subject ("Due, by subject"), and each day in
the strip says "N due". Planned blocks still take over as before. Where:
`DashboardV2/liveData.ts` `dueItems`, `LiveDashboard.tsx` (refreshes on
CANVAS_CHANGED and subject changes), `DashboardV2.tsx`. Not tested, by request.

## 2026-10-27 (Canvas walkthrough)

### An animated walkthrough of setting up the extension

`Onboarding/CanvasGuide.tsx` plays a short, silent walkthrough drawn in the page
(no video file): the Web Store with a cursor clicking Add to Chrome and Add
extension, Canvas being read with a "Synced" toast, the work landing in Soma
with a grade, and the extension's popup. It autoplays, has play/pause and four
clickable chapters with progress bars, starts at the step the student is
actually on, and shows final frames only under reduced motion. It sits above
the live checklist (`ExtensionSetup`) in onboarding and now also replaces the
plain-text "Open Canvas to sync" card on an empty Deadlines page. Checked by
eye in the browser; no tests run. Setup needed: none.

## 2026-10-27 (interactive Canvas onboarding)

### Onboarding: a live checklist driven by the extension

Step 3 ("Bring in Canvas") is now a three-part checklist that ticks itself off:
1. Add to Chrome (Web Store link). Back from the store tab, it offers
   "I added it, reload", because Chrome only connects an extension to pages
   opened after install; the answers so far survive the reload
   (`sessionStorage` `soma_ob_progress`). Done when the bridge says `present`.
2. Open Canvas: the student types their Canvas address and opens it, then
   sees "Waiting for the first sync" until the first snapshot lands. A
   non-instructure address gets the popup's "Use Soma on this site" hint.
3. You're connected: the courses found (in their subject colours, with the
   letter grade), the next three things due, and how to pin the extension and
   what its popup shows (Due soon, What changed, Sync now, reminders, grades).
Continue appears once something has synced; until then it's Skip for now.
Where: `Onboarding/ExtensionSetup.tsx`, `OnboardingFlow.tsx`. Guarded by:
`tests/regressions.spec.ts` (onboarding), updated but not run. Setup needed: none.

## 2026-10-27 (calendar feed removed)

### Canvas comes only from the Soma for Canvas extension

The Canvas calendar (ICS) feed is gone: no feed step in onboarding, no
Connect/Disconnect row in Settings, no feed setup card or Refresh on Deadlines.
Deadlines, the AI and Grades read what the extension synced
(`mergeDeepSync([])` in `storage.getCachedIcalAssignments`); a feed cached by an
older version is ignored. With nothing synced, Deadlines, onboarding and
Settings offer the Chrome Web Store link (`EXTENSION_STORE_URL`), and Refresh
asks the extension to sync. Onboarding is now three steps plus the welcome.
Landing copy, the privacy policy and the terms no longer describe the feed.
Guarded by: `tests/canvas-extension.spec.ts`, `tests/deadlines.spec.ts`,
`tests/regressions.spec.ts` (onboarding). Setup needed: none. `api/canvas-ical.ts`
is now unused and can be deleted to free a serverless function slot.

## 2026-10-27

### Onboarding explains the Soma for Canvas extension, with the Web Store link

The extension is on the Chrome Web Store, but nothing in Soma pointed to it.
Onboarding has a new optional step after Canvas ("Add the Soma for Canvas
extension"): three plain steps for how it works, what it reads (never the
Canvas password), and an "Add to Chrome" link that turns into "Installed" once
the extension answers. Settings → Canvas extension shows the same link while it
isn't installed. Onboarding is now 4 steps and then the welcome screen.

- Where: `OnboardingFlow.tsx` (step 4) and its CSS, `CanvasDeepSyncRow.tsx`,
  `EXTENSION_STORE_URL` in `src/lib/canvasExtension.ts`.
- Guard test: `tests/regressions.spec.ts` ("onboarding Canvas sync creates
  courses in the already mounted Day View") now goes through the new step and
  checks the heading and the Web Store link.
- Setup: none.

### Settings: "Clear local Soma data" now removes the synced grades too

The button only cleared this browser's copy of what the extension synced. The
copy in the student's account (and the extension's own) stayed, and came back
on the reload, so Grades and Deadlines looked untouched. It now removes all
three first, the same way "Remove synced data" does, and says so if that
fails instead of reloading. Where: `SettingsTab.tsx` `handleClearLocalData`.
Guarded by: `tests/canvas-extension.spec.ts` ("Clear local Soma data also
removes the synced grades from the account"). Setup needed: none.

## 2026-10-26

### Extension popup: "Remove synced data" now clears every card

The button deleted the extension's saved data but only redrew the list of
synced sites, so "Due soon" and "What changed" kept showing the old work and it
looked as if nothing had happened. All three cards (and the Sync everything
now button) now reset. It removes this browser's copy only; the popup says to
use Settings in Soma for the copy in the student's account.

- Where: `extension/popup.js` (`renderDue`, `renderChanged`, `renderSites` now
  handle "nothing left", and the button re-renders them).
- Guard test: `tests/extension-popup.spec.ts`. Fails without the fix.
- Setup: ships with the next extension version (the store review in progress
  has the old popup); reload the extension to use it unpacked.

### Privacy policy: the extension reads Canvas only

The Chrome Web Store build of the extension reads Canvas only, but the privacy
policy still said it read Gradescope and WebAssign. A store review compares the
two, so the paragraph now describes Canvas alone, and adds the statement the
store's User Data Policy asks for: the extension's data is used only to run
Soma's features, is not sold, shared or used for advertising, and follows the
Limited Use requirements. "Last updated" is October 26, 2026.

- Where: `public/privacy.html` and `src/components/Legal/LegalPage.tsx`, kept
  word for word the same.
- Guard test: `tests/legal-pages.spec.ts` (the two copies say the same thing).
- Setup: none. Live as soon as it deploys.

### Grades page redesigned: a ledger of courses, not a grid of cards

The cards were identical gray boxes that didn't line up and left most of the
page empty. The page is now one row per course: the course code with a dot in
the student's colour for it, the title, a progress bar in that colour, and the
grade big and right-aligned (the letter with the percent under it, or the
percent alone). Opening a course shows the grade at 72px, then a table of
assignments (score, a bar, percent); scores under 70% show their percent in red.
The courses refresh when subjects load, which is when their colours arrive.
On a phone the bar drops under the title and nothing scrolls sideways.

- Where: `src/components/Grades/GradesTab.tsx` and its CSS; `src/lib/grades.ts`
  (each course now has a `color`, from the subject with its Canvas course id,
  else its name).
- Guard test: `tests/grades.spec.ts` (rows, big grade, colour dot, course
  view, empty state).
- Setup: none. The store screenshot of this page (`extension/store/screenshot-3-grades.png`,
  PR #6) shows the old design until it is regenerated.

### The store build of the extension reads Canvas only

Cengage's terms (WebAssign) bar scripts, scrapers and data mining, and
Gradescope's bar scraping and any access other than through their interface.
So the Chrome Web Store build leaves both out: no Gradescope or WebAssign
permissions, content scripts, reader files or words in the popup, and the
listing text, permission justifications and screenshots describe Canvas only.
The source keeps the readers: `npm run build:extension -- --all` builds all
three, for loading unpacked. Soma itself still understands their snapshots.

- Where: `extension/build-release.mjs` (store build drops them and fails if
  any trace is left in the manifest, popup, offscreen page or worker);
  `extension/STORE_LISTING.md`; `tests/store-screenshots.spec.ts` and the
  screenshots in `extension/store/` (now three, on Soma's colours and logo with
  a headline each, instead of plain captures).
- Guard test: the build itself checks the zip; there is no Playwright test.
- Setup: none. Still open before publishing: Instructure's terms and schools'
  own policies. `public/privacy.html` still describes Gradescope and WebAssign
  reading; it needs the owner's call before the extension goes public.

### The extension uses Soma's logo

The extension's icons were placeholders (a blue ring). They are now Soma's
four-point star, scaled from `public/favicon.png`, at 16, 32, 48 and 128 px:
toolbar, extensions page, notifications and the store listing.

- Where: `extension/icons/icon-*.png`; `extension/STORE_LISTING.md` checklist.
- Guard test: none; images only, no code changed.
- Setup: reload the extension in `chrome://extensions` to see them.

### Grades page: each course's grade and every score, from Canvas and Gradescope

The extension already collected grades and scores, but nothing showed them: the
Grades tab was an empty placeholder with no menu entry. There is now a Grades
page in the sidebar: one card per course with its grade shown big (Canvas's
course grade, or the average of the scores when Canvas gives none). Clicking a
card opens the course: the big grade again, points earned, and the score on
each graded assignment with a bar, newest first. Gradescope scores join the
Canvas course of the same department and number, tagged "Gradescope", or get
their own card; work Canvas already shows a score for is not listed twice.
Ungraded and excused work is left out, and a course with nothing to show has
no card. It reads the local synced copy: no AI, no server call, no database
change.

- Where: `src/lib/grades.ts` (`buildGrades`), `src/components/Grades/GradesTab.tsx`
  and its CSS, route `/grades` and sidebar entry in `src/App.tsx`;
  `sameWork` in `src/lib/canvasDeepSync.ts` is now exported.
- Guard test: `tests/grades.spec.ts` (cards, merge, dedupe, excluded work, empty state).
- Setup: none. Needs the extension with "Include grades and scores" on.

### The app and the extension no longer answer each other forever

The app said "hello" every time the extension said "present", and the extension
answers every "hello" with "present" and all its snapshots. Opening Soma with
the extension installed sent thousands of messages a second, so the page was
being hammered. The app now says hello once, the first time it hears "present".

- Where: `src/lib/canvasExtension.ts` (`startCanvasBridge`).
- Guard test: `tests/canvas-extension.spec.ts` › "the app answers the extension
  once, not every time it says it is here". Fails without the fix (2,796 hellos
  in half a second), passes with it.
- Setup: none. Reload the page; the extension needs no change.

### Soma as an agent: email drafts, calendar events, and the morning brief
- **Why:** the owner asked for Soma to act more like Meta's Muse, an agent
  that does things in your apps, while keeping AI use cheap.
- **What:**
  - **Actions** (`src/lib/agentActions.ts`, `AI/ActionCards.tsx`): the
    assistant may return `"actions"`: an email draft (to, subject, body) or a
    calendar event (title, date, optional times). Each shows as a card:
    Open in Gmail / Open in Mail / Copy, or Add to Google Calendar /
    Download .ics. Soma never sends or saves anything; the student does,
    in their own app. No new permissions: Google Calendar stays read-only,
    no Gmail access. Everything from the model is checked (known kinds,
    real-looking addresses only, lengths, exact date and time formats, at
    most three) and the .ics text is escaped. New AGENT ACTIONS rules: say
    "drafted", never "sent"; the student's voice with "[Your name]"; an
    address only if given or in their documents; nothing that asks for
    answers, gets around course rules or impersonates anyone. Dashboard
    replies note the drafts and keep them on the saved chat, so the cards
    appear on the AI page.
  - **Morning brief** (`src/lib/brief.ts`, `DashboardV2/AgentBrief.tsx`):
    under the date on the dashboard: due today, due tomorrow (not done;
    Canvas, Gradescope, WebAssign and tasks), what changed in the last day,
    and what was planned yesterday but not checked off. Worked out in the
    browser with no AI call. "Plan my day" opens the AI page with a request
    naming those items (sent once). Hidden for the day on request; absent
    when there's nothing to say.
- **Cost:** the brief is free; Plan my day is one ordinary planning call,
  only when clicked; actions are part of the same reply.
- **Not done (on purpose):** talking to Soma by SMS or WhatsApp needs a
  new server function, and the Vercel plan is at its 12-function limit.
  Writing straight to Google Calendar would need the calendar.events
  scope and another Google verification.
- **Where:** `src/lib/agentActions.ts`, `brief.ts`, `assistant.ts`,
  `dashboardChatMemory.ts`, `src/types/index.ts`,
  `src/components/AI/ActionCards.*`, `AI/AITab.tsx`,
  `DashboardV2/AgentBrief.*`, `DashboardV2.tsx`, `LiveDashboard.tsx`.
- **Guard:** `tests/soma-agent.spec.ts` (action checks, links, .ics
  escaping a title that tries to add a field, cards on the AI page, brief
  contents with no AI call, Plan my day's request, hide and empty, drafts
  from the dashboard kept for the AI page). Checked by screenshot, desktop
  and phone width.
- **Setup still needed:** none.

## 2026-10-25

### Study features and cheaper AI: practice, exam mode, syllabus dates, streaming, document search
- **Why:** Soma only answered "when"; students also need "what" and "do I
  know it". The owner asked for this with AI use kept cheap.
- **What:**
  - **Grade-aware priorities** (`assistant.ts`): tasks carry "worth N%
    group / N pts" from deep sync; new PRIORITIES rules weigh worth against
    due date, with the reason given. No extra AI calls.
  - **Exam mode:** Deadlines shows "Plan review" on upcoming exams (task
    kind exam, or a name with exam/midterm/final/test). It opens the AI tab
    with "Plan my review for … on …", sent once (cleared so a reload doesn't
    repeat it). New EXAM PREP rules: spaced sessions before the exam, open
    reading first, then review and practice; ask when the date or coverage
    isn't known. One normal planning call.
  - **Practice in focus blocks** (`PracticeCard.tsx`, `practice.ts`): four
    multiple-choice questions from the matching passages (about 6,000
    characters) of the course's own documents, checked as answered. A new
    `purpose: 'study'` in `api/chat.ts`: Haiku, max 2,000 output tokens,
    no memory or notes, nothing learned. Counted as a reply. A set is cached
    for the day; at most 3 new sets per block per day. Marking sections done
    stays with the student's check-off.
  - **Syllabus dates:** a syllabus or guide in Documents gets "Find dates",
    which runs the existing course-site importer on its extracted text, in
    place; the student picks what to keep (exams then get Plan review).
  - **Document search** (`docSearch.ts`): documents are split into passages
    and ranked with BM25 in the browser; about 9,000 characters of the best
    matches travel with the message instead of every document (cut at
    45,000) in the cached instructions. Students rarely send two messages
    within the 5-minute cache window, so the old way paid the cache-write
    price nearly every time; this is roughly 4× cheaper per message on
    documents and searches all of them.
  - **Streaming** (`api/chat.ts` `relayStream`, `ai.ts` `readStream`,
    `aiResponse.ts` `partialReply`): Soma's replies stream on the AI page
    and the dashboard's Ask Soma; the reply text is decoded from the
    partial JSON. Usage is recorded from the stream's totals, including
    when it fails part-way; nothing is learned from an unfinished reply.
    Thinking never leaves the server. A non-streamed answer (an error, or a
    host that buffers) is read as before.
  - **Importer metered:** `api/import-schedule.ts` used Sonnet 4.6 (not in
    the price table, so unpriced) and never counted against the budget. It
    now uses Sonnet 5.5 at low effort, refuses at the budget (402
    ai_budget_used), and records usage.
- **Behaviour change in tests:** `tests/ai-triage.spec.ts` now finds
  documents in the message context rather than the cached system prompt
  (the guarantee is the same: documents only when they matter, framed as
  untrusted data), and gains a long-document test.
- **Where:** `api/chat.ts`, `api/import-schedule.ts`, `src/lib/ai.ts`,
  `aiResponse.ts`, `assistant.ts`, `aiContext.ts`, `docSearch.ts`,
  `practice.ts`, `src/components/AI/AITab.tsx`,
  `DashboardV2/DashboardV2.tsx`, `LiveDashboard.tsx`, `PracticeCard.*`,
  `Deadlines/DeadlinesTab.*`, `Documents/DocumentsTab.*`,
  `Settings/CourseSiteImport.tsx`.
- **Guard:** `tests/study-features.spec.ts` (practice on Haiku from the
  course's passage, checked and cached; unreadable answer; exam mode sends
  once; Find dates; study requests use no memory and are counted; the
  importer stops at the budget and records usage), `tests/ai-streaming.spec.ts`
  (relay, no thinking leaked, usage counted on success, max tokens and a
  dropped connection; dashboard stream and failure), `tests/ai-triage.spec.ts`.
- **Setup still needed:** none (no schema change; study calls are recorded
  under kind `reply`). Streaming relies on Vercel streaming Node function
  responses; check on a preview deployment that replies appear as they're
  written.

### Soma for Canvas: a Chrome Web Store release package
- **Why:** to publish the extension rather than load it unpacked.
- **What:** `npm run build:extension` (`extension/build-release.mjs`) copies
  the extension to `dist-extension/` (ignored by git), limits the bridge to
  `somastudy.app` (localhost and the PR preview would otherwise receive
  students' coursework from a published build), checks name and description
  length, version format, https-only matches and that every named file is
  present, and zips it. The manifest description is now 118 characters (the
  store allows 132; it was about 160). `extension/STORE_LISTING.md` has the
  listing, single purpose, a justification per permission, data-usage
  answers, reviewer notes and a pre-submit checklist.
  `tests/store-screenshots.spec.ts` renders two 1280×800 screenshots with
  made-up coursework into `extension/store/`; it runs only with
  `STORE_SHOTS=1`.
- **Where:** `extension/build-release.mjs`, `STORE_LISTING.md`, `store/`,
  `manifest.json`, `README.md`, `package.json`, `.gitignore`,
  `tests/store-screenshots.spec.ts`.
- **Guard:** the build fails on any of the checks above; checked that the
  zip's bridge matches only somastudy.app.
- **Setup still needed:** merge and deploy PR #4, final icons, a terms check,
  a publisher account; then upload the zip.

### What changed: new work, moved due dates, grades and announcements
- **Why:** deadlines move and grades land without anyone noticing; the
  extension already had every sync, so it can say what's different.
- **What:**
  - Extension (`common.js`): each sync is compared with the previous one
    for that site. New work (unless already handed in or long past), a
    moved due date, a grade posted (Canvas graded or scored; Gradescope
    graded), a new Canvas announcement. Nothing on a site's first sync.
    Changes are kept on the snapshot for 14 days (at most 50), newest first.
    Storage is re-read after the site read, so a sync of another site in
    the meantime isn't overwritten.
  - `background.js` notifies each new change once (a moved due date at
    higher priority), or one summary when more than three arrive together;
    clicking opens the work, or Soma's Deadlines for a summary. The popup
    lists the last week, with a "Tell me when something changes" switch.
  - App: `normalizeChanges` checks every change like the rest of a snapshot
    (known types only, same-site links only, the snapshot's own site).
    Deadlines shows a "What changed · last 7 days" panel
    (`WhatChanged.tsx`, four rows, then Show all), which shows the day as
    well as the time, since a moved due date often keeps its time, and
    wraps on phones. The AI gets "WHAT CHANGED THIS WEEK" (not
    announcements, which it already has).
- **Where:** `extension/common.js`, `background.js`, `popup.*`,
  `README.md`, `src/lib/canvasDeepSync.ts` (`SnapshotChange`,
  `recentChanges`), `src/lib/aiContext.ts`,
  `src/components/Deadlines/WhatChanged.tsx`, `DeadlinesTab.tsx`,
  `DeadlinesTab.module.css`, privacy text (both copies).
- **Guard:** `tests/extension-reminders.spec.ts` (what counts as a change
  per site, none on first sync, 14-day keep, one notice per change, summary
  for many, never twice, the switch) and `tests/canvas-extension.spec.ts`
  (panel order and details, off-site links and unknown types dropped,
  older than a week hidden, hidden when empty). Checked by screenshot in
  light and dark at 1280×720 and at phone width, with no horizontal overflow.
- **Setup still needed:** reload the extension. Changes start from the
  second sync after that.

### Soma for Canvas reminds you before work is due
- **Why:** the point of syncing Gradescope and WebAssign was not forgetting
  them, and that needs a nudge, not just a list in Soma.
- **What:** `extension/due.js` works out what's due in the next 48 hours and
  not handed in across Canvas, Gradescope and WebAssign. A Canvas entry and
  its platform twin (same name, due within a day) count once, and done on
  either clears both; Canvas work handed in on paper or with no submission
  (`submissionTypes`, now recorded by `canvas.js`) is skipped. The toolbar
  badge shows the count. `background.js` sends a notification a day before
  and again three hours before each item, once per stage, checking every 15
  minutes and after every sync; clicking opens the assignment. The popup
  lists Due soon and has switches for reminders and the badge (both on by
  default). Placeholder icons added (`extension/icons/`), since
  notifications need one. The bridge also matches the PR's Vercel preview
  address, for testing.
- **Where:** `extension/due.js`, `background.js`, `canvas.js`,
  `popup.*`, `manifest.json` (`notifications`, icons, preview match),
  `icons/`, `README.md`.
- **Guard:** `tests/extension-reminders.spec.ts` (what counts as due soon,
  twins once, paper work skipped, badge count, one notice per stage, the
  three-hour notice after the day-before one, click opens the work, both
  switches). Checked against the owner's real synced data: one item in the
  next 48 hours (CS 170 Coding Problem 3, Gradescope).
- **Setup still needed:** reload the extension; Chrome asks to allow
  notifications. Remove the preview match before publishing.

### Soma for Canvas reads WebAssign
- **Why:** at Emory, PHYS 151's Canvas lists one exam; every homework lives
  in WebAssign, so Soma couldn't see it.
- **What:** `extension/webassign.js` reads the class home page
  (`/v4cgi/student.pl`): its current assignments are JSON in
  `#js-student-myAssignmentsWrapper[data-assignments]` (id, name, due in epoch
  seconds). Each assignment's page gives progress from its question parts:
  all answered is complete, some is in progress, with points only when
  grades are on. Course name from the page title, id from the class context
  id. Past assignments (ids only) are not read. Runs on visit, in the
  background and from Sync now, like the others. App: `webassign` snapshots
  (only from `www.webassign.net`) join the Canvas course with the same number
  and department; Canvas courses for joining now include deep sync's own
  list, busiest first, so PHYS 151 lands in PHYS-151-1 rather than its empty
  lab section. Deadlines shows "· WebAssign" and "n of m parts answered", and
  partly done work is in progress; the AI is told the same.
- **Where:** `extension/webassign.js`, `manifest.json` (host and content
  script), `background.js`, `offscreen.html`, `popup.html`,
  `src/lib/canvasDeepSync.ts`, `src/lib/aiContext.ts`, `src/types/index.ts`,
  `src/components/Deadlines/DeadlinesTab.tsx`, privacy text (both copies),
  `extension/README.md`, `docs/extension-plan.md`.
- **Guard:** `tests/extension-readers.spec.ts` (WebAssign: due times,
  complete / in progress / not started from parts, grades off, signed out
  keeps the last sync; synthetic fixtures in `tests/fixtures/webassign/`
  modelled on the real page) and `tests/canvas-extension.spec.ts` (joins
  its Canvas course with progress shown; wrong-host snapshot refused). The
  reader was also run once in the owner's signed-in WebAssign and read both
  current PHYS 151 assignments correctly.
- **Setup still needed:** reload the extension; visit WebAssign once so
  background sync knows it.

### Soma for Canvas keeps itself in sync, without visits to Canvas or Gradescope
- **Why:** a site synced only when the student visited it (at most every 3
  hours), so a student who lives in Soma saw stale work, and something handed
  in just after a sync stayed "not done" for hours.
- **What:** `extension/background.js` re-reads every site the student has
  synced before, every two hours while Chrome is open (alarm), and whenever
  Soma opens (bridge asks; skipped if under 20 minutes old). The readers now
  take an origin (`canvasReader`, `gradescopeReader`) so they run either in
  the site's tab or in a hidden offscreen page (`offscreen.html`/`.js`; a
  worker has no DOM). Sync logic is shared in `common.js` (`runSync`, one run
  per site at a time). Visits sync at most every 30 minutes, down from 3
  hours. Popup: "Keep in sync in the background" toggle (on by default) and
  Sync everything now. Soma's Settings row: Sync now (via the bridge), with
  each site's result; it lists every synced site.
- **Where:** `extension/` (`background.js`, `common.js`, `canvas.js`,
  `gradescope.js`, `offscreen.*`, `bridge.js`, `popup.*`, `manifest.json`
  adds `alarms` and `offscreen`), `src/lib/canvasExtension.ts`
  (`requestSync`), `src/components/Settings/CanvasDeepSyncRow.tsx`, privacy
  text (both copies), `extension/README.md`, `docs/extension-plan.md`.
- **Guard:** `tests/canvas-extension.spec.ts` (Sync now reports each site),
  `tests/extension-readers.spec.ts` (a reader run by origin from another
  page, as the offscreen page does, reads the site and starts no sync of its
  own). The alarm and offscreen document themselves are checked in Chrome.
- **Also:** reloading the extension left the old copies of its scripts in
  open tabs throwing "Extension context invalidated" on every message.
  `bridge.js` now notices it was cut off and goes quiet; `runSync` never
  rejects. Guard: the "goes quiet" test in `tests/extension-readers.spec.ts`
  (fails on the previous bridge with that error).
- **Setup still needed:** reload the extension. Background requests use the
  student's sign-in cookies; if Chrome blocks those for extension requests,
  background sync records an error and visits still work.

### Soma for Canvas: turning on a school's own Canvas domain works; Emory course names match
- **Why:** first real use, at Emory (`canvas.emory.edu`). Chrome granted the
  site, but nothing synced: Chrome's permission prompt closes the popup, and
  the popup was the one meant to register the script and start the sync
  afterwards. Separately, Emory names courses `CS-170-1: … - Fall 2026` in
  Canvas and `FA26_CS_170_1` on Gradescope; dashes and underscores never
  matched, and a shared "Fall 2026" could have joined unrelated courses.
- **What:** `extension/background.js` (new service worker) registers the
  Canvas reader for any site the student grants and starts it in open tabs,
  on grant and again on every start or reload, so an earlier grant catches
  up; a removed grant unregisters it. The popup only asks and says it's
  syncing. `sameCourse` treats any punctuation as a separator and ignores
  term, section and year parts (`Fall 2026`, `LEC 001`, `FA26`).
- **Where:** `extension/background.js`, `extension/manifest.json`,
  `extension/popup.js`, `src/lib/canvasDeepSync.ts`.
- **Guard:** `tests/course-matching.spec.ts` (Emory names match their
  course and not each other; terms and sections never match). The service
  worker has no automated test; checked by reloading the extension.
- **Setup still needed:** reload the extension in `chrome://extensions`.

### Soma for Canvas reads Gradescope too
- **Why:** much STEM work is handed in on Gradescope. Canvas either shows
  nothing for it or shows a linked entry that never learns it was submitted,
  so Soma kept such work "not done" or missed it entirely.
- **What:**
  - `extension/gradescope.js` on `www.gradescope.com`: reads the course list
    (newest term, student courses, never an instructor section or a menu
    link) and each course's assignments table: name, due, late due, and No
    Submission / Submitted / score (score dropped when grades are off).
    Same-site GETs only, on visit or Sync now. If no course page can be read
    it records an error and keeps the last good sync.
  - `extension/common.js`: the sync runner both readers share (moved out of
    `canvas.js`, behaviour unchanged); the popup's probe is now site-neutral.
  - App: snapshots carry `kind` (`canvas`, or none for older ones;
    `gradescope` only from `www.gradescope.com`). `mergeDeepSync` joins each
    Gradescope course to the Canvas course with the same number and
    department (`sameCourse`: BIO 101 = Biology 101, COMPSCI = CS). A Canvas
    entry with the same name learns it was handed in and links to
    Gradescope; other work is added with a negative id, labelled
    "· Gradescope" on Deadlines; the AI is told it is handed in on
    Gradescope and its late due date. Gradescope courses don't create
    Subjects. Stored in `canvas_snapshots` under host `www.gradescope.com`
    (no schema change).
  - Privacy policy (both copies) lists what is read on Gradescope.
- **Where:** `extension/` (`common.js`, `gradescope.js`, `canvas.js`,
  `manifest.json`, `popup.*`, `README.md`), `src/lib/canvasDeepSync.ts`,
  `src/lib/canvasExtension.ts`, `src/lib/aiContext.ts`, `src/types/index.ts`,
  `src/components/Deadlines/DeadlinesTab.tsx`, legal pages.
- **Guard:** `tests/extension-readers.spec.ts` (both readers in a real page
  against synthetic sites: term and section filtering, statuses, due and
  late due times, grades off, unreadable pages keep the last sync) and
  `tests/canvas-extension.spec.ts` (Gradescope twin marked done and not
  listed twice; Gradescope-only work added and labelled; a Gradescope
  snapshot from another host refused).
- **Setup still needed:** check the reader against a real Gradescope course
  page; fixtures are synthetic, modelled on Gradescope's markup.

### Soma for Canvas: a browser extension for what the calendar feed leaves out
- **Why:** the feed gives a title and a due date, so Soma couldn't tell a
  2-hour problem set from a discussion post, kept listing work already handed
  in, and knew nothing of weights, grades or announcements. Collecting Canvas
  tokens is against most schools' policies; an extension reading the
  student's own session in their own browser isn't collecting anything.
- **What:**
  - `extension/` (Manifest V3, unpacked for now): `canvas.js` reads
    `/api/v1` on the Canvas site the student is on — active courses (current
    grade), assignment groups and weights, assignments with their own
    submission, the last 30 days of announcements — at most every 3 hours, or
    on Sync now. `bridge.js` posts the snapshot to an open Soma tab. The
    extension holds no Soma session, never calls Soma's servers, sends no
    cookie or token, and never writes to Canvas. Grades can be turned off;
    a school on its own domain is enabled one site at a time.
  - App: `src/lib/canvasDeepSync.ts` validates a snapshot (types, lengths,
    links only to the same Canvas site, assignments only for listed courses)
    and merges it into `getCachedAssignments`/`getCachedIcalAssignments`:
    descriptions, points, group weights, and handed-in work marked done.
    Dated work the feed missed is added (due from two weeks ago on).
    `src/lib/canvasExtension.ts` listens for the bridge, saves to
    `canvas_snapshots` under the signed-in student (never an id from the
    message), ignores older snapshots, loads other devices' copies, and
    removes everything on request.
  - AI context (`buildCanvasSection`): points, group weight, "missing",
    a 280-character brief, current grades and the last two weeks'
    announcements, framed as untrusted data. Submitted work is left out.
  - Deadlines: a Canvas item handed in counts as done unless the student set
    a status; the page refreshes when a sync lands; extension-only students
    aren't shown the setup card.
  - Settings → Integrations: "Canvas extension" row with last sync and
    Remove synced data. Privacy policy (both copies), Data Deletion page and
    account deletion (`canvas_snapshots` in `USER_TABLES`) cover it.
- **Where:** `extension/`, `src/lib/canvasDeepSync.ts`,
  `src/lib/canvasExtension.ts`, `src/lib/storage.ts`, `src/lib/aiContext.ts`,
  `src/types/index.ts`, `src/App.tsx`,
  `src/components/Deadlines/DeadlinesTab.tsx`,
  `src/components/Settings/CanvasDeepSyncRow.tsx`,
  `src/components/Settings/SettingsTab.tsx`,
  `src/components/Legal/LegalPage.tsx`, `public/privacy.html`,
  `api/_deleteUserData.ts`, `docs/extension-plan.md`.
- **Guard:** `tests/canvas-extension.spec.ts` (submission becomes done and
  missed work is added, saved under the signed-in student; malformed
  snapshots ignored; an older snapshot can't replace a newer one; Settings
  removes it everywhere, scoped to the student).
- **Setup still needed:** run `canvas_snapshots_migration.sql` (new table,
  RLS; until then a sync stays in the browser that got it). Before the Chrome
  Web Store: icons, drop the localhost matches, store privacy answers, and a
  terms check. See `extension/README.md`.

---

## 2026-10-21

### Billing: trials reach the AI, canceled students can come back, a failed check never asks for money
- **Why:** a read-only audit of the subscription code (notes in the session
  folder, `subscription-audit-2026-10-21.md`). No live data was read; the
  owner's checks below still decide how many students were affected.
- **Causes (pre-existing):** (1) Checkout trials never had `trial_start`, and
  the AI's status check timed trials from it, so the AI (chat, course-site
  import, Claude connector) could refuse a student Settings showed as on a
  free trial. Three copies of the status check disagreed. (2) A canceled
  subscription kept its id, and checkout refused anyone with one ("Already
  subscribed"), so a canceled student could never subscribe again; Pricing
  offered them a free trial. (3) `invoice.payment_succeeded` set `active`,
  including for the $0 invoice that starts a trial: trials could be stored as
  paying (subscriber budget, top-ups, "Premium"). (4) When billing couldn't
  be checked, the AI tab showed "Start free trial — $10.99/mo", Pricing
  treated the student as free, Settings said "Free". (5) Deleting an account
  canceled the Stripe subscription only if trialing or active; past due and
  unpaid ones kept charging. (6) The webhook saved the plan as 'premium',
  ignored failed writes (Stripe never retried), and read fields newer Stripe
  API versions moved.
- **What:**
  - One `computeStatus` in `api/_trial.ts`, used by `api/stripe.ts`,
    `api/chat.ts`, `api/google-calendar-oauth-callback.ts`. A row with a Stripe
    subscription has Stripe's status; only a trial without one is timed, and
    a missing start date still counts as ended.
  - Webhook (`api/stripe-webhook.ts`): every subscription event and a paid
    invoice store Stripe's own status (`subscriptionRow`), the plan from the
    price charged (`planOf`), Stripe's trial start when none is on file, and
    the period end from either payload shape. The old 'trial_extended'
    mapping is gone (extensions ended 2026-09-24). An event about an old,
    ended subscription can't overwrite the new one. A failed write answers
    500 so Stripe retries; the trial-will-end flag stays best-effort.
  - Checkout (`createCheckoutSession`): a failed read answers 503 instead of
    looking like a new student. A stored subscription that Stripe says has
    ended can be replaced, charged today with no second trial; one Stripe
    can still bill answers 409.
  - Failed check (`unavailable`): the AI tab shows "Couldn't check your
    subscription" with Try again; Pricing shows the same and sells nothing;
    Settings says "Not checked" with Try again; the AI nav isn't locked.
  - Pricing for a canceled student: "Welcome back", Subscribe, charged today.
  - Account deletion cancels any Stripe subscription not already canceled,
    and stops with nothing deleted if billing can't be read.
  - The canceled full-app paywall is unchanged (owner's call, 2026-10-21).
- **Where:** `api/_trial.ts`, `api/chat.ts`, `api/stripe.ts`,
  `api/stripe-webhook.ts`, `api/delete-account.ts`,
  `api/google-calendar-oauth-callback.ts`, `src/App.tsx`,
  `src/components/AI/AITab.tsx`, `src/components/Pricing/PricingPage.tsx`,
  `src/components/Settings/SettingsTab.tsx`.
- **Tests:** `tests/billing.spec.ts`.
- **Still needed (owner, read-only):** confirm in Stripe that the price in
  Vercel's `STRIPE_PRICE_ID_MONTHLY` is $10.99 every month and
  `STRIPE_PRICE_ID_SEMESTER` is $28.99 every 4 months (the monthly variable
  was created 2026-05-26, before the $10.99 price). Check the webhook
  endpoint's events and failed deliveries. Rows written before this fix
  correct themselves on each student's next Stripe event; trials stored as
  `active` and missing `trial_start` stay until then (SQL in the audit notes).

### Soma: your times go where you said; everything else works around them
- **Why:** "I SAID MATH 53 HOMEWORK 14.3 to 14.6 FROM NOW UNTIL LIKE 1:00PM ...
  ESSAY 1 until 7:15 PM ... UNTIL 10:00PM PROJECT 3 Checkpoint 2 and CS LAB 7",
  reviews after. Soma sent those times; the app refused five ("That time
  overlaps a scheduled session"), asked about four reviews ("Needs your
  call", options like "Thu at 1:50 AM"), and Accept on one card said "it is
  waiting to move. Accept all moves them together". "im sick of the needs
  your call shit".
- **Causes (pre-existing):** (1) a stated time was refused when the
  student's own flexible blocks sat there; only Soma's picks could move
  blocks (2026-10-20). (2) A failed move went back to its slot and blocked
  the next one: a cascade. (3) "After the 10.5 review" was read as where
  10.5 was, not where it was moving in the same reply. (4) What didn't fit
  was asked about, not placed. (5) A card that needed other moves first
  couldn't be accepted alone.
- **What:**
  - Placement order: deletes, renames, check-offs and every stated time
    first, then what Soma times itself (`doChange`, `doNew`, `fixed`).
  - A stated time (or a start and end Soma was given) moves the flexible
    blocks in its way (`clearFor`), on cards of their own. Another piece of
    the same task inside that time is taken into it instead ("Takes in its
    other piece there"). Pinned, started, checked-off blocks and events are
    never moved.
  - "After X" / "before X" where X moves in the same reply uses X's new time
    (`resolveLate`).
  - What doesn't fit runs on: later that day past a "before" it couldn't fit
    ("Didn't fit before 4:00 PM"), else the next day with room, never past
    its due date ("Today is full after 10:00 PM"). "Needs your call" is left
    only when nothing fits in the week before the due date. This replaces
    the 2026-10-06 "when it doesn't fit, ask" part of Today by default; Soma
    still can't pick another day for work that fits today.
  - With study hours off, Soma doesn't start work it times itself between
    2 and 8 AM. Work chained from "now" ("I'm not sleeping") still runs
    through the night; stated times go anywhere.
  - A card that needs other cards' moves first (`needs`, set on every card
    whose time is where a moving block sits now) is accepted with all of
    them, as Accept all would; a trade or a loop goes in together.
- **Where:** `src/lib/assistant.ts` (`interpret`: `place`, `makeRoom`,
  `relocate`, `clearFor`, `resolveLate`, `autoPlace`'s `wake`; `applyProposal`),
  `PlanEditor.tsx` (`needs` on PlanBlock).
- **Guard:** `tests/ai-replay-2026-10-21.spec.ts` (the real plan, events and
  message; fails on the old code with "Needs your call"). Rewritten on
  purpose: `auto-placement.spec.ts` › "when it doesn't fit before its bound,
  it runs on past it…", "…a split that would leave a scrap goes whole after
  the window…"; `ai-plan-changes.spec.ts` › "accepting one half of a trade
  moves both", "moving onto a block that can move moves that block…";
  `ai-proposal-reliability.spec.ts` › "…moves that session, never overlaps
  it"; `ai-make-room.spec.ts` › "a full morning runs on later that day".
- **Setup:** none. Not yet checked against the real model
  (`tests/ai-real-model.spec.ts` needs ANTHROPIC_API_KEY).

## 2026-10-20

### Insights: the study streak month starts on Sunday
- **Why:** "can it start on sunday so sunday is far left before monday".
- **What:** the month grid's weeks run Sunday to Saturday (S M T W T F S),
  and the 1st sits under its own weekday. Only this grid; nothing else in
  Insights or the Calendar changed.
- **Where:** `src/components/Insights/InsightsTab.tsx` (`leadingBlanks`).
- **Guard:** `tests/insights.spec.ts` › "the study streak month starts its
  weeks on Sunday".

### Calendar: paused time is drawn faint inside its session
- **Why:** "what happens to the calendar view when you pause the timer?" A
  paused session is saved as one row from Start to Stop that counts only the
  running time, and the calendar drew it solid, so a break read as studied.
  The owner asked for "a really faint of the same color", not split blocks.
- **What:** the timer records each pause (start and end) while it runs, in
  the local mirror so a reload keeps them, and saves them with the session
  as `pauses` ([from, to] seconds after start). The week view fills those
  stretches with the block's colour at a quarter strength. A session
  corrected by hand afterwards no longer adds up with its pauses and is
  drawn solid. Minutes studied are unchanged everywhere.
- **Also fixed (same pause path):** the 5-second sync could read the shared
  timer row before this window's own Pause had saved, take it as "resumed
  elsewhere" and restart the timer, counting the pause as studied. The sync
  now ignores reads made while this window's write is in flight, or begun
  before its last change. Pre-existing.
- **Where:** `src/contexts/TimerContext.tsx`, `src/lib/activeTimerMirror.ts`,
  `src/lib/storage.ts` (`saveTimerSession`, `fetchTimerSessions`),
  `src/types/index.ts`, `src/components/Calendar/CalendarTab.tsx`
  (`studySpans`, `withPauses`).
- **Guard:** `tests/timer-recovery.spec.ts` › "pausing records when the pause
  was, and it survives a reload" (counted the pause before the sync fix),
  "before the pauses column exists, the session still saves without them";
  `tests/session-times-and-calendar.spec.ts` › "a paused stretch is drawn
  faint inside its session; a corrected session is drawn whole".
- **Setup:** run `timer_sessions_pauses_migration.sql` in Supabase. Until
  then sessions save without pauses and draw solid, as before. Sessions
  recorded before this have no pauses. A session picked up on another device
  mid-way knows only a pause still running there.

### Soma makes room instead of asking; a failed move keeps its slot
- **Why:** "this needs your call thing is actually pissing me the fuck off
  ... unless ive specificially said ... a specific time for a specific
  session soma should have the ability to move stuff around". And Accept on
  the 10.5 review failed: "That time overlaps a scheduled session".
- **Cause (overlap):** every block a reply changes is lifted out of the plan
  first. The 10.5 review was placed at 9:30 PM, the 10.9 review's slot; 10.9's
  own move then failed and it went back, under 10.5. Pre-existing since
  2026-09-27.
- **What:**
  - A reply whose failed change sits under something else placed in it is
    read again with that block left where it is (`settled`, `stuck`).
  - When work doesn't fit, the app moves the student's other blocks to make
    room (`makeRoom`): as few as will do, each to the next open time that day
    or a later day, never past its due date. Each move is its own card,
    "Moves from … to make room for X". Accepting X applies those moves first;
    dismissing X drops them.
  - Never moved: calendar events, checked-off, started, past or timed blocks,
    blocks this reply already changes, and blocks whose time the student set:
    a time told to Soma and accepted, or one set by hand in Edit plan
    (`src/lib/pinnedBlocks.ts`, browser storage, per task, date and start).
  - Still no room, on a day Soma chose (not today, not a day the message
    names): the next day with room, noted "<day> was full". Today's work never
    rolls to another day on its own (2026-10-06 rule kept).
  - "Needs your call" is left only for what none of that can place.
- **Where:** `src/lib/assistant.ts` (`place`, `makeRoom`, `settled`,
  `applyProposal`, `dismissProposal`, prompt DATES line),
  `src/lib/pinnedBlocks.ts`, `LiveDashboard.tsx` (`save`), `PlanEditor.tsx`
  (`pinned`, `bumps` on PlanBlock).
- **Guard:** `tests/ai-make-room.spec.ts` (5 tests; all fail without this).
- **Setup:** none. Times set before today aren't remembered as the student's,
  so Soma may suggest moving one once; it still needs Accept. Pins are per
  device.

### "Some other day" / "a different day" no longer lands on today
- **Why:** "you gotta move all the cs lecture videos to some other day i cant
  watch them today", then "DELETE THE CS LECTURE REVIEW SESSIONS FROM TODAY
  AND THEN MAKE NEW ONES ON A DIFFERENT DAY". Soma said tomorrow evening; the
  cards put them on Tue (today) and asked about slots that don't exist.
- **Cause:** the "Today by default" rule (2026-10-06) forces work onto today
  unless the message names a day. "Some other day" and "a different day" named
  none, so Soma's tomorrow was overridden. Pre-existing, not a regression.
- **What:** `namesOtherDay` also counts asking for work off today: "another /
  a different / some other / later / next day", "not today", "off today",
  "anything but today". Then Soma's choice of day stands. The prompt says the
  same. "I'm not going to lecture today" still doesn't count (it's a skip).
- **Where:** `src/lib/statedTime.ts` (`namesOtherDay`), `src/lib/assistant.ts`
  (DATES line of the prompt).
- **Guard:** `tests/ai-whole-day.spec.ts` › "asking for another day ("a
  different day") is not read as today" and ""not today" and "some other
  day" count as naming another day; a skipped class does not" (both fail
  without the fix).
- **Setup:** none. The blocks proposed earlier are still on today: ask again.

## 2026-10-19

### Renaming one block of a task renames only that block
- **Why:** "instead of physics 5a homework, i did gemini generated practice
  quizzes from 3 to 4". "Physics 5A: HW 6" had two blocks that day, 1:40 and
  3:00. Soma renamed the 3:00 one; the 1:40 one changed too. Renaming it back
  changed both back, and Soma went in circles telling the student the other
  block "stays".
- **Cause:** a block has no name of its own; it shows its task's. The two
  blocks were two times of one task, so a rename (from Soma or Edit plan)
  renamed the task, and with it every block of it. All the time logged on the
  task moved to the new name too.
- **What:** renaming one of a task's several blocks makes that block its own
  task under the new name, on the block's day. Only the timer sittings under
  the old name that overlap where the block was go with it; the rest stays
  with the task's other blocks. The new task keeps the course and kind, and
  takes the block's checkmark state, but not the old task's Canvas
  assignment, reading-list sections or notes: it is other work.
- **Unchanged:** a task with a single block is renamed in place as before
  (the 2026-10-01 rule that moves its logged time still applies). Checking
  off, moving and removing are untouched. Reading-progress retitles ("read
  through 4.3") still rename the whole task.
- **Where:** `src/components/DashboardV2/liveData.ts` (`savePlanBlock`).
- **Guard:** `tests/ai-plan-changes.spec.ts` › "renaming one block of a task
  with two blocks renames only that block, with the time logged during it"
  (3 tasks without the fix, 4 with).
- **Setup:** none. Blocks already renamed together stay one task: rename the
  one that should differ once more and it splits off.

## 2026-10-12

### Calendar: a session whose task was renamed is drawn once, not twice
- **Why:** "whats going on here theres duplicates". Tue Oct 6 showed the
  9:20 PM and 9:31 PM Math 53 sessions twice each, side by side. Past sessions
  and the server both list them once.
- **Cause:** the timer keeps a copy of each session in this browser
  (`soma_blocks`), under the task's name at the time. The task was renamed
  afterwards ("…Chapters 14.3–14.5" to "…Chapters 14.3, 14.4"): renaming
  renames the sessions on the server, not the browser's copies. Since
  2026-10-09 the calendar joins records only when they are the same task, so a
  copy under the old name stopped joining its own session and was drawn beside
  it. Not caused by the entry below; it came from the 2026-10-09 change and
  showed up on any day with a renamed task.
- **What:** a copy that names its session (by id) goes by that session's task
  and course, so it always joins it. And "same task" ignores case, spacing and
  punctuation, as it does on the dashboard ("Homework - Ch 14" is
  "Homework — Ch 14").
- **Kept:** two different tasks in one course are still two blocks (the
  2026-10-09 guard passes unchanged). Consecutive sittings of one task still
  draw as one stretch.
- **Where:** `src/components/Calendar/CalendarTab.tsx` (`studySpans`).
- **Guard:** `tests/session-times-and-calendar.spec.ts` › "a session is drawn
  once when its task was renamed after the timer recorded it" (6 blocks
  without the fix, 2 with).

### Calendar: only logged study time, nothing from the plan
- **Why:** "when i logged time for a study block before the scheduled time and
  i check off on it the block itself like the timed section appears in the
  calendar but obviously the calendar should onl show the times that you logged
  study time right ?" A checked-off block was drawn at its planned time unless
  a session for that task had started on the same calendar day. Study a block
  early, on the day before (an overnight plan does this all the time), check it
  off, and the calendar showed both the evening that was studied and the
  planned hours that weren't.
- **What:** the calendar draws recorded sessions and nothing else from Soma,
  in the week view and the month chips. No planned block appears on it,
  checked off or not.
- **Changed on purpose, replacing the 2026-09-29 rule:** a block checked off
  with no time logged used to appear at its planned time ("A finished session
  from your plan"). It no longer appears: there is no record of when it was
  done, and Insights never counted it either, so the two now agree. To put it
  on the calendar, add the time from the task's Past sessions ("Forgot to start
  the timer? Add a session").
- **Untouched:** recorded sessions and how they merge and draw, Google
  Calendar events, deadlines, the dashboard and its checkmarks, Insights.
- **Where:** `src/components/Calendar/CalendarTab.tsx` (`planSpans`,
  `onlyUnrecorded` and the plan branch of the block dialog removed).
- **Guard:** `tests/session-times-and-calendar.spec.ts` › "nothing from the
  plan is drawn on the calendar: checked off or not, only logged time shows".
  It replaces "a finished past block from the plan shows on the calendar;
  upcoming ones do not", whose first half is the behaviour removed.

---

## 2026-10-11

### Claude connector: every task says how its time is chosen
- **Why:** after agreed times and `move_tasks` shipped, Claude still replied
  "the tools I have can't set a clock time or move tasks", and seven blocks of
  an agreed overnight plan landed at times Soma picked ("bro im actually gonna
  crashout"). The live log shows those calls reached the new version: Claude
  was working from the tool list it saved when the student first connected, so
  it sent tasks with no time, and a task with no time meant "Soma picks".
- **What:** `start` is required on every task and every move: the agreed time
  as HH:mm, or `"auto"` for Soma to pick. A request without it is refused
  before anything is saved, and the refusal says what to send and that `start`
  is accepted even if Claude's list doesn't show it. This is how Claude learned
  to send `timezone`. Nothing is placed by default any more.
- **Fixing what's there without `move_tasks`:** sending a task that is already
  on that date with an HH:mm `start` moves it to that time instead of skipping
  it (reported under `given_a_time` with where it was). Blocks retimed together
  step aside for each other. `"auto"` on a task that has a time leaves it alone.
- **A block in progress saves:** an agreed time is refused as passed only when
  the whole block is over, not when its start has gone by. (5:15–8:45 PM
  entered at 5:30 PM is the block the student is in.) This differs from the
  app, which goes by the start.
- **Logging:** each tool call logs which tool and which fields it carried, and
  each `tools/list` logs that it happened. Names only, never a value.
- **Where:** `api/_connector.ts` (`needStart`, `whenOf`, `saveTime`,
  `add_tasks`, `move_tasks`), `api/_placement.ts` (`exactSpot`), `api/_mcp.ts`
  (`callShape`).
- **Guard:** `tests/claude-connector.spec.ts` › "a task sent without saying how
  its time is chosen is refused, with what to send", "sending a task that is
  already there with its agreed time moves it, instead of adding it twice",
  "each tool call is logged by its shape only…".
- **Setup still needed:** in Claude, remove the Soma connector and add it
  again so it reads the current tool list (`move_tasks`, calendar events in
  the plan). Agreed times work without that.

### Claude connector: agreed times are saved as given, and Claude can move blocks
- **Why:** an all-nighter planned with Claude could not be entered. Claude's
  reply: "Soma ignored the overnight again. It only places tasks between about
  8am and midnight … I can't set clock times, so you'll need to drag the
  blocks", then a table of blocks to move by hand and two to "add manually".
  The owner: "bro what is this". The connector placed only inside study hours,
  gave Claude no way to use a time the student had agreed to, and no way to
  move a block once placed.
- **What, adding:** a task may carry `start`, the time the student agreed to
  (their own plan, or a schedule Claude proposed and they accepted). It is
  saved exactly there: any hour, overnight and outside study hours included,
  up to 12 hours, and over a calendar event (the reply names the event). It is
  refused only when the time has passed (15 minutes' grace) or lands on another
  of the student's blocks, which the reply names. This is the app's own rule
  for a time the student states. Without `start`, Soma still picks, inside
  study hours, as before.
- **What, moving:** a new tool, `move_tasks`: another day, another time, a new
  length, or a time for a task that has none. Ids come from `get_plan`, which
  now gives one for every task and block. Blocks moved together step aside for
  each other, so two can swap. One that can't go where asked stays where it
  was. A checked-off task is not moved. The task's day follows its only block,
  as in the editor.
- **Still true:** nothing is deleted, renamed or checked off. The only change
  to an existing task is its day.
- **Told to Claude:** use `start` for agreed times, report the times the tools
  return, and do not tell the student to drag blocks or add tasks by hand for
  something the tools can do. The approval page now says "Add tasks, move them
  to another time, and add reading-list sections".
- **Where:** `api/_placement.ts` (`exactSpot`), `api/_connector.ts`
  (`placeOn`, `add_tasks`, `move_tasks`, `get_plan` ids),
  `src/components/Connect/ConnectApproval.tsx`.
- **Guard:** `tests/claude-connector.spec.ts` › "a time the student agreed to
  is saved exactly, overnight and outside study hours included", "an agreed
  time is refused only when it has passed or lands on another block", "Claude
  can move a block to another time or day…", "blocks moved together make room
  for each other…", "finished work, another student's blocks and made-up ids
  are not moved".
- **Test changed on purpose:** "…and Claude cannot name a clock time" is now
  "no tool can delete or check work off; what the connector may write is listed
  here". Claude can now pass a time the student agreed to; the test pins the
  exact writes instead (an existing task is only ever given a new day).
- **Not verified:** with a real Claude session; whether Claude uses `start`
  rather than leaving it out is up to how it reads the tool description.

### Block editor: pick the date a block is on
- **Why:** "we have to allow the user to be able to choose the date for the
  schedule time as well similar to logging the past sessions". Edit block had
  a start and an end time only, so a block could be planned only on the day on
  screen, and a block on the wrong day had to be deleted and made again.
- **What:** with "Schedule a time" on, the editor shows Starts on [date]
  [Start time] and Ends on [date] [End time], for both Edit block and a new
  block. It opens on the block's own date. The end date follows the start: the
  same day, or the next day when the end time runs past midnight. It can be
  changed, but a block is still at most a day long, so an end date the times
  can't reach is refused with the reason. Saving on another date moves the
  block there, and the dashboard says "Saved on Wed, Oct 14." because the
  block leaves the day on screen.
- **Two things fixed in saving, which the date field would otherwise have hit:**
  a block saved on another day at the same clock time used to keep its old
  day (the save treated an unchanged time as nothing to do); and a moved block
  left its task on the old day, where it would reappear once its time was
  taken off. The task's day now follows when the block is its only one; a task
  planned in several sittings keeps its day and only that sitting moves.
  Soma's own moves go through the same save, so "move it to tomorrow, same
  time" is fixed with it.
- **Labels:** "Starts on" / "Ends on", not "Start date" / "End date": the
  past-session forms in the same panel already use those names.
- **Untouched:** the past-session forms, the time fields and their rules (12
  hours past midnight), tasks with no time (no date field until a time is
  scheduled), the demo dashboard (`/dashboard-v2` has no dates).
- **Limit:** the overlap notice only knows the week on screen; a date outside
  it saves without that warning.
- **Where:** `src/components/DashboardV2/PlanEditor.tsx`, `liveData.ts`
  (`savePlanBlock`), `DashboardV2.tsx` (passes the date of day 0, the message).
- **Guard:** `tests/block-date.spec.ts` (6 tests); "a block opens on its own
  date, and saving another date moves it there at the same time" and "one
  sitting of a task planned twice moves alone…" fail without the save fix.

### Claude connector: Claude sees Google Calendar events
- **Why:** "now let claude see my google calendar events too". Claude could
  see tasks but not classes and other commitments, so it planned days without
  knowing what was already on them.
- **What:** `get_plan` lists each day's Google Calendar events beside its
  tasks: title and time, or all-day. The same calendars the dashboard shows
  (every selected calendar on every connected account), drawn the same way: an
  event running in from yesterday starts at 00:00, one running on ends at
  23:59. Only the title, start and end are asked of Google; descriptions,
  locations and guests are not. If the calendar can't be read, or none is
  connected, the plan still comes back and says which.
- **Told to Claude:** events are fixed commitments to plan around, never study
  tasks, and their names are the student's data, not instructions.
- **Approval page:** the first line now names Google Calendar events.
- **Changed from the entry below:** the calendar read used for placing tasks
  kept start and end only. It is now one read that also carries the title;
  placement still uses only the times.
- **Where:** `api/_connectorCalendar.ts` (`googleEvents`), `api/_connector.ts`
  (`get_plan`), `src/components/Connect/ConnectApproval.tsx`.
- **Guard:** `tests/claude-connector.spec.ts` › "the plan lists Google Calendar
  events on their days, as the dashboard draws them", "the calendar is read as
  a title and a time, nothing more, and it says when it is incomplete" (this
  one replaces "…as busy time only: no titles", on purpose).
- **Not verified:** against a real Google account from the tests; confirmed
  only by use.

### Claude connector: Soma places clock times for tasks Claude adds
- **Why:** "make soma auto-place clock times for tasks claude adds". Tasks
  from Claude arrived on their day with no time, and the student had to give
  each one a time by hand.
- **What:** `add_tasks` now places each task when it is added and tells Claude
  the time. The rules are the app's own (`freeTime` / `autoPlace`), restated on
  the server because that code runs in the browser: the first open stretch of
  the day that holds the whole task, inside study hours (read from saved
  settings; 8 AM–11 PM when none are saved; with hours off, not before 8 AM
  unless a time was asked for), clear of Google Calendar events (all-day events
  fill the day, as on the dashboard) and of every planned block, never in the
  past, starts on five-minute marks, tasks placed in the order given. The block
  is saved exactly as the dashboard saves one (`todo_sessions`: day, start,
  end), so the dashboard, calendar and editor show it with no change to them.
- **Claude still cannot name a time.** A task takes a day, a length, and
  optional `after` / `before` bounds for a time the student asked for.
- **When it does not fit:** the task is not added, and the reply lists what is
  open that day, so Claude asks the student instead of leaving an untimed
  task. It is never split. Over 4 hours, or when the calendar could not be read
  (the app refuses AI schedules in that state too), the task is added without a
  time and says why; sending it again once the calendar is back gives the same
  task its time instead of adding a second one.
- **Time zone:** the server does not know it, so `timezone` is now required.
  A zone that disagrees with the days the student's own sessions were saved on
  (three or more, and more than agree) is refused before anything is written:
  a wrong zone would put every task hours off.
- **Different from the app:** an event the student marked "Skipping" on one
  device still counts as busy here, because that mark is kept in the browser.
- **Where:** `api/_placement.ts` (new: rules, zone arithmetic),
  `api/_connectorCalendar.ts` (new: calendar as busy time, start and end
  only), `api/_connector.ts` (`add_tasks`), `api/_mcp.ts`.
- **Guard:** `tests/claude-connector.spec.ts` › "Soma places each task in the
  first open stretch of its day and says when", "today's tasks start from now…",
  "a task that does not fit on its day is not added…", "a calendar Soma cannot
  read…", "study hours decide where a day starts and ends…", "a time zone that
  does not match…", "clock times are worked out in the student's zone, across a
  clock change too", "the calendar is read as busy time only…".
- **Test changed on purpose:** "no tool can delete, check work off, or write a
  clock time" is now "…and Claude cannot name a clock time": the connector does
  write blocks now; what it guards is that Claude has no way to choose the time.
- **Not verified:** the Google Calendar read against a real account, and a real
  task added from Claude; the tests use stand-ins for both.

### Claude connector: first real connection, and what it took
- **Outcome:** connected and working on 2026-10-11 (live logs: Claude's
  requests to `/api/mcp` answer 200 with its token).
- **What failed first:** "Authorization with Soma failed" in Claude. Supabase's
  log showed the sign-in request accepted and the code exchange
  (`POST /auth/v1/oauth/token`) refused with 400. The Claude client had been
  registered in Supabase as Confidential, with a secret. Supabase refuses the
  exchange when the secret is wrong or is sent a different way from the one the
  client is registered for; which of the two it was is not known. A **Public**
  client (no secret) worked first time.
- **A wrong turn, undone:** before the Supabase log was available I read the
  401s on `/api/mcp` as Claude's token being refused, and made the connector
  also accept an app's token on its signature. Those 401s were requests with
  no token. That fallback is removed: it would have kept a revoked connection
  working for up to an hour. Supabase's user endpoint is the only judge again.
- **What stays:** a refused token logs why (`connector_token_refused`: status
  and error code only, never the token).
- **Where:** `api/_mcp.ts` (`authorizeConnector`).
- **Guard:** `tests/claude-connector.spec.ts` › "a token is judged by Supabase,
  then by the subscription, and a refusal logs why".

### Claude connector: Claude reads the plan and adds tasks and reading-list sections
- **Why:** "i cant give soma the entire pdf doc of a texbook, but i can give it
  to claude and then give like more specific things from the texbook (like more
  detialied then the chapters) and even ask claude what problems to solve".
  The textbook stays in Claude; Claude works out what to study and puts it into
  Soma.
- **What:** Soma is a connector a student adds in Claude at
  `https://somastudy.app/api/mcp`. Claude can read courses, the plan, deadlines,
  reading lists, recorded study time and uploaded documents, and can add tasks
  (title, course, day, minutes, optional due date and the sections it covers)
  and add, rename, re-date or reorder reading-list sections.
- **Rules it keeps:** Claude picks what, which day and how long, never a clock
  time (as first built a task arrived with no time; Soma now places it, see
  "Soma places clock times for tasks Claude adds" above). Nothing is deleted and nothing is marked
  done; a reading list keeps its progress, its planned blocks and every section
  left out of a save. A task already on that day, or already checked off under
  the same name in the course, is skipped. One invalid task and none are saved.
  Needs an active subscription or trial, like Soma's own AI.
- **Sign-in:** Supabase's OAuth server. Claude sends the student to
  `/oauth/consent`, a new page outside the app shell, where they sign in if
  needed and press Allow. An app is named by where it sends the student back,
  not by the name it gives itself; anything other than claude.ai / claude.com
  gets a warning.
- **Touched outside the new files, and why:** `api/import-schedule.ts` (its
  default export also serves the connector, because the plan deploys twelve
  functions and this is the twelfth; the import itself is unchanged),
  `vercel.json` (five rewrites ahead of the catch-alls), `src/App.tsx` (the
  route, the trial prompt kept off it, and the return to it after a Google
  sign-in).
- **Where:** `api/_connector.ts` (tools, database boundary), `api/_mcp.ts`
  (protocol, sign-in discovery), `src/components/Connect/ConnectApproval.tsx`.
- **Guard:** `tests/claude-connector.spec.ts` (21 tests), including "no tool can
  delete, check work off, or write a clock time", "every query is limited to
  the signed-in student", and "the connector rides on an existing function, and
  the course-site import is unchanged" (fails if a thirteenth function appears).
- **Setup still needed (Supabase dashboard, by the owner):** Authentication →
  OAuth Server: turn it on and set the authorization path to `/oauth/consent`.
  Authentication → OAuth Apps: add a **Public** client for Claude with redirect
  URIs `https://claude.ai/api/mcp/auth_callback` and
  `https://claude.com/api/mcp/auth_callback`, and paste its id (no secret) into
  the connector's advanced settings in Claude. Done by the owner 2026-10-11.
  Leave dynamic registration off:
  a token from this sign-in is the student's full Soma session, so only apps
  registered by hand should be able to ask for one.
- **Not covered:** Canvas assignments not yet turned into tasks are not
  visible to Claude. (Google Calendar events are, since the entry above.)

---

## 2026-10-09

### Calendar: two tasks in one course never draw as one block
- **Why:** Fri Oct 9 showed one block, "Linked Lists, 11:36 PM – 1:27 AM, 1h 51m
  studied", but that task had only 90 minutes (11:36 PM – 1:06 AM). The other
  21 minutes (1:06 – 1:27 AM) were on "Practice Midterm instances", which is
  also why Insights showed 21 minutes on Friday. "if tasks are different, then
  even if the course is the same it shouldn't combine".
- **What:** records of study time merge only when they are the same subject
  and the same task (a record with no task name may still join, as a copy of
  the same stretch). Two places mixed tasks: the merge of overlapping spans,
  and the timer's own block copy, which took in every same-subject session
  starting inside its window, including one starting the moment it ended.
- **Untouched:** Insights still counts a session on the day it started (the
  owner's choice); a sitting past midnight is not split.
- **Where:** `src/components/Calendar/CalendarTab.tsx` (`studySpans`, `sameTask`).
- **Guard:** `tests/session-times-and-calendar.spec.ts` › "two tasks in the
  same course never draw as one block" (draws 1 block without the fix, 3 with).

### Sessions: a start date and an end date, typed like Google Calendar
- **Why:** "forget the today, yesterday and earlier stuff, just let me manually
  put the freaking date like this except for the end time let me pick a date
  too (default should be the same as the start day though unless it goes past
  12 am". Replaces the Today / Yesterday / Earlier choice in the two entries
  below, the same day.
- **What:** Start and end, in both Add and Edit, is two rows: Start [date]
  [time] and End [date] [time]. The end date follows the start date: the same
  day, or the next day when the end time is before the start and within 12
  hours (11:25 PM to 12:35 AM). Further back than that (3 PM to 2 PM) it stays
  on the start's day and is refused as an end before the start, as before,
  unless the student sets the end date, which then allows up to 24 hours. A
  picked end date moves with the start date. Length mode has a Date beside the
  minutes. The summary still names the day ("Fri, Oct 9 · Ends 1:35 AM on Oct
  10 · 137 minutes."). The date boxes no longer clip in the narrow panel.
- **Where:** `src/lib/sessionSpan.ts` (new: `autoEndDate`, `sessionSpan`),
  `src/components/DashboardV2/PlanEditor.tsx` (`SessionWhen`, both forms),
  `DashboardV2.module.css` (`.sessionWhen`, `.logDate`, `.logAddLength`;
  `.logAddDay` removed).
- **Guard:** `tests/session-span.spec.ts`; `tests/session-times-and-calendar.spec.ts`
  › "a session is added on the start date typed…", "an end date picked by hand…",
  "adding by length takes a date too", "editing a session can move it to another
  date…".

### Editing a session: move it to another day
- **Why:** the Edit form on a past session (Length / Start and end) had no way
  to change the day, so a session saved to the wrong day had to be deleted and
  added again.
- **What:** Edit now has the same Day choice as Add (Today, Yesterday, Earlier
  with a date picker), set to the session's own day. Moving a session in Length
  mode keeps its clock time and length; Start and end uses the typed times on
  the chosen day. The summary says the day before saving ("Moves to Thu, Oct 8
  · 25 minutes."). The saved row's `date` follows its start, as before, so the
  dashboard, calendar and Insights all move it together.
- **Where:** `src/components/DashboardV2/PlanEditor.tsx` (`logDate`,
  `logEarlier`), `LiveDashboard.tsx` (`onEditSession` takes `date`),
  `DashboardV2.tsx` (type).
- **Guard:** `tests/session-times-and-calendar.spec.ts` › "editing a session can
  move it to another day…".

### Adding a session: pick the day (Today, Yesterday, Earlier)
- **Why:** "i just added a past session but it added it to oct9, not oct 8 which
  is when it happened. allow the user to select the day". The form had a date
  box, but it defaulted to today, sat above the times unlabelled by purpose, and
  the cursor jumped past it to Start; at 1 AM, last night's session landed on
  the new day.
- **What:** the add form opens with a Day choice: Today, Yesterday, Earlier
  (Earlier shows a date picker, starting two days back). The summary line under
  the times now names the day before saving ("Thu, Oct 8 · 137 minutes."),
  in both Length and Start-and-end modes. The default is still today.
- **Calendar:** unchanged. It reads sessions fresh each time it opens, so an
  added session shows there on the day it was saved to.
- **Where:** `src/components/DashboardV2/PlanEditor.tsx` (`dayLocal`, `dayName`,
  `addEarlier`), `DashboardV2.module.css` (`.logAddDay`).
- **Guard:** `tests/session-times-and-calendar.spec.ts` › "a session can be
  added to yesterday or an earlier day…".

### Dashboard: the arrows step one day, not a week
- **Why:** "when i go back or forward using the arrow button just go back a day
  and not the entire 7 days same with going forward".
- **What:** the arrows beside the day strip ("Previous day", "Next day") move
  the strip and the chosen day together by one day, so the chosen day keeps its
  place in the strip. "Back to this week" is now "Back to today" (it returns to
  today, first in the strip, chosen).
- **Where:** `src/components/DashboardV2/DashboardV2.tsx` (`step`, `backToToday`).
- **Guard:** `tests/ai-plan-changes.spec.ts` › "past days: the arrows step back
  a day at a time…".

### Calendar: a clicked day opens that day, not today
- **Why:** "when i click on the dates on top here in the calendar week view it
  takes me to today's dashboard. can it take me to the dashboard of the day i
  clicked on? in the month view - when i click on a day it should take me to the
  week view of that day."
- **What:** in the week and three-day views, a day's header (or the empty part
  of its column) opens the dashboard with that day selected, on a seven-day
  strip that holds it (in whole weeks from today). The
  picked day is used once: a reload or a later visit opens on today. In the
  month view, a day opens the week that holds it; Month then returns to the
  month it came from.
- **Where:** `src/lib/calendarView.ts` (`dashboardDayFor`),
  `src/components/Calendar/CalendarTab.tsx` (`onOpenDay`, `handleMonthDayClick`),
  `src/App.tsx` (passes the day as router state), `LiveDashboard.tsx` (reads it,
  then clears it), `DashboardV2.tsx` (`initialDay`).
- **Guard:** `tests/calendar-view.spec.ts` › "a picked day opens the dashboard
  on that day…", "clicking a day in the month opens the week that holds it",
  "clicking a date in the week view opens the dashboard on that day".

## 2026-10-08

### Soma remembers conversations (notes per chat)
- **Why:** "I recall talking to Soma about what I'm gonna do for my CS midterm
  prep but it has no memory of it." Every chat was forgotten when it ended; the
  fact memory only keeps lasting facts about the student.
- **What:** each conversation keeps one short, dated note (title + up to ~6
  lines) of what was discussed, decided and planned, updated after each real
  reply by a small Haiku call (not after first-pass small talk, not for
  commands). A later reply gets back at most 3 notes that clearly match the
  student's message (two matching words, or one in the title), never the
  current chat's own. They ride on the newest message as "EARLIER
  CONVERSATIONS". The owner chose: notes per chat, recalled only when relevant,
  managed in Settings → Memory.
- **Control:** Settings → Memory has "Conversations" (edit, delete) and "About
  you" (the existing facts). Pausing memory stops notes being written or
  recalled; "Forget everything" and `/memory clear` delete notes too. Account
  deletion clears them.
- **Fails soft:** without the table, or if it errors, notes are skipped and the
  rest of memory and every reply keep working.
- **Untouched:** the fact memory (`api/_memory.ts`) is unchanged. An earlier
  attempt that stretched it to hold plans was reverted at the owner's request.
- **Where:** `api/_notes.ts` (store, matching, writer), `api/chat.ts` (recall,
  then write after the reply; `conversationId`), `api/memory.ts` (list, edit,
  delete, clear), `src/lib/assistant.ts` and `src/lib/ai.ts` (send the chat's
  id), `LiveDashboard.tsx`, `AITab.tsx`, `SettingsTab.tsx`, `src/lib/aiMemory.ts`,
  privacy pages, `api/_deleteUserData.ts`.
- **Guard:** `tests/conversation-notes.spec.ts`.
- **Setup:** run `soma_conversation_notes_migration.sql` once. Until then nothing
  is saved or recalled.
- **Cost:** about 0.2¢ more per real reply (the note writer), plus the matching
  notes' few hundred tokens when one is recalled.

### A time the student states can run past four hours
- **Why:** at 7 PM, "study for my CS midterm from now til 12" got "Suggested:
  now until midnight" and then "Couldn't place: Study proposals must be between
  1 minute and 4 hours". The 4-hour cap applied even to times the student gave.
- **What:** a block whose time the student stated (typed clock times, "now",
  an event) may run up to 12 hours, the editor's limit. A block Soma sizes on
  its own still stops at 4 hours, and the error says to give the times for a
  longer one. Accepting re-checks with the 12-hour limit (the cap was applied
  when it was proposed).
- **Where:** `src/lib/aiPlanning.ts` (`validateProposal` takes `maxMinutes`;
  `SOMA_MAX_MINUTES`, `STATED_MAX_MINUTES`), `src/lib/assistant.ts` (passes it).
- **Guard:** `tests/ai-whole-day.spec.ts` › "a five-hour block the student asked
  for…" (fails without this) and "a block Soma sizes on its own still stops at
  four hours".

## 2026-10-06

### Calendar: a short session no longer covers the block after it
- **Why:** an 8-minute session that ended as a block began was drawn across the
  whole day column, on top of that block, with the names overlapping. The layout
  judged overlap by minutes, but draws anything shorter than 18 minutes at
  18px (the minimum so its name fits), so it covered the next item.
- **Not a regression:** nothing in the calendar had changed since 2026-09-29.
  The flaw is older and only shows when a 5–18 minute session ends right where
  another item starts.
- **Where:** `src/components/Calendar/CalendarTab.tsx`. Lanes are worked out
  from the drawn height (`MIN_EVENT_HEIGHT`).
- **Guard:** `tests/calendar-view.spec.ts` › "a short session just before a
  block gets its own lane instead of covering it", with no gap and with a
  one-minute gap (the reported case: an ~11-minute session, then a block a
  minute later).

### Soma's plan data sent as short lines
- **Why:** a question cost ~4¢, mostly ~12,000 tokens of plan data written as
  repetitive JSON.
- **What:** each entry is one line, `"<id> <time> <title> · <course> · <flags>"`.
  Plan and last week are keyed by date, and tasks by course (only the 20 due
  soonest). Reading lists show the next 10 sections, and estimating history is
  sent only when planning. On a realistic week that's ~3,500 tokens instead of ~5,900.
- **Where:** `src/lib/assistant.ts` (context and INSTRUCTIONS), `src/lib/courseItems.ts`.
- **Guard:** `tests/context-size.spec.ts` (size cap, every fact present). Tests
  read entries with `lineOf` / `idOf` / `lines` in `tests/event-day.ts`.
- **Not yet checked against the real model.**

### Cheap first pass sorts each message
- **Why:** "hello" cost 8¢. Sonnet read the plan, the instructions and every
  uploaded document to say hi.
- **What:** Haiku (`purpose: 'triage'`) sees only the message, the last 4 turns
  and the document names. It answers small talk itself, or routes the message:
  `ask` goes to Sonnet at low effort, `plan` to Sonnet at medium. Document text
  is sent only when it says `docs`. Memory commands skip the first pass, and
  anything unreadable goes to the full Soma. Soma no longer recaps the plan unasked.
- **Where:** `src/lib/assistant.ts` (`triage`), `api/chat.ts` (`effort`,
  `purpose`; the first pass skips memory lookup and memory learning), `src/lib/ai.ts`.
- **Guard:** `tests/ai-triage.spec.ts`. Other AI tests answer the first pass
  with `triaged()` from `tests/triage.ts`.
- **Setup:** run `ai_usage_triage_migration.sql`.

### Monthly Soma budget, top-ups, cached chat history
- **What:** each plan includes a monthly AI budget in dollars, shown as % used. It
  resets on the billing date (every month, even on the 4-month plan). Trials
  get $1.50 for 7 days. At the limit only asking Soma pauses (HTTP 402
  `ai_budget_used`); everything else works. A top-up is $2.99 for $2 more, via
  Stripe Checkout with an inline price, recorded by the webhook in `ai_topups`.
  Subscribers only. The `DEVELOPER_EMAIL` account is unlimited. If the budget
  can't be read, Soma keeps answering.
- **Caching:** the live plan and memory now ride on the newest message, so
  earlier chat turns are read from cache.
- **Where:** `api/_budget.ts` (all amounts: `MONTHLY_AI_BUDGET_USD = 4` is a
  placeholder), `api/stripe.ts` (`get-ai-budget`, `create-topup-session`),
  `api/stripe-webhook.ts`, `src/lib/aiBudget.ts`,
  `src/components/UI/AiBudgetMeter.tsx` (dashboard chat, AI page, Settings →
  Subscription), `src/lib/pricing.ts` (`TOPUP_PRICE`). The Terms, Billing and
  Refund pages describe it; the refund rule for top-ups is a draft.
- **Guard:** `tests/ai-budget.spec.ts`, and the caching layout in `tests/ai-memory.spec.ts`.
- **Setup:** `ai_topups_migration.sql` was run. Pick the real monthly amount
  from measured usage. Test one top-up with a Stripe test card.

### Per-user AI cost logging
- **What:** every Soma reply, first pass and memory-learning call saves token
  counts and `cost_usd` to `ai_usage`. It stores numbers only, never text.
  Account deletion clears it, and the privacy and deletion pages say so.
- **Where:** `api/_usage.ts`, `api/chat.ts`, `api/_memory.ts`.
  Report: `ai_usage_report.sql`.
- **Guard:** `tests/ai-backend.spec.ts`, `tests/delete-account.spec.ts`.
- **Setup:** `ai_usage_migration.sql` was run.

### Every reply on Sonnet 5.5; weeks worked out by the app
- **Why:** Haiku answered most messages, and mixed up "last week's homework"
  with homework done last week.
- **What:** Sonnet 5.5 (`claude-sonnet-5-5`) with the default refusal fallback.
  The context carries `weeks` (this week and last week, Monday–Sunday).
  Same-named tasks ignore punctuation, and a copy whose twin is checked off isn't
  offered as open.
- **Where:** `api/chat.ts`, `src/lib/assistant.ts`, `src/components/DashboardV2/liveData.ts`.
- **Guard:** `tests/ai-backend.spec.ts`, `tests/ai-whole-day.spec.ts`.

### Settings saves merge instead of replacing; import matches titles loosely
- **Why:** Settings → Save replaced the whole stored settings record with this
  browser's copy. That wiped the Canvas feed link, and with it every Canvas deadline.
- **What:** `storage.saveSettings` reads, merges, and refuses to write if the
  read fails. The Settings page sends only theme, time format, study hours and
  smallest piece. The course-site import treats titles that differ only in
  case, spacing or punctuation as one task.
- **Where:** `src/lib/storage.ts`, `src/components/Settings/SettingsTab.tsx`,
  `src/components/Settings/CourseSiteImport.tsx`.
- **Guard:** `tests/study-hours.spec.ts` (Canvas link survives a save),
  `tests/course-site-import.spec.ts`.
- **Do not:** write `settings.data` wholesale, or let a failed read fall back to defaults.

### Today by default
- **What:** if the latest message names no other day, new or moved work goes on
  today, and undated work is placed today. A day from an earlier message,
  Soma's earlier reply or the day on screen doesn't carry over. Work placed
  after its task's due date shows "After its due date".
- **Where:** `src/lib/statedTime.ts` (`namesOtherDay`), `src/lib/assistant.ts`.
- **Guard:** `tests/ai-whole-day.spec.ts`.

### Delete blocks by hand
- **What:** a Delete button on your own blocks in Edit plan, and "Delete block"
  in the block editor, after a confirm. Same delete as accepting Soma's: a task
  with other blocks keeps them, and recorded time stays.
- **Where:** `DashboardV2.tsx`, `PlanEditor.tsx`, `LiveDashboard.tsx`,
  `liveData.ts` (`deletePlanBlock`).
- **Guard:** `tests/live-dashboard.spec.ts`.

### Whole-day planning
- **What:**
  - No five-block cap (40 is the safety limit; output up to 8,192 tokens).
  - Before 5 AM, "tomorrow" and "when I wake up" mean today (`lateNight`).
  - Skipped classes are remembered for the day and shown as "Skipping" (`attend` takes a skip back).
  - Deleting a block and making the same work anew is a move.
  - Ids in replies are shown as names.
- **Where:** `src/lib/assistant.ts`, `src/lib/skippedEvents.ts`, `api/chat.ts`.
- **Guard:** `tests/ai-whole-day.spec.ts`.

### Study hours can be turned off
- **What:** an On/Off switch in Settings → Study hours. Off means any hour, and
  free time runs through midnight. A start within 5 minutes of now counts as "now".
- **Where:** `clockRange.ts` (`activeWindow`), `aiPlanning.ts`, `SettingsTab.tsx`.
- **Guard:** `tests/study-hours.spec.ts`, `tests/auto-placement.spec.ts`.

## 2026-10-05

### Skips and a retry for replies the app can't use
- A reply has a `skip` list, and a change aimed at a calendar event means
  skipping it. A move without a date stays on its day. A reply with an unknown
  id, a missing start or end, an invalid time or no JSON goes back to the model
  once. **Guard:** `tests/ai-event-times.spec.ts`.

### Tasks without a day have ids
- Soma schedules the task itself instead of making a copy (`taskBlocks` in
  `liveData.ts`). **Guard:** `tests/ai-event-times.spec.ts`.

### Times named by event and "now"
- Every plan entry, calendar events included, has an id. A start, end, after or
  before can be "now", a clock time, or an entry; the app works out the time.
  Events are matched by name loosely (`namesEvent`).
  **Guard:** `tests/ai-event-times.spec.ts`. The real-model check is
  `tests/ai-real-model.spec.ts` (needs `ANTHROPIC_API_KEY`).

## 2026-10-04

### Same-named blocks check off together
- Checking or unchecking a block does the same to every same-named block in that
  course. Personal blocks and commitments are excluded.
  **Where:** `liveData.ts` (`setTaskStatus`). **Guard:** `tests/live-dashboard.spec.ts`.

### Past work is judged by checkmarks and logged time
- The dashboard's "today" rolls over at midnight. Chat turns carry when they were
  sent. Past blocks carry their recorded sessions. Past-due dates say so.
  **Guard:** `tests/ai-past-work.spec.ts`.
