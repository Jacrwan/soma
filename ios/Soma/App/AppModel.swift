import Foundation
import Observation
import SomaKit
import SwiftUI

@MainActor @Observable final class AppModel {
    enum Phase { case signedOut, ready }
    enum Appearance: String, CaseIterable { case system, light, dark
        var scheme: ColorScheme? { self == .system ? nil : self == .dark ? .dark : .light }
        var name: String { self == .system ? "Automatic" : self == .dark ? "Dark" : "Light" }
    }
    enum Tab: Hashable { case today, work, insights, together, focus }

    private(set) var phase: Phase
    /// Since the app was opened, until there's something to show. With Reduce Motion the page comes at once.
    var launching = !UIAccessibility.isReduceMotionEnabled
    /// The book has begun to open: the page behind it may be built now. Before that there is none, so VoiceOver can't wander into it either.
    var unfolding = false
    /// Who they are is known, and what's first on the page: the plan, the setup, or what went wrong.
    var started: Bool { !slow && (phase == .signedOut || plan != nil || problem != nil || locked != nil || !settings.setupDone) }
    /// A slow connection, for the test of what shows meanwhile.
    private var slow = false
    private(set) var email = ""
    private(set) var plan: Plan?
    private(set) var settings = AccountSettings()
    private(set) var problem: String?
    /// The subscription lapsed ("payment" or "ended"): the website is closed to them, so this is too.
    private(set) var locked: String?
    var day = ""
    var tab: Tab = .today
    /// The running timer fills the screen as a page without a tab of its own; closing it goes back to this one.
    @ObservationIgnored private var under: Tab = .today
    func openTimer() { if tab != .focus { under = tab }; tab = .focus; showYou = false }
    func closeTimer() { if tab == .focus { tab = under } }
    /// It ended, here or on another device: today's plan asks whether the work is done.
    func timerEnded() { guard tab == .focus else { return }; if let today = plan?.today { day = today }; tab = .today }
    /// Your own pages, over whatever tab is open.
    var showYou = false
    /// Ask Soma, over whatever tab is open.
    var showSoma = false
    /// Holding the Soma button: it listens, and the edge of the screen glows.
    let voice = Dictation()
    var talking = false
    /// How many things they've finished since the app opened. Soma is happy about each.
    var cheers = 0
    /// What to open once it's closed: two full screens can't be up at once.
    @ObservationIgnored var afterSoma: (() -> Void)?
    func leaveSoma(_ then: @escaping () -> Void) { if showSoma { afterSoma = then; showSoma = false } else { then() } }
    var toast: Toast?
    /// Pages open behind a tab right now (Parts.swift, innerBar).
    var inner = 0
    var appearance: Appearance { didSet { UserDefaults.standard.set(appearance.rawValue, forKey: "appearance") } }

    let timer: FocusTimer
    let account: AccountClient?
    @ObservationIgnored let core: SomaCore
    let work: WorkModel
    let talk: TalkModel
    /// Today, besides the plan.
    let today2: DayModel
    let together: TogetherModel
    let room: RoomModel
    let reminders: Reminders
    /// Which of your pages to open You on.
    @ObservationIgnored var youPage: YouView.Page?
    /// Check-offs on their way: a plan read before one is saved would undo it on screen.
    @ObservationIgnored private var saving = 0
    @ObservationIgnored private var lastRefresh = Date.distantPast
    @ObservationIgnored private var nightly: Task<Void, Never>?

    static func launch() -> AppModel {
        #if DEBUG
        // A made-up student, for trying the app and for its tests: nothing is read or saved anywhere.
        let arguments = ProcessInfo.processInfo.arguments
        if arguments.contains("-demo") { return AppModel(account: nil) }
        // The tests' pretend server, with its own place in the Keychain: a real sign-in is never touched.
        if let i = arguments.firstIndex(of: "-server"), let url = URL(string: arguments[i + 1]) {
            let vault = KeychainVault(account: "test"), disk = UserDefaults(suiteName: "test")!
            if arguments.contains("-forget") { vault.write(nil); disk.removePersistentDomain(forName: "test"); UserDefaults.standard.removeObject(forKey: "email.pending") }
            return AppModel(account: AccountClient(server: Server(supabase: url, key: "public", site: url), transport: Network(), vault: vault), vault: vault, disk: disk)
        }
        #endif
        return AppModel(account: AccountClient(server: .configured, transport: Network(), vault: KeychainVault()))
    }

    private init(account: AccountClient?, vault: KeychainVault = KeychainVault(), disk: UserDefaults = .standard) {
        self.account = account
        core = SomaCore(account: account)
        work = WorkModel(core: core); today2 = DayModel(core: core); talk = TalkModel(core: core, disk: account == nil ? nil : disk); together = TogetherModel(core: core); room = RoomModel(core: core, account: account); reminders = Reminders(real: account != nil || ProcessInfo.processInfo.arguments.contains("-notices"))
        appearance = Appearance(rawValue: UserDefaults.standard.string(forKey: "appearance") ?? "") ?? .system
        let signedIn = account == nil ? nil : vault.read()
        phase = account == nil || signedIn != nil ? .ready : .signedOut
        email = signedIn?.email ?? (account == nil ? "Demo student" : "")
        if let account { timer = FocusTimer(store: AccountTimerStore(account: account), userId: { await account.session?.userId }, disk: disk) }
        else { timer = FocusTimer(store: DemoTimerStore(), userId: { "demo" }, disk: nil) }
        timer.school = { [weak self] in self?.school }
        timer.courseFor = { [weak self] id in self?.plan?.courses.first { $0.id == id } }
        timer.onSaved = { [weak self] in Task { await self?.load() } }
        // What they just started doesn't also ask to be started.
        timer.onStarted = { [weak self] in guard let self else { return }; reminders.plan(plan, running: timer.session?.task); reminders.studying() }
        reminders.school = { [weak self] in self?.school }
        reminders.clock = { [weak self] in self?.clock($0) ?? "" }
        reminders.act = { [weak self] in await self?.answer($0, $1) ?? .no("") }
        reminders.open = { [weak self] in self?.come(to: $0, day: $1) }
        // Read while the app is in the background, nobody saw it.
        together.saw = { [weak self] in if self?.scene == .active { self?.reminders.saw($0) } }
        work.changed = { [weak self] in Task { await self?.load() } }
        work.say = { [weak self] in self?.toast = $0 }
        work.cheer = { [weak self] in self?.cheers += 1 }
        today2.changed = { [weak self] in await self?.load(); if self?.work.tasks != nil { await self?.work.loadTasks() } }
        today2.say = { [weak self] in self?.toast = $0 }
        talk.changed = { [weak self] in Task { await self?.load() } }
        room.look = { [weak self] in self?.look ?? "" }
        together.entered = { [weak self] r, open in Task { await self?.room.enter(id: r.id, name: r.name, open: open) } }
        together.dressed = { [weak self] in self?.room.wear($0) }
        room.over = { [weak self] words in if let words { self?.toast = Toast(words: words) }; Task { await self?.together.loadRooms() } }
        core.onNews = { [weak self] what, json in self?.news(what, json) }
        #if DEBUG
        // The tests have one of their own for the way it opens; the others go straight in.
        if ProcessInfo.processInfo.arguments.contains("-quick") { launching = false }
        if ProcessInfo.processInfo.arguments.contains("-slow") { slow = true; Task { try? await Task.sleep(for: .seconds(8)); slow = false } }
        if let i = ProcessInfo.processInfo.arguments.firstIndex(of: "-rush") { reminders.rush = Double(ProcessInfo.processInfo.arguments[i + 1]) }
        // Nothing decided yet about notifications.
        if ProcessInfo.processInfo.arguments.contains("-offer") { reminders.clear() }
        if account == nil, ProcessInfo.processInfo.arguments.contains("-signedout") { phase = .signedOut }
        if account == nil, let i = ProcessInfo.processInfo.arguments.firstIndex(of: "-colors") { demoColors = ProcessInfo.processInfo.arguments[i + 1] }
        if account == nil, let i = ProcessInfo.processInfo.arguments.firstIndex(of: "-open") { start(at: ProcessInfo.processInfo.arguments[i + 1]) }
        #endif
    }
    #if DEBUG
    /// Straight to one screen, for pictures of it: "work/grades", "you".
    private func start(at place: String) {
        let way = place.split(separator: "/").map(String.init)
        switch way.first {
        case "work": tab = .work; work.page = way.last == "deadlines" ? .deadlines : way.last == "grades" ? .grades : .tasks
        case "today": tab = .today
        case "insights": tab = .insights
        case "room": tab = .together; together.start(at: "rooms"); Task { while together.rooms.value == nil { try? await Task.sleep(for: .milliseconds(200)) }; _ = await together.room("roomJoin", "r1") }
        case "together": tab = .together; if way.count > 1 { together.start(at: way[1]) }
        case "soma": showSoma = true; if way.count > 1 { question = way[1] }
        case "setup": demoSetup = true; settings.setupDone = false
        case "you": youPage = way.count > 1 ? YouView.Page(rawValue: way[1]) : nil; showYou = true
        default: break
        }
        place2 = way.count > 1 && way[0] != "you" ? way[1] : nil
        // And how far down it, for what's below the first screenful.
        if let i = ProcessInfo.processInfo.arguments.firstIndex(of: "-down"), let y = Double(ProcessInfo.processInfo.arguments[i + 1]) {
            Task {
                try? await Task.sleep(for: .seconds(5))
                func find(_ v: UIView) -> [UIScrollView] { ((v as? UIScrollView).map { [$0] } ?? []) + v.subviews.flatMap(find) }
                let window = UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first
                var top = window?.rootViewController; while let next = top?.presentedViewController { top = next }
                if let list = top.map({ find($0.view) })?.filter({ $0.window != nil && $0.bounds.height > 300 && $0.contentSize.height + $0.adjustedContentInset.top + $0.adjustedContentInset.bottom > $0.bounds.height }).last { list.setContentOffset(CGPoint(x: 0, y: min(y, list.contentSize.height - list.bounds.height + list.adjustedContentInset.bottom)), animated: false) }
            }
        }
    }
    #endif
    /// The page behind a tab that `-open` asked for.
    @ObservationIgnored var place2: String?
    @ObservationIgnored private var demoColors: String?
    @ObservationIgnored private(set) var demoSetup = false

    var school: ColorSchool? { ColorSchool.showing(picked: settings.colors, university: settings.university) }
    var ownSchool: ColorSchool? { ColorSchool.own(settings.university) }
    /// What they're called: their first name when they gave one, else the start of their address.
    var name: String { String(email.split(separator: "@").first ?? "") }
    /// Their character, as the website writes it.
    var look: String? { together.look }
    var today: PlanDay? { plan.flatMap { $0.day($0.today) } }

    // MARK: Signing in and out

    func signedIn(_ session: Session) async {
        visit += 1
        timer.claim(session.userId)
        email = session.email; pending = nil; problem = nil; phase = .ready
        await open()
    }
    /// They asked to: nothing of theirs stays on the phone.
    func signOut() async { timer.clear(); await leave() }

    /// Their sign-in stopped working (a new password, say). Focus time not saved yet waits on the phone for them.
    private func signInEnded() async { guard !leaving else { return }; await leave(); problem = SomaError.signedOut.errorDescription }

    /// Which sign-in this is, so an answer meant for the last one can't end or fill this one.
    @ObservationIgnored private var visit = 0
    @ObservationIgnored private var leaving = false

    private func leave() async {
        guard !leaving else { return }
        leaving = true; defer { leaving = false }
        // First of all, so that nothing here can reach the next sign-in.
        await account?.signOut()
        room.end(nil); reminders.clear()
        await core.close()
        work.forget(); today2.forget(); talk.forget(); together.forget(); showYou = false; showSoma = false; toast = nil
        plan = nil; settings = AccountSettings(); problem = nil; locked = nil; lastRefresh = .distantPast; email = ""; tab = .today; phase = .signedOut
    }

    /// An email with a link is on its way: kept, because the link may come back after the app was closed.
    var pending: AccountClient.Pending? = UserDefaults.standard.data(forKey: "email.pending").flatMap { try? JSONDecoder().decode(AccountClient.Pending.self, from: $0) } {
        didSet { UserDefaults.standard.set(pending.flatMap { try? JSONEncoder().encode($0) }, forKey: "email.pending") }
    }
    /// They came in from "forgot your password" and still have to pick the new one.
    var newPassword = false
    /// The link in one of those emails opened the app.
    func opened(_ url: URL) async {
        guard url.scheme == AccountClient.callbackScheme, url.host() == "signed-in", phase == .signedOut, let account else { return }
        guard let p = pending else { problem = SignInError.oldLink.errorDescription; return }
        do { let s = try await account.finish(p, link: url); pending = nil; newPassword = p.kind == .password; await signedIn(s) }
        catch { problem = Self.words(error) }
    }
    static func words(_ e: Error) -> String { (e as? SignInError)?.errorDescription ?? (e as? SomaError ?? .failed("")).errorDescription ?? "" }

    /// The first answers are in: on to the plan.
    func finishSetup() async { core.forgetSettings(); demoSetup = false; settings.setupDone = true; lastRefresh = .distantPast; tab = .today; await open() }

    // MARK: The plan

    /// The app came on screen: the plan first, then what missed work does to it, as on the website.
    func open() async {
        guard phase == .ready else { return }
        let due = Date().timeIntervalSince(lastRefresh) > 60
        if due { core.forgetSettings() }
        await load()
        await timer.sync()
        if due { work.added = nil; Task { await talk.check() } }
        guard due, plan != nil, problem == nil else { return }
        locked = (try? await core.locked()) ?? nil
        guard locked == nil else { return }
        lastRefresh = Date()
        if (try? await core.refresh()) == true { await load(around: true) } else { await today2.loadChanges() }
        await today2.load(); await work.loadDeadlines()
        await together.load(); await together.loadRace()
        try? await core.tell("keepCurrent")
    }

    /// Every few seconds on screen.
    func tick() async {
        guard phase == .ready else { return }
        await timer.sync()
        if let account, await account.session == nil, phase == .ready { await signInEnded() }
    }

    func checkAgain() async { lastRefresh = .distantPast; await open() }

    /// `around`: also what Soma moved and what it needs, which sit above the plan.
    func load(around: Bool = false) async {
        guard phase == .ready, saving == 0 else { return }
        let visit = visit
        do {
            var s = try await core.open()
            if let demoColors { s.colors = demoColors }
            if demoSetup { s.setupDone = false }
            if s != settings { settings = s }
            Say.clock24 = s.timeFormat == "24h"
            let too = around || plan == nil
            async let above = too ? today2.readChanges() : nil
            let next = try await core.plan(from: 0, days: 14), changes = await above
            guard saving == 0, phase == .ready, visit == self.visit else { return }
            if next.day(day) == nil || plan?.today != next.today { day = next.today }
            // The first picture just appears; a later one slides to its place.
            withAnimation(plan == nil ? nil : .snappy(duration: 0.3)) { today2.show(changes); plan = next }
            problem = nil
            reminders.plan(next, running: timer.session?.task); nightsSoon()
        } catch SomaError.signedOut { if visit == self.visit { await signInEnded() } }
        catch { if visit == self.visit, phase == .ready { problem = (error as? SomaError ?? .failed("")).errorDescription } }
    }

    /// Shown at once, then saved. If it can't be, it goes back and says so.
    func check(_ block: PlanBlock, done: Bool) async {
        guard block.canCheck, withAnimation(.snappy(duration: 0.25), { set(block, done) }) else { return }
        UIImpactFeedbackGenerator(style: done ? .medium : .light).impactOccurred()
        if done { cheers += 1; settle(block.id) }
        saving += 1
        var failure: String?
        do { try await core.check(block, done: done) }
        catch { failure = (error as? SomaError ?? .failed("")).errorDescription; _ = set(block, !done) }
        saving -= 1
        // One sitting done can take the next one off the plan.
        if failure == nil, saving == 0 { _ = try? await core.refresh() }
        await load(); await today2.loadChanges()
        if let failure { problem = failure }
    }
    /// Checked off a moment ago: it keeps its place while its check draws, then folds into Earlier.
    private(set) var settling: Set<String> = []
    private func settle(_ id: String) {
        settling.insert(id)
        Task { try? await Task.sleep(for: .seconds(0.8)); withAnimation(.snappy(duration: 0.3)) { _ = settling.remove(id) } }
    }
    private func set(_ block: PlanBlock, _ done: Bool) -> Bool {
        guard let d = plan?.days.firstIndex(where: { $0.date == block.day }), let b = plan?.days[d].blocks.firstIndex(where: { $0.id == block.id }) else { return false }
        plan?.days[d].blocks[b].done = done
        return true
    }

    func pick(colors: ColorSchool?) async {
        let before = settings.colors, next = colors.map { $0 == ownSchool ? "school" : $0.rawValue } ?? "soma"
        demoColors = nil; settings.colors = next
        do { try await core.save(colors: next) } catch { settings.colors = before; problem = (error as? SomaError ?? .failed("")).errorDescription }
    }

    func pick(clock24: Bool) async {
        let before = settings.timeFormat
        settings.timeFormat = clock24 ? "24h" : "12h"; Say.clock24 = clock24
        do { try await core.tell("saveClock", clock24); core.forgetSettings() } catch { settings.timeFormat = before; Say.clock24 = before == "24h"; problem = DayModel.words(error) }
    }

    // MARK: Notifications

    /// They took the offer on Today.
    func nudged(_ ok: Bool) {
        toast = Toast(words: ok ? "On. Change them any time in You, Notifications." : "Notifications for Soma are off in your iPhone’s Settings.")
        if ok { reminders.plan(plan, running: timer.session?.task); Task { await setNights() } }
    }
    /// A button on the Lock Screen or in a notification. The app may not be on screen.
    private func answer(_ what: StudyPress, _ s: StudyTime) async -> Reminders.Answer {
        guard phase == .ready else { return .no("Open Soma and sign in first.") }
        if what == .start {
            await timer.start(Course(id: s.courseId, name: s.course, color: s.color), task: s.task)
            guard timer.session?.task == s.task else { return .no("Another timer is running. Finish it first.") }
            openTimer()
            return .started
        }
        struct Moved: Decodable { var start: Date }
        do {
            let to: Moved = try await core.ask("blockLater", s.id, s.day, what == .push ? 15 : Int?.none, what == .day)
            await load()
            return .moved("Moved to \(Moment.day(to.start) == Moment.day(Date()) ? "" : "\(Say.day(to.start)), ")\(clock(to.start))")
        } catch { return .no(DayModel.words(error)) }
    }
    private func come(to place: News.Place?, day at: String?) {
        showYou = false; showSoma = false
        switch place { case .friends: together.page = .friends; tab = .together; case .race: together.page = .race; tab = .together; case .day, nil: tab = .today; if let at, plan?.day(at) != nil { day = at } }
    }
    /// What the evening's notifications say, once things hold still: a load often follows another.
    private func nightsSoon() {
        nightly?.cancel()
        guard reminders.streak || reminders.tomorrow else { return }
        nightly = Task { try? await Task.sleep(for: .seconds(2)); if !Task.isCancelled { await setNights() } }
    }
    func setNights() async {
        guard phase == .ready else { return }
        guard reminders.streak || reminders.tomorrow else { reminders.nights(nil, plan: nil); return }
        // They may leave right after turning one on: iOS gives a few seconds to finish.
        let hold = UIApplication.shared.beginBackgroundTask(); defer { UIApplication.shared.endBackgroundTask(hold) }
        let visit = visit
        // Not read: what was set last stays.
        guard let n: Nights = try? await core.ask("nights"), visit == self.visit else { return }
        reminders.nights(n, plan: plan, studying: timer.session != nil)
    }
    /// iOS woke the app for a moment: is the plan still what the phone thinks, and is there news?
    func glance() async {
        reminders.arrange()
        guard phase == .ready, scene != .active else { return }
        core.forgetSettings()
        await load()
        await setNights()
        if reminders.friends, timer.session == nil, var f: Friends = try? await core.ask("friends") {
            #if DEBUG
            // Tests: the made-up student's clock always says midday.
            if ProcessInfo.processInfo.arguments.contains("-glance") { for i in f.friends.indices where f.friends[i].since != nil { f.friends[i].since = Date().addingTimeInterval(-720) } }
            #endif
            await reminders.tell(friends: f.friends)
        }
        if reminders.land { await together.loadHome(); await together.loadRace(); if var r = together.race.value {
            #if DEBUG
            // Tests: the made-up student's school is ahead.
            if ProcessInfo.processInfo.arguments.contains("-glance") { r.week?.score?.reverse() }
            #endif
            await reminders.tell(race: r)
        } }
    }
    private var scene: UIApplication.State { UIApplication.shared.applicationState }

    // MARK: Getting around

    func canFocus(_ t: WorkTask) -> Bool { t.courseId != nil }
    func focus(on t: WorkTask) {
        guard let id = t.courseId else { return }
        timer.begin(Course(id: id, name: t.course, color: t.color ?? "#42a5f5"), task: t.title)
        openTimer()
    }
    func focus(on b: PlanBlock) {
        guard let id = b.subjectId else { return }
        timer.begin(plan?.courses.first { $0.id == id } ?? Course(id: id, name: b.subject, color: b.color ?? "#42a5f5"), task: b.task)
        openTimer()
    }
    /// The core has something to say by itself.
    private func news(_ what: String, _ json: Data) {
        switch what {
        case "reply", "talk": talk.news(what, json)
        // Canvas, a course site or another open Soma changed something.
        case "changed": Task { await load(); await today2.loadChanges(); await work.loadDeadlines(); if work.tasks != nil { await work.loadTasks() } }
        default: break
        }
    }
    /// Connecting Canvas, from anywhere.
    var showCanvas = false
    /// What Ask Soma should start with.
    var question: String?
    func ask(_ words: String) { question = words; showYou = false; showSoma = true }

    /// The words of the law, always the newest: "privacy" or "terms".
    func legal(_ page: String) -> URL { (account?.server.site ?? URL(string: "https://somastudy.app")!).appending(path: page) }

    func dismissProblem() { problem = nil }

    /// A time as this student reads them: their setting on the website, 1:30 PM or 13:30.
    func clock(_ date: Date) -> String {
        let f = DateFormatter(); f.locale = Locale(identifier: "en_US_POSIX"); f.dateFormat = settings.timeFormat == "24h" ? "HH:mm" : "h:mm a"
        return f.string(from: date)
    }
}

extension Server {
    /// From Config/Local.xcconfig, which `npm run ios` writes. All three are public: the website sends them to every visitor.
    static var configured: Server {
        let value = { (key: String) in (Bundle.main.object(forInfoDictionaryKey: key) as? String) ?? "" }
        return Server(supabase: URL(string: "https://\(value("SomaSupabaseHost"))") ?? URL(string: "https://invalid.supabase.co")!, key: value("SomaSupabaseKey"), site: URL(string: "https://\(value("SomaSiteHost"))") ?? URL(string: "https://somastudy.app")!)
    }
}
