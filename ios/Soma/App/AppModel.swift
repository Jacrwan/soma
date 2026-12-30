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
    enum Tab: Hashable { case today, work, focus, together, soma }

    private(set) var phase: Phase
    private(set) var email = ""
    private(set) var plan: Plan?
    private(set) var settings = AccountSettings()
    private(set) var problem: String?
    /// The subscription lapsed ("payment" or "ended"): the website is closed to them, so this is too.
    private(set) var locked: String?
    var day = ""
    var tab: Tab = .today
    /// Your own pages, over whatever tab is open.
    var showYou = false
    var toast: Toast?
    /// Pages open behind a tab right now (Parts.swift, innerBar).
    var inner = 0
    var appearance: Appearance { didSet { UserDefaults.standard.set(appearance.rawValue, forKey: "appearance") } }

    let timer: FocusTimer
    let account: AccountClient?
    @ObservationIgnored let core: SomaCore
    let work: WorkModel
    let talk: TalkModel
    let together: TogetherModel
    let room: RoomModel
    /// Check-offs on their way: a plan read before one is saved would undo it on screen.
    @ObservationIgnored private var saving = 0
    @ObservationIgnored private var lastRefresh = Date.distantPast

    static func launch() -> AppModel {
        #if DEBUG
        // A made-up student, for trying the app and for its tests: nothing is read or saved anywhere.
        let arguments = ProcessInfo.processInfo.arguments
        if arguments.contains("-demo") { return AppModel(account: nil) }
        // The tests' pretend server, with its own place in the Keychain: a real sign-in is never touched.
        if let i = arguments.firstIndex(of: "-server"), let url = URL(string: arguments[i + 1]) {
            let vault = KeychainVault(account: "test"), disk = UserDefaults(suiteName: "test")!
            if arguments.contains("-forget") { vault.write(nil); disk.removePersistentDomain(forName: "test") }
            return AppModel(account: AccountClient(server: Server(supabase: url, key: "public", site: url), transport: Network(), vault: vault), vault: vault, disk: disk)
        }
        #endif
        return AppModel(account: AccountClient(server: .configured, transport: Network(), vault: KeychainVault()))
    }

    private init(account: AccountClient?, vault: KeychainVault = KeychainVault(), disk: UserDefaults = .standard) {
        self.account = account
        core = SomaCore(account: account)
        work = WorkModel(core: core); talk = TalkModel(core: core); together = TogetherModel(core: core); room = RoomModel(core: core, account: account)
        appearance = Appearance(rawValue: UserDefaults.standard.string(forKey: "appearance") ?? "") ?? .system
        let signedIn = account == nil ? nil : vault.read()
        phase = account == nil || signedIn != nil ? .ready : .signedOut
        email = signedIn?.email ?? (account == nil ? "Demo student" : "")
        if let account { timer = FocusTimer(store: AccountTimerStore(account: account), userId: { await account.session?.userId }, disk: disk) }
        else { timer = FocusTimer(store: DemoTimerStore(), userId: { "demo" }, disk: nil) }
        timer.school = { [weak self] in self?.school }
        timer.courseFor = { [weak self] id in self?.plan?.courses.first { $0.id == id } }
        timer.onSaved = { [weak self] in Task { await self?.load() } }
        work.changed = { [weak self] in Task { await self?.load() } }
        work.say = { [weak self] in self?.toast = $0 }
        talk.changed = { [weak self] in Task { await self?.load() } }
        room.look = { [weak self] in self?.look ?? "" }
        together.entered = { [weak self] r, open in Task { await self?.room.enter(id: r.id, name: r.name, open: open) } }
        together.dressed = { [weak self] in self?.room.wear($0) }
        room.over = { [weak self] words in if let words { self?.toast = Toast(words: words) }; Task { await self?.together.loadRooms() } }
        core.onNews = { [weak self] what, json in self?.news(what, json) }
        #if DEBUG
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
        case "focus": tab = .focus
        case "room": tab = .together; together.start(at: "rooms"); Task { while together.rooms.value == nil { try? await Task.sleep(for: .milliseconds(200)) }; _ = await together.room("roomJoin", "r1") }
        case "together": tab = .together; if way.count > 1 { together.start(at: way[1]) }
        case "soma": tab = .soma; if way.count > 1 { question = way[1] }
        case "you": showYou = true
        default: break
        }
        place2 = way.count > 1 ? way[1] : nil
    }
    #endif
    /// The page behind a tab that `-open` asked for.
    @ObservationIgnored var place2: String?
    @ObservationIgnored private var demoColors: String?

    var school: ColorSchool? { ColorSchool.showing(picked: settings.colors, university: settings.university) }
    var ownSchool: ColorSchool? { ColorSchool.own(settings.university) }
    /// What they're called: their first name when they gave one, else the start of their address.
    var name: String { String(email.split(separator: "@").first ?? "") }
    /// Their character, as the website writes it.
    var look: String? { together.look }
    var today: PlanDay? { plan.flatMap { $0.day($0.today) } }

    // MARK: Signing in and out

    func signedIn(_ session: Session) async {
        timer.claim(session.userId)
        email = session.email; phase = .ready
        await open()
    }
    /// They asked to: nothing of theirs stays on the phone.
    func signOut() async { timer.clear(); await leave() }

    /// Their sign-in stopped working (a new password, say). Focus time not saved yet waits on the phone for them.
    private func signInEnded() async { await leave(); problem = SomaError.signedOut.errorDescription }

    private func leave() async {
        room.end(nil)
        await core.close()
        work.forget(); talk.forget(); together.forget(); showYou = false; toast = nil
        plan = nil; settings = AccountSettings(); problem = nil; locked = nil; lastRefresh = .distantPast; email = ""; tab = .today; phase = .signedOut
        await account?.signOut()
    }

    // MARK: The plan

    /// The app came on screen: the plan first, then what missed work does to it, as on the website.
    func open() async {
        guard phase == .ready else { return }
        let due = Date().timeIntervalSince(lastRefresh) > 60
        if due { core.forgetSettings() }
        await load()
        await timer.sync()
        guard due, plan != nil, problem == nil else { return }
        locked = (try? await core.locked()) ?? nil
        guard locked == nil else { return }
        lastRefresh = Date()
        if (try? await core.refresh()) == true { await load() }
        await together.load()
    }

    /// Every few seconds on screen.
    func tick() async {
        guard phase == .ready else { return }
        await timer.sync()
        if let account, await account.session == nil, phase == .ready { await signInEnded() }
    }

    func checkAgain() async { lastRefresh = .distantPast; await open() }

    func load() async {
        guard phase == .ready, saving == 0 else { return }
        do {
            var s = try await core.open()
            if let demoColors { s.colors = demoColors }
            if s != settings { settings = s }
            Say.clock24 = s.timeFormat == "24h"
            let next = try await core.plan(from: 0, days: 7)
            guard saving == 0, phase == .ready else { return }
            if next.day(day) == nil || plan?.today != next.today { day = next.today }
            plan = next; problem = nil
        } catch SomaError.signedOut { await signInEnded() }
        catch { problem = (error as? SomaError ?? .failed("")).errorDescription }
    }

    /// Shown at once, then saved. If it can't be, it goes back and says so.
    func check(_ block: PlanBlock, done: Bool) async {
        guard block.canCheck, set(block, done) else { return }
        UIImpactFeedbackGenerator(style: done ? .medium : .light).impactOccurred()
        saving += 1
        var failure: String?
        do { try await core.check(block, done: done) }
        catch { failure = (error as? SomaError ?? .failed("")).errorDescription; _ = set(block, !done) }
        saving -= 1
        // One sitting done can take the next one off the plan.
        if failure == nil, saving == 0 { _ = try? await core.refresh() }
        await load()
        if let failure { problem = failure }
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

    // MARK: Getting around

    func canFocus(_ t: WorkTask) -> Bool { t.courseId != nil }
    func focus(on t: WorkTask) {
        tab = .focus; showYou = false
        guard timer.session == nil, let id = t.courseId else { return }
        Task { await timer.start(Course(id: id, name: t.course, color: t.color ?? "#42a5f5"), task: t.title) }
    }
    /// The core has something to say by itself.
    private func news(_ what: String, _ json: Data) {
        switch what {
        case "reply", "talk": talk.news(what, json)
        default: break
        }
    }
    /// Connecting Canvas, from anywhere.
    var showCanvas = false
    /// What Ask Soma should start with.
    var question: String?
    func ask(_ words: String) { question = words; showYou = false; tab = .soma }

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
