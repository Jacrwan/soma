import XCTest

/// Signing in, the plan, check-offs and the timer, all the way to the database, against ios/tests/server.mjs.
@MainActor final class AccountTests: XCTestCase {
    private var app: XCUIApplication!
    private let server = "http://127.0.0.1:5190"

    override func setUp() async throws { continueAfterFailure = false; try await tell("reset") }
    override func tearDown() async throws { app?.terminate() }

    private struct State: Decodable {
        struct Todo: Decodable { var id: String, status: String }
        struct Active: Decodable { var is_paused: Bool, subject_id: String }
        struct Session: Decodable { var id: String, subject_id: String, task_text: String?, duration_seconds: Int }
        struct Settings: Decodable { struct Saved: Decodable { var colors: String?, canvasIcalUrl: String?, birthYear: Int?, educationLevel: String?, onboardingCompleted: Bool? }; var data: Saved }
        struct Tables: Decodable { var todos: [Todo], active_timer: [Active], timer_sessions: [Session], settings: [Settings] }
        var tables: Tables, log: [String], tokens: Int
        func status(_ id: String) -> String? { tables.todos.first { $0.id == id }?.status }
    }
    @discardableResult private func tell(_ what: String, _ body: [String: Any] = [:]) async throws -> Data {
        var r = URLRequest(url: URL(string: "\(server)/test/\(what)")!); r.httpMethod = "POST"; r.httpBody = try JSONSerialization.data(withJSONObject: body)
        return try await URLSession.shared.data(for: r).0
    }
    private func state() async throws -> State { try JSONDecoder().decode(State.self, from: try await tell("state")) }
    /// Saves happen just after the tap.
    private func eventually(_ what: String, _ check: (State) -> Bool) async throws {
        for _ in 0..<40 { if check(try await state()) { return }; try await Task.sleep(for: .milliseconds(250)) }
        XCTFail("never happened: \(what)")
    }

    private func launch(fresh: Bool = true) {
        app = XCUIApplication()
        app.launchArguments = ["-server", server, "-quick", "-appearance", "light"] + (fresh ? ["-forget"] : [])
        app.launch()
        // Xcode sometimes loses the arguments of a launch, and then this is the real app. Never carry on in that one.
        // The real app also opens with the book, which these leave out.
        let lost = app.descendants(matching: .any).matching(NSPredicate(format: "identifier == 'launch' OR label == 'somastudy.app'")).firstMatch
        if lost.waitForExistence(timeout: 2) { app.terminate(); app.launch() }
        if lost.waitForExistence(timeout: 1) { fatalError("The app is not on the tests' server") }
    }
    private func signIn(password: String = "correct horse") {
        guard app.staticTexts["127.0.0.1"].waitForExistence(timeout: 15) else { fatalError("The app is not on the tests' server") }
        app.buttons["I have an account"].tap()
        fill("student@example.com", password)
        app.buttons["Log in"].tap()
    }
    private func fill(_ email: String, _ password: String, shown: Bool = false) {
        XCTAssert(app.textFields["Email"].waitForExistence(timeout: 10))
        app.textFields["Email"].tap(); app.textFields["Email"].typeText(email)
        if shown { app.buttons["Show password"].tap() }
        let field = shown ? app.textFields["Password"] : app.secureTextFields["Password"]
        field.tap(); field.typeText(password)
    }
    private func openYou(_ row: String? = nil) {
        app.buttons["You"].firstMatch.tap()
        if let row { let r = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", row)).firstMatch; XCTAssert(r.waitForExistence(timeout: 5)); r.tap() }
    }
    private func shot(_ name: String) { let a = XCTAttachment(screenshot: XCUIScreen.main.screenshot()); a.name = name; a.lifetime = .keepAlways; add(a) }

    func testWrongPassword() async throws {
        launch(); signIn(password: "nope")
        XCTAssert(app.staticTexts["That email and password don’t match. Try again, or reset your password."].waitForExistence(timeout: 10))
        shot("wrong-password")
    }

    func testCheckOffIsSavedAndStaysSignedIn() async throws {
        launch(); signIn()
        let mark = app.buttons["Mark Cell review done"]
        XCTAssert(mark.waitForExistence(timeout: 30))
        XCTAssert(app.staticTexts["23:00"].exists || app.staticTexts["Next, 23:00"].exists || app.staticTexts["Now, until 23:45"].exists, "Their 24-hour clock")
        shot("signed-in")
        mark.tap()
        try await eventually("Cell review saved as done") { $0.status("review") == "done" && $0.status("lab") == "nothing" }

        // Closed and opened again: still signed in, still done.
        app.terminate(); launch(fresh: false)
        let earlier = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Earlier'")).firstMatch
        XCTAssert(earlier.waitForExistence(timeout: 30))
        earlier.tap()
        app.buttons["Done: Cell review"].tap()
        try await eventually("the check taken back") { $0.status("review") == "nothing" }
    }

    /// Soma's own account has no plan to pay for, and can ask Soma anyway. It sees the race and rooms before they open; nobody else does.
    func testTheOwner() async throws {
        try await tell("set", ["status": "free"])
        launch(); signIn()
        XCTAssert(app.buttons["Mark Cell review done"].waitForExistence(timeout: 30))
        XCTAssert(app.somaTabs.buttons["Add a task"].waitForExistence(timeout: 15), "No plan, and not the owner")
        app.somaTabs.buttons["Together"].tap(); sleep(2)
        XCTAssertFalse(app.buttons["Rooms"].exists)
        app.terminate()
        try await tell("set", ["owner": true])
        launch(fresh: false)
        XCTAssert(app.somaTabs.buttons["Ask Soma"].waitForExistence(timeout: 30))
        app.somaTabs.buttons["Together"].tap()
        XCTAssert(app.buttons["Rooms"].waitForExistence(timeout: 15)); XCTAssert(app.buttons["Race"].exists)
        shot("owner")
    }

    func testFocusReachesTheAccount() async throws {
        launch(); signIn()
        let play = app.buttons["Start focus: Lab report"]
        XCTAssert(play.waitForExistence(timeout: 30))
        play.tap()
        try await eventually("the shared timer") { $0.tables.active_timer.first?.subject_id == "biology" }
        app.buttons["Pause"].tap()
        try await eventually("paused everywhere") { $0.tables.active_timer.first?.is_paused == true }
        app.buttons["Resume"].tap()
        sleep(2)
        app.buttons["Finish"].tap()
        try await eventually("one session, and no timer left") { $0.tables.active_timer.isEmpty && $0.tables.timer_sessions.count == 1 }
        let saved = try await state().tables.timer_sessions[0]
        XCTAssertEqual(saved.task_text, "Lab report")
        XCTAssert((1...20).contains(saved.duration_seconds), "\(saved.duration_seconds)")
        app.buttons["Yes, it’s done"].tap()
        try await eventually("Lab report done") { $0.status("lab") == "done" }
    }

    /// Finished with no connection: kept on the phone, then saved once, even after the app was closed.
    func testFinishOffline() async throws {
        launch(); signIn()
        let play = app.buttons["Start focus: Lab report"]
        XCTAssert(play.waitForExistence(timeout: 30))
        play.tap()
        try await eventually("the shared timer") { !$0.tables.active_timer.isEmpty }
        try await tell("set", ["failing": true])
        app.buttons["Finish"].tap()
        XCTAssert(app.staticTexts["Your focus time is safe on this phone. Soma will save it when you’re back online."].waitForExistence(timeout: 10))
        shot("offline")
        // And another one before the connection is back.
        app.buttons["Not yet"].tap()
        app.buttons["Start focus: Cell review"].tap()
        XCTAssert(app.buttons["Finish"].waitForExistence(timeout: 25))
        sleep(1)
        app.buttons["Finish"].tap()
        XCTAssert(app.buttons["Not yet"].waitForExistence(timeout: 10))
        app.terminate()
        try await tell("set", ["failing": false])
        launch(fresh: false)
        try await eventually("both saved when back online") { Set($0.tables.timer_sessions.map(\.task_text)) == ["Lab report", "Cell review"] && $0.tables.active_timer.isEmpty }
    }

    /// The sign-in stops working before the time was saved: it waits, and is saved when they sign in again.
    func testTimeSurvivesAnEndedSignIn() async throws {
        try await tell("reset", ["expiresIn": 30])
        launch(); signIn()
        let play = app.buttons["Start focus: Lab report"]
        XCTAssert(play.waitForExistence(timeout: 30))
        play.tap()
        try await eventually("the shared timer") { !$0.tables.active_timer.isEmpty }
        try await tell("set", ["failing": true])
        app.buttons["Finish"].tap()
        XCTAssert(app.staticTexts["Your focus time is safe on this phone. Soma will save it when you’re back online."].waitForExistence(timeout: 10))
        try await tell("set", ["failing": false, "token": 900])   // Its refresh token no longer works.
        XCTAssert(app.staticTexts["127.0.0.1"].waitForExistence(timeout: 20))
        let before = try await state().tables.timer_sessions.count
        XCTAssertEqual(before, 0)
        signIn()
        try await eventually("saved after signing in again") { $0.tables.timer_sessions.count == 1 && $0.tables.active_timer.isEmpty }
    }

    /// Started on the website: it shows here, and stopping it there stops it here.
    func testFollowsTheWebsite() async throws {
        launch(); signIn()
        XCTAssert(app.buttons["Mark Cell review done"].waitForExistence(timeout: 30))
        let f = ISO8601DateFormatter(); f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let start = f.string(from: Date().addingTimeInterval(-600))
        try await tell("row", ["table": "active_timer", "rows": [["user_id": "11111111-1111-4111-8111-111111111111", "subject_id": "biology", "subject_name": "Biology", "task_text": "Cell review", "session_start_time": start, "start_time": start, "accumulated_seconds": 0, "is_paused": false, "updated_at": start]]])
        XCTAssert(app.buttons["Pause"].waitForExistence(timeout: 12))
        shot("from-website")
        try await tell("row", ["table": "active_timer", "rows": [Any]()])
        XCTAssert(app.buttons["Pause"].waitForNonExistence(timeout: 12))
    }

    /// The sign-in expires every hour; many things ask at once, and a refresh token works a single time.
    func testRefreshesItsSignIn() async throws {
        try await tell("reset", ["expiresIn": 30])
        launch(); signIn()
        XCTAssert(app.buttons["Mark Cell review done"].waitForExistence(timeout: 30))
        sleep(3)
        let log = try await state().log
        XCTAssert(log.contains("auth refresh_token"))
        XCTAssertFalse(app.buttons["Log in"].exists)
    }

    func testColorsAreSavedAndNothingElseIsLost() async throws {
        launch(); signIn()
        XCTAssert(app.buttons["Mark Cell review done"].waitForExistence(timeout: 30))
        openYou("Colors and appearance")
        XCTAssert(app.buttons["Berkeley"].waitForExistence(timeout: 5))
        XCTAssert(app.buttons["Berkeley"].isSelected, "Their own school's, unpicked")
        app.buttons["Soma blue"].tap()
        try await eventually("colors saved") { $0.tables.settings[0].data.colors == "soma" }
        let link = try await state().tables.settings[0].data.canvasIcalUrl
        XCTAssertEqual(link, "https://private.example/feed")
    }

    func testLapsedSubscription() async throws {
        try await tell("reset", ["status": "canceled"])
        launch(); signIn()
        XCTAssert(app.staticTexts["Your subscription has ended."].waitForExistence(timeout: 30))
        shot("lapsed")
        try await tell("set", ["status": "active"])
        app.buttons["Check again"].tap()
        XCTAssert(app.buttons["Mark Cell review done"].waitForExistence(timeout: 30))
    }

    func testLogOut() async throws {
        launch(); signIn()
        XCTAssert(app.buttons["Mark Cell review done"].waitForExistence(timeout: 30))
        openYou()
        let out = app.buttons["Log out"].firstMatch
        XCTAssert(out.waitForExistence(timeout: 5))
        app.swipeUp()
        out.tap()
        XCTAssert(app.staticTexts["Log out of Soma on this phone?"].waitForExistence(timeout: 5))
        try XCTUnwrap(app.buttons.matching(identifier: "Log out").allElementsBoundByIndex.last { $0.isHittable }).tap()
        XCTAssert(app.buttons["I have an account"].waitForExistence(timeout: 10))
        try await eventually("this phone's sign-in ended") { $0.log.contains("logout") }
        app.terminate(); launch(fresh: false)
        XCTAssert(app.buttons["I have an account"].waitForExistence(timeout: 10))
    }

    /// From nothing to the plan without leaving the app: sign up, the emailed link, the first answers.
    func testSignUpAndSetup() async throws {
        launch()
        app.buttons["Sign up with email"].tap()
        // Shown while typing: iOS offers its own strong password over a hidden one, and eats the letters.
        fill("new@example.com", "a new horse", shown: true)
        app.buttons["Create account"].tap()
        XCTAssert(app.staticTexts["We sent a link to new@example.com"].waitForExistence(timeout: 10))
        shot("check-your-email")
        // Opening a link starts the app again, with the same arguments: this time it must remember.
        app.launchArguments.removeAll { $0 == "-forget" }
        app.open(URL(string: "somastudy://signed-in?code=from-signup")!)

        XCTAssert(app.staticTexts["When were you born?"].waitForExistence(timeout: 30))
        XCTAssertFalse(app.buttons["Continue"].isEnabled, "Never a birthday they didn't pick")
        let year = app.pickerWheels.element(boundBy: 2), now = Calendar.current.component(.year, from: Date())
        year.adjust(toPickerWheelValue: "\(now - 10)")
        app.buttons["Continue"].tap()
        XCTAssert(app.staticTexts["Soma isn’t available for anyone under 13."].waitForExistence(timeout: 5))
        year.adjust(toPickerWheelValue: "\(now - 20)")
        app.buttons["Continue"].tap()
        XCTAssert(app.staticTexts["What best describes you?"].waitForExistence(timeout: 10))
        app.buttons["High school"].tap(); app.buttons["Continue"].tap()
        XCTAssert(app.staticTexts["How did you hear about Soma?"].waitForExistence(timeout: 10))
        try await eventually("answers kept as they go") { $0.tables.settings.first?.data.birthYear == now - 20 && $0.tables.settings.first?.data.educationLevel == "high" }

        // Closed halfway: it goes on from there.
        app.terminate(); launch(fresh: false)
        XCTAssert(app.staticTexts["How did you hear about Soma?"].waitForExistence(timeout: 30))
        app.buttons["A friend"].tap(); app.buttons["Continue"].tap()
        XCTAssert(app.staticTexts["Bring in Canvas"].waitForExistence(timeout: 10))
        app.buttons["Skip for now"].tap()
        XCTAssert(app.staticTexts["Add your calendar"].waitForExistence(timeout: 10))
        app.buttons["Skip for now"].tap()
        XCTAssert(app.buttons["Start using Soma"].waitForExistence(timeout: 10))
        app.buttons["Start using Soma"].tap()
        XCTAssert(app.somaTabs.buttons["Today"].waitForExistence(timeout: 20))
        try await eventually("set up") { $0.tables.settings.first?.data.onboardingCompleted == true }
        shot("new-account-today")
    }

    func testAnAddressThatHasAnAccount() async throws {
        launch()
        app.buttons["Sign up with email"].tap()
        fill("student@example.com", "a new horse", shown: true)
        app.buttons["Create account"].tap()
        XCTAssert(app.staticTexts.containing(NSPredicate(format: "label CONTAINS 'already'")).firstMatch.waitForExistence(timeout: 10))
        XCTAssertFalse(app.staticTexts["We sent a link to student@example.com"].exists)
    }

    /// The link opens the app from nothing: iOS may have closed it while they read their mail.
    func testForgottenPassword() async throws {
        launch()
        app.buttons["I have an account"].tap()
        app.buttons["Forgot your password?"].tap()
        app.textFields["Email"].tap(); app.textFields["Email"].typeText("student@example.com")
        app.buttons["Send the link"].tap()
        XCTAssert(app.staticTexts["We sent a link to student@example.com"].waitForExistence(timeout: 10))
        app.terminate(); launch(fresh: false)
        XCTAssert(app.staticTexts["We sent a link to student@example.com"].waitForExistence(timeout: 10), "Still waiting for it")
        app.open(URL(string: "somastudy://signed-in?code=from-recover")!)
        let new = app.secureTextFields["New password"]
        XCTAssert(new.waitForExistence(timeout: 20))
        new.tap(); new.typeText("another horse")
        app.buttons["Save"].tap()
        try await eventually("the new password") { $0.log.contains("new password") }
        XCTAssert(app.buttons["Mark Cell review done"].waitForExistence(timeout: 30))
    }
}
