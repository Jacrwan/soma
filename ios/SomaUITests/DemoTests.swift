import XCTest

/// The whole app with the made-up student: no account, no network, nothing saved.
@MainActor final class DemoTests: XCTestCase {
    private var app: XCUIApplication!

    override func setUp() async throws { continueAfterFailure = false }

    private func launch(_ more: String...) {
        open(["-demo", "-appearance", "light"] + more)
    }
    private func open(_ arguments: [String]) {
        app = XCUIApplication()
        // As a list, however the last test left it.
        app.launchArguments = arguments + ["-todayTimeline", "NO"]
        app.launch()
        // Xcode's first launch on a simulator sometimes loses the arguments, which shows as the sign-in screen.
        if !arguments.contains("-signedout"), app.buttons["I have an account"].waitForExistence(timeout: 1) { app.terminate(); app.launch() }
    }
    private func shot(_ name: String) {
        let a = XCTAttachment(screenshot: XCUIScreen.main.screenshot()); a.name = name; a.lifetime = .keepAlways; add(a)
    }
    private func waitForPlan() { XCTAssert(app.staticTexts.containing(NSPredicate(format: "label CONTAINS 'planned'")).firstMatch.waitForExistence(timeout: 30)) }
    private var firstOpen: XCUIElement { app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Mark '")).firstMatch }

    func testCheckOffAndBack() {
        launch(); waitForPlan()
        XCTAssert(firstOpen.waitForExistence(timeout: 30))
        // Soma has looked for missed work by now, and moved it: the list holds still from here.
        _ = app.buttons["Leave it"].waitForExistence(timeout: 6); sleep(1)
        let title = String(firstOpen.label.dropFirst(5).dropLast(5))
        firstOpen.tap()
        // Done work may fold into Earlier, which opens with a tap.
        let done = app.buttons["Done: \(title)"], earlier = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Earlier'")).firstMatch
        if !done.waitForExistence(timeout: 2) { earlier.tap() }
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
        app.tabBars.buttons["Today"].tap()
        XCTAssert(app.buttons["Pause"].waitForExistence(timeout: 3))
        sleep(1)
        shot("running-today")
        app.tabBars.buttons["Focus"].tap()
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
            open(["-demo", "-appearance", look, "-colors", colors]); waitForPlan(); sleep(1)
            shot("today-\(colors.prefix(8))-\(look)")
            app.tabBars.buttons["Focus"].tap(); sleep(1); shot("choose-\(colors.prefix(8))-\(look)")
            app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Start focus'")).firstMatch.tap()
            XCTAssert(app.buttons["Pause"].waitForExistence(timeout: 5)); sleep(1)
            shot("focus-\(colors.prefix(8))-\(look)")
        }
    }

    func testLargeText() throws {
        launch("-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXL"); waitForPlan(); sleep(1)
        shot("large-today")
        app.tabBars.buttons["Focus"].tap()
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
        for tab in ["Work", "Together", "Ask Soma"] { app.tabBars.buttons[tab].tap(); sleep(2); try audit() }
        app.buttons["You"].firstMatch.tap(); sleep(1)
        try audit()
        app.buttons["Done"].firstMatch.tap(); sleep(1)
        app.tabBars.buttons["Focus"].tap(); sleep(1)
        try audit()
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
            ("you/insights", "By course"), ("you/friends", "Friends and privacy"), ("you/invites", "Invite friends"), ("you/courses", "Calculus III"), ("you/hours", "Study hours"), ("you/reminders", "Reminders"),
            ("you/canvas", "Canvas"), ("you/calendars", "Fall 2026 Classes"), ("you/memory", "What Soma remembers"), ("you/plan", "Your plan"), ("you/looks", "Stanford"), ("you/account", "Account"), ("you/help", "Help"),
        ]
        for p in pages {
            app?.terminate(); open(["-demo", "-appearance", "light", "-open", p.at])
            XCTAssert(app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", p.shows)).firstMatch.waitForExistence(timeout: 20), p.at)
            XCTAssertFalse(app.buttons["Try again"].exists, p.at)
        }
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
