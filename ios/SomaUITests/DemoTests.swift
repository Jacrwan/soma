import XCTest

/// The whole app with the made-up student: no account, no network, nothing saved.
@MainActor final class DemoTests: XCTestCase {
    private var app: XCUIApplication!

    override func setUp() async throws { continueAfterFailure = false }

    private func launch(_ more: String...) {
        open(["-demo", "-quick", "-appearance", "light"] + more)
    }
    private func open(_ arguments: [String]) {
        app = XCUIApplication()
        // As a list, however the last test left it.
        app.launchArguments = arguments + ["-todayTimeline", "NO"]
        app.launch()
        // Xcode's first launch on a simulator sometimes loses the arguments, which shows as the way the app opens when nobody asks it to be quick.
        // So does a card on the Lock Screen: iOS may have started the app by itself just then.
        for _ in 0..<4 where lost(arguments) { app.terminate(); sleep(2); app.launch() }
    }
    /// Opened slowly, or on the sign-up page nobody asked for.
    private func lost(_ arguments: [String]) -> Bool {
        (arguments.contains("-quick") && opening.waitForExistence(timeout: 1)) || (arguments.contains("-demo") && !arguments.contains("-signedout") && (app.buttons["Create account"].exists || app.buttons["Continue with Google"].exists))
    }
    private var opening: XCUIElement { app.descendants(matching: .any).matching(identifier: "launch").firstMatch }
    private func shot(_ name: String) {
        let a = XCTAttachment(screenshot: XCUIScreen.main.screenshot()); a.name = name; a.lifetime = .keepAlways; add(a)
    }
    private func waitForPlan() { XCTAssert(app.staticTexts.containing(NSPredicate(format: "label CONTAINS 'planned'")).firstMatch.waitForExistence(timeout: 30)) }
    private var firstOpen: XCUIElement { app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Mark '")).firstMatch }

    /// The running timer's line, just above the tabs.
    private func openTimer() { app.buttons["Open the timer"].tap() }

    func testCheckOffAndBack() {
        launch(); waitForPlan()
        XCTAssert(firstOpen.waitForExistence(timeout: 30))
        // Soma has looked for missed work by now, and moved it: the list holds still from here.
        _ = app.buttons["Leave it"].waitForExistence(timeout: 6); sleep(1)
        let title = String(firstOpen.label.dropFirst(5).dropLast(5))
        firstOpen.tap()
        // It's checked where it stands, and a moment later folds into Earlier, which opens with a tap.
        let done = app.buttons["Done: \(title)"], earlier = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Earlier'")).firstMatch
        sleep(2)
        if !done.exists { earlier.tap() }
        XCTAssert(done.waitForExistence(timeout: 5))
        sleep(2)   // Saved, and the plan read again: it must still be done.
        XCTAssert(done.exists)
        shot("checked")
        done.tap()
        XCTAssert(app.buttons["Mark \(title) done"].waitForExistence(timeout: 5))
        sleep(2)
        XCTAssert(app.buttons["Mark \(title) done"].exists)
    }

    func testAnotherDay() {
        launch(); waitForPlan()
        let today = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Today, '")).firstMatch
        XCTAssert(today.isSelected)
        let tomorrow = Date().addingTimeInterval(86_400).formatted(.dateTime.weekday(.wide).month(.wide).day())
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", tomorrow)).firstMatch.tap()
        XCTAssert(app.staticTexts["Tomorrow"].waitForExistence(timeout: 3))
        XCTAssertFalse(today.isSelected)
        XCTAssertEqual(app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Start focus'")).count, 0, "Only today's work can be started")
        shot("tomorrow")
    }

    func testFocusFromThePlan() {
        launch(); waitForPlan()
        let play = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Start focus'")).firstMatch
        XCTAssert(play.waitForExistence(timeout: 30))
        play.tap()
        XCTAssert(app.buttons["Pause"].waitForExistence(timeout: 5))
        sleep(3)
        shot("focus")
        app.buttons["Pause"].tap()
        XCTAssert(app.buttons["Resume"].waitForExistence(timeout: 3))
        XCTAssert(app.staticTexts.containing(NSPredicate(format: "label BEGINSWITH 'Paused at'")).firstMatch.exists)
        shot("paused")
        app.buttons["Resume"].tap()

        // It stays in sight on the other tabs, and leads back.
        app.somaTabs.buttons["Today"].tap()
        XCTAssert(app.buttons["Pause"].waitForExistence(timeout: 3))
        sleep(1)
        shot("running-today")
        openTimer()
        XCTAssert(app.buttons["Close the timer"].waitForExistence(timeout: 4))
        // Closed, it keeps running, on the tab they came from.
        app.buttons["Close the timer"].tap()
        XCTAssert(app.somaTabs.buttons["Today"].isSelected); XCTAssert(app.buttons["Pause"].waitForExistence(timeout: 3))
        openTimer()
        app.buttons["Finish"].tap()

        // Soma asks; it never decides the work is done.
        XCTAssert(app.buttons["Yes, it’s done"].waitForExistence(timeout: 5))
        shot("finished")
        app.buttons["Not yet"].tap()
        XCTAssertFalse(app.buttons["Yes, it’s done"].waitForExistence(timeout: 1))
    }

    /// The timer outside the app: the Dynamic Island, then the Lock Screen, where Pause works too.
    func testLockScreen() {
        launch("-colors", "berkeley.edu"); waitForPlan()
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Start focus'")).firstMatch.tap()
        XCTAssert(app.buttons["Pause"].waitForExistence(timeout: 5))
        XCUIDevice.shared.press(.home); sleep(2)
        shot("island")
        XCUIDevice.shared.perform(NSSelectorFromString("pressLockButton")); sleep(2)
        XCUIDevice.shared.press(.home)
        let phone = XCUIApplication(bundleIdentifier: "com.apple.springboard"), pause = phone.buttons["Pause"]
        XCTAssert(pause.waitForExistence(timeout: 8))
        shot("lock")
        pause.tap()
        XCTAssert(phone.buttons["Resume"].waitForExistence(timeout: 8))
        shot("lock-paused")
        app.activate()
        XCTAssert(app.buttons["Resume"].waitForExistence(timeout: 8))
    }

    // MARK: Notifications

    private var phone: XCUIApplication { XCUIApplication(bundleIdentifier: "com.apple.springboard") }
    private func allow() { let yes = phone.buttons["Allow"]; if yes.waitForExistence(timeout: 4) { yes.tap() } }
    /// A computer that’s busy for a second lets go too late, and iOS takes that for a hold, not a tap (seen on two phones at the same moment). So it may press again.
    private func flip(_ row: XCUIElement, to want: String) {
        for _ in 0..<3 where row.value as? String != want { row.switches.firstMatch.tap(); if want == "1" { allow() }; sleep(1) }
        XCTAssertEqual(row.value as? String, want)
    }
    private func lock() { XCUIDevice.shared.perform(NSSelectorFromString("pressLockButton")); sleep(1); XCUIDevice.shared.press(.home) }

    /// Its time comes while the phone is locked: put it off, then start it, without opening the app.
    func testTimeToStudyOnTheLockScreen() {
        launch("-notices", "-rush", "25", "-open", "you/notifications")
        let start = app.buttons["When it starts"]
        XCTAssert(start.waitForExistence(timeout: 30)); sleep(2)
        app.buttons["Off"].firstMatch.tap(); start.tap(); allow(); sleep(1)
        shot("notifications")
        lock()
        let push = phone.buttons["Push back 15 minutes"]
        XCTAssert(push.waitForExistence(timeout: 40)); sleep(1); shot("card")
        push.tap()
        XCTAssert(phone.staticTexts.containing(NSPredicate(format: "label BEGINSWITH 'Moved to'")).firstMatch.waitForExistence(timeout: 15)); shot("card-moved")
        // The next one is due a few seconds later.
        let focus = phone.buttons["Start focus"]
        sleep(12); XCTAssert(focus.waitForExistence(timeout: 40)); sleep(1); shot("card-next")
        focus.firstMatch.tap()
        XCTAssert(phone.buttons["Pause"].waitForExistence(timeout: 10)); sleep(1); shot("card-started")
        XCTAssertFalse(focus.exists)
        app.activate()
        XCTAssert(app.buttons["Pause"].waitForExistence(timeout: 8))
    }

    /// News from Together, as iOS would let the app look for it. Pressing one opens its page.
    func testNewsFromTogether() {
        news(on: "A friend is studying", off: "is losing land", says: "are studying", name: "friends")
        news(on: "is losing land", off: "A friend is studying", says: "is coming for your land", name: "land")
    }
    private func news(on: String, off: String, says: String, name: String) {
        app?.terminate()
        launch("-notices", "-glance", "-open", "you/notifications")
        func row(_ words: String) -> XCUIElement { app.switches.matching(NSPredicate(format: "label CONTAINS %@", words)).firstMatch }
        XCTAssert(row(on).waitForExistence(timeout: 30)); XCTAssert(row(off).waitForExistence(timeout: 15))
        for (r, want) in [(row(off), "0"), (row(on), "1")] { flip(r, to: want) }
        shot("news-settings-\(name)")
        XCUIDevice.shared.press(.home)
        let note = phone.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", says)).firstMatch
        XCTAssert(note.waitForExistence(timeout: 20)); shot("news-\(name)")
        note.tap()
        XCTAssert(app.wait(for: .runningForeground, timeout: 10))
        XCTAssert(app.somaTabs.buttons["Together"].waitForExistence(timeout: 10)); XCTAssert(app.somaTabs.buttons["Together"].isSelected)
        XCTAssert(app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", name == "land" ? "Race" : "Friends")).firstMatch.isSelected); sleep(1); shot("news-\(name)-page")
    }

    /// Offered once on Today, taken with one tap, and then found in the settings.
    func testTheOfferOnToday() {
        launch("-notices", "-offer"); waitForPlan()
        let yes = app.buttons["Turn on"]
        // It waits its turn: Soma's own question comes first.
        let leave = app.buttons["Leave it"]
        for _ in 0..<4 where leave.waitForExistence(timeout: 6) { XCTAssertFalse(yes.exists); leave.tap(); sleep(1) }
        XCTAssert(yes.waitForExistence(timeout: 10)); sleep(1); shot("offer-nudge")
        yes.tap(); allow()
        XCTAssert(yes.waitForNonExistence(timeout: 8)); shot("offer-taken")
        app.terminate(); launch("-notices", "-open", "you/notifications")
        XCTAssert(app.buttons["When it starts"].waitForExistence(timeout: 20)); XCTAssert(app.buttons["When it starts"].isSelected)
        for name in ["A look at tomorrow", "Your streak"] { XCTAssertEqual(app.switches.matching(NSPredicate(format: "label BEGINSWITH %@", name)).firstMatch.value as? String, "1") }
        shot("evening-settings")
        // Turned down, it doesn't come back.
        app.terminate(); launch("-notices", "-offer"); waitForPlan()
        for _ in 0..<4 where leave.waitForExistence(timeout: 6) { leave.tap(); sleep(1) }
        XCTAssert(app.buttons["No thanks"].waitForExistence(timeout: 10)); app.buttons["No thanks"].tap(); sleep(1); XCTAssertFalse(yes.exists)
    }

    /// The evening's two, a few seconds apart. "Move it" works from the notification, without opening the app.
    func testInTheEvening() {
        launch("-notices", "-offer", "-rush", "14", "-open", "you/notifications")
        func row(_ words: String) -> XCUIElement { app.switches.matching(NSPredicate(format: "label BEGINSWITH %@", words)).firstMatch }
        XCTAssert(row("Your streak").waitForExistence(timeout: 30))
        flip(row("Your streak"), to: "1"); flip(row("A look at tomorrow"), to: "1")
        XCUIDevice.shared.press(.home)
        func note(_ words: String) -> XCUIElement { phone.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", words)).firstMatch }
        XCTAssert(note("64").waitForExistence(timeout: 30)); shot("streak")
        let look = note("to study")
        XCTAssert(look.waitForExistence(timeout: 30)); shot("tomorrow-note")
        look.tap()
        XCTAssert(app.wait(for: .runningForeground, timeout: 10)); XCTAssert(app.staticTexts["Tomorrow"].waitForExistence(timeout: 10)); shot("tomorrow-page")
        // The next evening's day has a lot on it, so that one asks.
        XCUIDevice.shared.press(.home)
        let lot = note("That’s a lot.")
        XCTAssert(lot.waitForExistence(timeout: 70)); shot("a-lot")
        lot.press(forDuration: 1.2)
        let move = phone.buttons["Move it"]
        XCTAssert(move.waitForExistence(timeout: 5)); sleep(1); shot("a-lot-open"); move.tap()
        XCTAssert(note("Moved to").waitForExistence(timeout: 20)); shot("moved")
    }

    func testColors() {
        launch(); waitForPlan()
        app.buttons["You"].firstMatch.tap()
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Colors and appearance'")).firstMatch.tap()
        XCTAssert(app.buttons["Berkeley"].waitForExistence(timeout: 5))
        for name in ["Berkeley", "Stanford", "Soma blue"] {
            app.buttons[name].tap()
            XCTAssert(app.buttons[name].isSelected)
            shot("you-\(name)")
        }
    }

    func testEveryLookLight() { everyLook("light") }
    func testEveryLookDark() { everyLook("dark") }
    private func everyLook(_ look: String) {
        for colors in ["soma", "berkeley.edu", "stanford.edu"] {
            app?.terminate()
            open(["-demo", "-quick", "-appearance", look, "-colors", colors]); waitForPlan(); sleep(1)
            shot("today-\(colors.prefix(8))-\(look)")
            app.somaTabs.buttons["Insights"].tap(); sleep(3); shot("insights-\(colors.prefix(8))-\(look)"); app.somaTabs.buttons["Today"].tap()
            app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Start focus'")).firstMatch.tap()
            XCTAssert(app.buttons["Pause"].waitForExistence(timeout: 5)); sleep(1)
            shot("focus-\(colors.prefix(8))-\(look)")
        }
    }

    func testLargeText() throws {
        launch("-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXL"); waitForPlan(); sleep(1)
        shot("large-today")
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Start focus'")).firstMatch.tap()
        XCTAssert(app.buttons["Finish"].waitForExistence(timeout: 5))
        XCTAssert(app.buttons["Finish"].isHittable)
        shot("large-focus")
    }

    func testAccessibility() throws {
        launch(); waitForPlan(); sleep(1)
        // Contrast is worked out from the colors themselves in SomaKit's tests: Apple's check reads pixels,
        // and fails near-black on white where the tab bar's glass passes over it.
        let checks: XCUIAccessibilityAuditType = [.sufficientElementDescription, .hitRegion, .trait]
// A row that's only read, half under the tab bar, isn't something to press.
        func audit() throws { try app.performAccessibilityAudit(for: checks) { $0.auditType == .hitRegion && $0.element?.elementType == .other } }
        try audit()
        for tab in ["Work", "Insights", "Together"] { app.somaTabs.buttons[tab].tap(); sleep(2); try audit() }
        soma.tap(); sleep(2); try audit()
        app.buttons["Close"].firstMatch.tap(); sleep(1)
        app.buttons["You"].firstMatch.tap(); sleep(1)
        try audit()
        app.buttons["Done"].firstMatch.tap(); sleep(1)
        app.somaTabs.buttons["Today"].tap(); sleep(1)
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Start focus'")).firstMatch.tap(); sleep(1)
        try audit()
        app.buttons["Finish"].tap(); sleep(1)
        try audit()
        app.terminate(); launch("-signedout"); sleep(1)
        try audit()
    }

    /// Every page answers: a page whose data the app can't read shows a problem with "Try again" instead.
    func testEveryPageOpens() {
        let pages: [(at: String, shows: String)] = [
            ("today/moves", "What changed"), ("today/habits", "Habits"), ("today/block", "On your plan"), ("work/deadlines", "Deadlines"), ("work/grades", "Organic Chemistry"),
            ("together/race", "Berkeley leads"), ("together/rooms", "Orgo midterm"), ("together/friends", "Jordan"), ("together/messages", "Jordan"), ("together/map", "The map"), ("together/chat", "Jordan"),
            ("room/chat", "Orgo midterm"), ("room/work", "Orgo midterm"),
            ("insights", "By course"), ("you/friends", "Friends and privacy"), ("you/invites", "Invite friends"), ("you/courses", "Calculus III"), ("you/hours", "Study hours"), ("you/notifications", "Notifications"),
            ("you/canvas", "Canvas"), ("you/calendars", "Fall 2026 Classes"), ("you/memory", "What Soma remembers"), ("you/plan", "Your plan"), ("you/looks", "Stanford"), ("you/account", "Account"), ("you/help", "Help"),
        ]
        for p in pages {
            app?.terminate(); open(["-demo", "-quick", "-appearance", "light", "-open", p.at])
            XCTAssert(app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", p.shows)).firstMatch.waitForExistence(timeout: 20), p.at)
            XCTAssertFalse(app.buttons["Try again"].exists, p.at)
        }
    }

    /// A school email, a wrong code, then the right one: you're on the team, and nothing thrown for it stands in the way.
    func testJoinATeam() {
        open(["-demo", "-quick", "-appearance", "light", "-open", "together/team"])
        let another = app.buttons["Join with another email"]
        XCTAssert(another.waitForExistence(timeout: 30)); another.tap()
        let email = app.textFields.firstMatch
        XCTAssert(email.waitForExistence(timeout: 5)); email.tap(); email.typeText("maya@berkeley.edu")
        app.buttons["Email me a code"].tap()
        let code = app.textFields["Code"]
        XCTAssert(code.waitForExistence(timeout: 5)); sleep(1)
        code.typeText("999999")   // Ready to type, without a tap.
        XCTAssert(app.staticTexts["That code isn’t right. Check the email and try again."].waitForExistence(timeout: 5))
        code.tap(); code.typeText("123456")
        XCTAssert(app.staticTexts["You’re on the Berkeley team."].waitForExistence(timeout: 8))
        sleep(1); shot("joined")
        another.tap()
        XCTAssert(app.buttons["Email me a code"].waitForExistence(timeout: 3))
    }

    // MARK: Opening

    /// The book, until the plan is there; then it opens and is gone, and the page behind it works.
    func testOpening() {
        open(["-demo", "-slow", "-appearance", "light"])
        XCTAssert(opening.waitForExistence(timeout: 5))
        XCTAssertEqual(opening.label, "Loading Soma")
        XCTAssertFalse(app.somaTabs.exists, "Nothing behind it can be pressed yet")
        shot("opening")
        waitForPlan()
        XCTAssert(opening.waitForNonExistence(timeout: 4))
        app.somaTabs.buttons["Work"].tap()
        XCTAssert(app.somaTabs.buttons["Work"].isSelected)
        app.terminate(); open(["-demo", "-signedout"])
        XCTAssert(app.buttons["I have an account"].waitForExistence(timeout: 8))
        XCTAssert(app.buttons["I have an account"].isHittable)
    }

    // MARK: The Soma button

    private var soma: XCUIElement { app.somaTabs.buttons["Ask Soma"] }
    private var adds: XCUIElement { app.somaTabs.buttons["Add a task"] }

    /// Beside the pill and level with it, in the same place on every tab, and neither over a page's last row.
    func testSomaButtonStaysPut() {
        launch(); waitForPlan()
        XCTAssertEqual(app.somaTabs.buttons.allElementsBoundByIndex.sorted { $0.frame.midX < $1.frame.midX }.map(\.label), ["Today", "Work", "Insights", "Together", "Ask Soma"])
        let at = soma.frame, today = app.somaTabs.buttons["Today"].frame
        XCTAssertEqual(at.midY, today.midY, accuracy: 1)
        XCTAssertGreaterThanOrEqual(at.minX, app.somaTabs.buttons["Together"].frame.maxX)
        XCTAssertLessThanOrEqual(at.maxX, app.windows.firstMatch.frame.maxX)
        XCTAssertGreaterThanOrEqual(min(at.width, at.height), 44, "Easy to press, small as he is")
        wait(for: [expectation(for: NSPredicate(format: "value == '4 new'"), evaluatedWith: app.somaTabs.buttons["Together"])], timeout: 10)
        for tab in ["Work", "Insights", "Together", "Today"] { app.somaTabs.buttons[tab].tap(); XCTAssertEqual(soma.frame, at, tab); XCTAssert(app.somaTabs.buttons[tab].isSelected) }
        let last = app.staticTexts["Buy blue books for the midterm"]
        for _ in 0..<8 where !last.exists || last.frame.maxY > at.minY { app.swipeUp() }
        sleep(1)
        XCTAssertLessThan(last.frame.maxY, at.minY)
        shot("last-row")
        // The tab that's open goes back up.
        app.somaTabs.buttons["Today"].tap()
        XCTAssert(app.staticTexts.containing(NSPredicate(format: "label CONTAINS 'planned'")).firstMatch.waitForExistence(timeout: 3)); sleep(1)
        XCTAssert(app.staticTexts.containing(NSPredicate(format: "label CONTAINS 'planned'")).firstMatch.isHittable)
    }

    /// A page opened from a tab keeps clear of the bar too, with the timer running above it.
    func testInnerPagesClearTheBar() {
        launch(); waitForPlan()
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Start focus'")).firstMatch.tap()
        XCTAssert(app.buttons["Pause"].waitForExistence(timeout: 5))
        app.somaTabs.buttons["Together"].tap()
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Messages'")).firstMatch.tap()
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Jordan'")).firstMatch.tap()
        let box = app.descendants(matching: .any).matching(NSPredicate(format: "placeholderValue == 'Message Jordan'")).firstMatch
        XCTAssert(box.waitForExistence(timeout: 8)); sleep(1)
        XCTAssertLessThan(box.frame.maxY, app.buttons["Pause"].frame.minY)
        shot("chat-with-timer")
        box.tap(); sleep(1)
        XCTAssertGreaterThan(app.keyboards.firstMatch.frame.minY, box.frame.maxY)
        XCTAssertLessThan(app.keyboards.firstMatch.frame.minY - box.frame.maxY, 90, "No gap where the bar was")
        shot("chat-typing")
        app.terminate(); launch(); waitForPlan()
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Start focus'")).firstMatch.tap()
        XCTAssert(app.buttons["Pause"].waitForExistence(timeout: 5)); sleep(1)
        shot("focus-button")
        soma.tap()
        let ask = app.descendants(matching: .any).matching(NSPredicate(format: "placeholderValue == 'Message Soma'")).firstMatch
        XCTAssert(ask.waitForExistence(timeout: 8)); sleep(1)
        XCTAssertLessThan(ask.frame.maxY, app.buttons.matching(identifier: "Pause").allElementsBoundByIndex.map(\.frame.minY).max() ?? 0)
        shot("ask-with-timer")
    }

    /// The longest list there is, all the way down.
    func testTheLastTaskClearsTheButton() {
        launch("-open", "work/tasks"); sleep(4)
        XCTAssert(soma.waitForExistence(timeout: 10))
        for _ in 0..<9 { app.swipeUp(velocity: .fast) }
        sleep(2)
        let low = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Mark '")).allElementsBoundByIndex.map(\.frame.maxY).max() ?? .infinity
        XCTAssertLessThanOrEqual(low, soma.frame.minY)
        shot("work-end")
    }

    func testTapOpensAskSoma() {
        launch(); waitForPlan(); sleep(2)
        app.somaTabs.buttons["Work"].tap(); soma.tap()
        XCTAssert(app.textFields["Message Soma"].firstMatch.waitForExistence(timeout: 8) || app.textViews["Message Soma"].exists)
        shot("ask-soma")
        app.buttons["Close"].firstMatch.tap()
        XCTAssert(app.somaTabs.buttons["Work"].waitForExistence(timeout: 4)); XCTAssert(app.somaTabs.buttons["Work"].isSelected, "Back where they were")
    }

    /// Held: it listens, and letting go sends what was said.
    func testHoldToTalk() {
        launch("-says", "What is due soon"); waitForPlan(); sleep(2)
        soma.press(forDuration: 2.5)
        XCTAssert(app.descendants(matching: .any).matching(NSPredicate(format: "label == 'You: What is due soon'")).firstMatch.waitForExistence(timeout: 10))
        shot("said")
    }

    /// The first time, the phone asks. Nothing is recorded by that hold.
    func testFirstHoldAsksForTheMicrophone() {
        app = XCUIApplication(); app.resetAuthorizationStatus(for: .microphone)
        launch(); waitForPlan(); sleep(2)
        soma.press(forDuration: 0.8)
        let phone = XCUIApplication(bundleIdentifier: "com.apple.springboard"), ready = app.staticTexts["Ready. Hold Soma, talk, then let go."]
        XCTAssert(phone.alerts.firstMatch.waitForExistence(timeout: 8))
        shot("asks")
        for _ in 0..<10 where !ready.exists { let yes = phone.alerts.buttons.matching(NSPredicate(format: "label IN {'Allow', 'OK'}")).firstMatch; if yes.waitForExistence(timeout: 1) { yes.tap() } }
        XCTAssert(ready.waitForExistence(timeout: 4))
        shot("ready")
        XCTAssert(soma.exists, "Not listening")
    }

    /// Without Premium: a tap adds a task, there at once in Today and Work, and a hold says what Premium would do.
    func testFreeStudent() {
        launch("-free"); waitForPlan()
        XCTAssert(adds.waitForExistence(timeout: 10))
        adds.tap()
        let title = app.textFields["What do you have to do?"].firstMatch, box = title.waitForExistence(timeout: 4) ? title : app.textViews["What do you have to do?"].firstMatch
        XCTAssertFalse(app.buttons["Save"].isEnabled)
        box.typeText("Read chapter nine")
        app.buttons["Calculus III"].firstMatch.tap()
        XCTAssert(app.staticTexts["Due"].exists && app.staticTexts["Estimated time"].exists)
        XCTAssertFalse(app.buttons["Priority, days and steps"].exists)
        shot("quick-task")
        app.buttons["Save"].tap()
        XCTAssert(app.staticTexts["Just added"].waitForExistence(timeout: 10) || app.staticTexts["Read chapter nine"].exists)
        XCTAssert(app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'Read chapter nine'")).firstMatch.exists)
        shot("added-today")
        app.somaTabs.buttons["Work"].tap()
        XCTAssert(app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'Read chapter nine'")).firstMatch.waitForExistence(timeout: 5))
        shot("added-work")
        adds.press(forDuration: 0.8)
        XCTAssert(app.staticTexts["Talk to Soma with Premium"].waitForExistence(timeout: 4))
        sleep(1); shot("offer")
        app.buttons["See your plan"].tap()
        XCTAssert(app.staticTexts["Your plan"].firstMatch.waitForExistence(timeout: 6))
    }

    func testSignIn() {
        launch("-signedout")
        app.buttons["I have an account"].tap()
        XCTAssert(app.textFields["Email"].waitForExistence(timeout: 10))
        XCTAssertFalse(app.buttons["Log in"].isEnabled)
        app.textFields["Email"].tap(); app.textFields["Email"].typeText("student@example.com")
        app.secureTextFields["Password"].tap(); app.secureTextFields["Password"].typeText("not-a-password")
        XCTAssert(app.buttons["Log in"].isEnabled)
        shot("signin")
    }
}

extension XCUIApplication {
    /// The app draws its own tab bar, which Xcode doesn't know as one.
    @MainActor var somaTabs: XCUIElement { descendants(matching: .any).matching(identifier: "tabs").firstMatch }
}
