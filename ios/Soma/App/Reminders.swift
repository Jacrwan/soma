import ActivityKit
import BackgroundTasks
import Foundation
import Observation
import SomaKit
import UIKit
import UserNotifications

/// Every notification Soma sends. All of them are made on this phone: when it's time to study from the plan it last read, and
/// news from Together when iOS lets the app look. Nothing is pushed from a server.
@MainActor @Observable final class Reminders: NSObject, UNUserNotificationCenterDelegate {
    /// Minutes before a block, or nil for none.
    private(set) var lead: Int? = UserDefaults.standard.object(forKey: "reminders.lead") as? Int
    /// A friend started studying; their school is behind for the week.
    private(set) var friends = UserDefaults.standard.bool(forKey: "reminders.friends")
    private(set) var land = UserDefaults.standard.bool(forKey: "reminders.land")
    /// In the evening: a streak that could end, and a look at tomorrow.
    private(set) var streak = UserDefaults.standard.bool(forKey: "reminders.streak")
    private(set) var tomorrow = UserDefaults.standard.bool(forKey: "reminders.tomorrow")
    var on: Bool { lead != nil || friends || land || streak || tomorrow }
    /// They turned something on or off, or answered the offer on Today, so it isn't made again.
    private(set) var decided = UserDefaults.standard.bool(forKey: "reminders.decided")
    /// Whether Today may offer them.
    var offers: Bool { real && !decided && !on }

    enum Answer { case started, moved(String), no(String) }
    @ObservationIgnored var act: (StudyPress, StudyTime) async -> Answer = { _, _ in .no("") }
    @ObservationIgnored var open: (News.Place?, String?) -> Void = { _, _ in }
    @ObservationIgnored var school: () -> ColorSchool? = { nil }
    @ObservationIgnored var clock: (Date) -> String = { _ in "" }

    @ObservationIgnored private let real: Bool
    @ObservationIgnored private var said = UserDefaults.standard.data(forKey: "reminders.said").flatMap { try? JSONDecoder().decode(News.Said.self, from: $0) } ?? News.Said()
    @ObservationIgnored private var work: Task<Void, Never>?
    @ObservationIgnored private var evening: Task<Void, Never>?
    /// Cards whose button is being answered: they say how it went before they leave.
    @ObservationIgnored private var pressed: Set<String> = []
    /// Tests: the next block is due this many seconds after it's first seen.
    @ObservationIgnored var rush: Double?
    @ObservationIgnored private var rushed: [String: Date] = [:]
    @ObservationIgnored private var calendar = Calendar.current
    nonisolated static let look = "app.somastudy.look"
    nonisolated private static let prefix = "block.", night = "night."
    private enum Name { static let study = "study", night = "night" }

    /// The made-up student never sets one.
    init(real: Bool) {
        self.real = real
        super.init()
        guard real else { return }
        let center = UNUserNotificationCenter.current()
        center.delegate = self
        center.setNotificationCategories([UNNotificationCategory(identifier: Name.study, actions: [
            UNNotificationAction(identifier: StudyPress.start.rawValue, title: "Start focus", options: [.foreground]),
            UNNotificationAction(identifier: StudyPress.push.rawValue, title: "Push back 15 minutes"),
            UNNotificationAction(identifier: StudyPress.later.rawValue, title: "Reschedule"),
        ], intentIdentifiers: []), UNNotificationCategory(identifier: Name.night, actions: [
            UNNotificationAction(identifier: StudyPress.day.rawValue, title: "Move it"),
            UNNotificationAction(identifier: "keep", title: "Leave it there"),
        ], intentIdentifiers: [])])
        StudyIntent.act = { [weak self] in await self?.press($0, $1) }
    }

    // MARK: Settings

    /// False when the phone doesn't allow notifications.
    private func allowed() async -> Bool {
        guard real else { return true }
        return (try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound])) ?? false
    }
    func set(lead minutes: Int?) async -> Bool {
        decide()
        if minutes != nil, !(await allowed()) { return false }
        lead = minutes; UserDefaults.standard.set(minutes, forKey: "reminders.lead"); return true
    }
    func set(friends on: Bool) async -> Bool {
        decide()
        if on, !(await allowed()) { return false }
        friends = on; UserDefaults.standard.set(on, forKey: "reminders.friends"); return true
    }
    func set(land on: Bool) async -> Bool {
        decide()
        if on, !(await allowed()) { return false }
        land = on; UserDefaults.standard.set(on, forKey: "reminders.land"); return true
    }
    func set(streak on: Bool) async -> Bool {
        decide()
        if on, !(await allowed()) { return false }
        streak = on; UserDefaults.standard.set(on, forKey: "reminders.streak"); return true
    }
    func set(tomorrow on: Bool) async -> Bool {
        decide()
        if on, !(await allowed()) { return false }
        tomorrow = on; UserDefaults.standard.set(on, forKey: "reminders.tomorrow"); return true
    }
    /// The offer on Today: the three about their own day, in one tap.
    func accept() async -> Bool {
        guard await set(lead: lead ?? 0) else { return false }
        _ = await set(streak: true); return await set(tomorrow: true)
    }
    func decide() { decided = true; UserDefaults.standard.set(true, forKey: "reminders.decided") }
    /// Signed out: nothing of theirs rings, or stays on the Lock Screen.
    func clear() {
        lead = nil; friends = false; land = false; streak = false; tomorrow = false; decided = false; said = News.Said()
        for k in ["lead", "friends", "land", "streak", "tomorrow", "decided", "said"] { UserDefaults.standard.removeObject(forKey: "reminders.\(k)") }
        plan(nil); nights(nil, plan: nil)
        if real { UNUserNotificationCenter.current().removeAllDeliveredNotifications() }
    }

    // MARK: Time to study

    /// Whether this iPhone can put a card on the Lock Screen at a set time (from iOS 26).
    nonisolated static var cards: Bool { if #available(iOS 26, *) { ActivityAuthorizationInfo().areActivitiesEnabled } else { false } }

    /// Called whenever the plan was read, so a block that moved rings at its new time. The next three get a card with buttons,
    /// the rest a notification with the same ones. iOS only takes new cards while the app is open or one of them was pressed.
    func plan(_ plan: Plan?, running: String? = nil) {
        guard real else { return }
        var due = lead.map { StudyTime.due(plan, lead: $0, now: Date()) } ?? []
        if let running { due.removeAll { $0.study.task == running } }
        if let rush, let first = due.first { let at = rushed["\(first.study)"] ?? Date().addingTimeInterval(rush); rushed["\(first.study)"] = at; due[0].at = at }
        let open = lead == nil ? [] : (plan?.days ?? []).flatMap(\.blocks).compactMap(StudyTime.init).filter { $0.end > Date() && $0.task != running }
        let may = UIApplication.shared.applicationState == .active || !pressed.isEmpty, pressed = pressed, school = school()?.rawValue, before = work, lead = lead ?? 0
        let made = due.map { d in (d.at, d.study, clock(d.study.start)) }
        work = Task {
            await before?.value
            let carded = await Self.cards(made, open: open, may: may, pressed: pressed, school: school, lead: lead)
            await Self.ring(made.filter { !carded.contains($0.1.id) }, lead: lead)
        }
    }
    /// Until what was asked for last is in place.
    private func settled() async { await work?.value }

    /// Takes down the cards that aren't right anymore and puts up the next ones. Answers with the blocks that have one.
    private nonisolated static func cards(_ due: [(Date, StudyTime, String)], open: [StudyTime], may: Bool, pressed: Set<String>, school: String?, lead: Int) async -> Set<String> {
        var have: Set<String> = []
        for a in Activity<StudyAttributes>.activities where !pressed.contains(a.attributes.study.id) {
            let waiting = if #available(iOS 26, *) { a.activityState == .pending } else { false }
            // One that's up stays until its block is over, done, moved or started.
            let right = waiting ? due.contains { $0.1 == a.attributes.study && abs($0.0.timeIntervalSince(a.attributes.at)) < 1 } : open.contains(a.attributes.study)
            if right, !have.contains(a.attributes.study.id) { have.insert(a.attributes.study.id) } else { await a.end(nil, dismissalPolicy: .immediate) }
        }
        guard may, cards, #available(iOS 26, *) else { return have }
        for (at, study, clock) in due.prefix(3) where !have.contains(study.id) && at > Date().addingTimeInterval(2) {
            let title = lead == 0 ? "Time for \(study.title)" : "\(study.title) in \(lead) minutes", body = "\(clock), \(Length.short(minutes: study.minutes)) of \(study.course)"
            let made = try? Activity.request(attributes: StudyAttributes(study: study, at: at, school: school, clock: clock), content: .init(state: .init(), staleDate: study.end), pushType: nil, style: .standard,
                                             alertConfiguration: AlertConfiguration(title: "\(title)", body: "\(body)", sound: .default), start: at)
            // Too many already, here or in other apps: a notification says it instead.
            guard made != nil else { break }
            have.insert(study.id)
        }
        return have
    }
    private nonisolated static func ring(_ due: [(Date, StudyTime, String)], lead: Int) async {
        let center = UNUserNotificationCenter.current()
        center.removePendingNotificationRequests(withIdentifiers: await center.pendingNotificationRequests().map(\.identifier).filter { $0.hasPrefix(prefix) })
        for (at, study, clock) in due {
            let c = UNMutableNotificationContent()
            c.title = lead == 0 ? "Time for \(study.title)" : "\(study.title) in \(lead) minutes"
            c.body = "\(clock), \(Length.short(minutes: study.minutes)) of \(study.course)"
            c.sound = .default; c.threadIdentifier = "plan"; c.categoryIdentifier = Name.study; c.interruptionLevel = .active
            if let d = try? JSONEncoder().encode(study) { c.userInfo = ["study": d] }
            let parts = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute, .second], from: at)
            try? await center.add(UNNotificationRequest(identifier: prefix + study.id, content: c, trigger: UNCalendarNotificationTrigger(dateMatching: parts, repeats: false)))
        }
    }

    /// A button on a card.
    private func press(_ what: StudyPress, _ id: String) async {
        guard let study = Activity<StudyAttributes>.activities.first(where: { $0.attributes.study.id == id && ($0.activityState == .active || $0.activityState == .stale) })?.attributes.study, pressed.insert(id).inserted else { return }
        defer { pressed.remove(id) }
        await Self.card(study, .init(note: what == .start ? nil : "Finding it a new time", busy: true), over: nil)
        let answer = await act(what, study)
        await settled()
        switch answer {
        case .started: await Self.card(study, .init(busy: true), over: 0)
        case .moved(let words): await Self.card(study, .init(note: words, busy: true), over: 8)
        case .no(let words): await Self.card(study, .init(note: words), over: nil)
        }
    }
    private nonisolated static func card(_ study: StudyTime, _ state: StudyAttributes.ContentState, over: Double?) async {
        // Not one that's waiting: a block that moved may already have its next.
        for a in Activity<StudyAttributes>.activities where a.attributes.study == study && (a.activityState == .active || a.activityState == .stale) {
            let content = ActivityContent(state: state, staleDate: study.end)
            if let over { await a.end(content, dismissalPolicy: over == 0 ? .immediate : .after(Date().addingTimeInterval(over))) } else { await a.update(content) }
        }
    }

    // MARK: The evening

    /// `study`: the block "Move it" would move.
    private struct Evening: Sendable { var id: String, at: Date, note: Nights.Note, day: String?, study: Data? }
    /// The streak at eight, a look at tomorrow at nine, set a few evenings ahead. Read again whenever the plan was, so what's said is still so.
    func nights(_ n: Nights?, plan: Plan?, studying: Bool = false) {
        guard real else { return }
        var notes: [Evening] = []
        func add(_ id: String, _ at: Date, _ note: Nights.Note, day: String? = nil, study: Data? = nil) {
            // Tests: a few seconds from now, one after the other.
            notes.append(Evening(id: Self.night + id, at: rush.map { Date().addingTimeInterval($0 * Double(notes.count + 1)) } ?? at, note: note, day: day, study: study))
        }
        if let n, streak, let at = n.streakEnds(now: Date(), studying: studying) { add("streak", at, n.streakNote(on: at)) }
        if let n, tomorrow { for e in n.evenings {
            // Without the block at hand there's nothing to move, so no question either.
            let study = e.offer.flatMap { o in plan?.day(e.day)?.blocks.first { $0.id == o.id } }.flatMap(StudyTime.init), info = study.flatMap { try? JSONEncoder().encode($0) }
            var e = e; if info == nil { e.offer = nil }
            guard let at = Nights.time(before: e), at > Date() || rush != nil, let note = Nights.note(e, clock: clock, weekday: { $0.formatted(.dateTime.weekday(.wide)) }) else { continue }
            add(e.day, at, note, day: e.day, study: info)
        } }
        let before = evening
        evening = Task { [notes] in await before?.value; await Self.set(notes) }
    }
    /// They started: tonight's word about the streak isn't needed. It comes back with the next read if nothing was logged.
    func studying() { if real { UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: [Self.night + "streak"]); UNUserNotificationCenter.current().removeDeliveredNotifications(withIdentifiers: [Self.night + "streak"]) } }
    private nonisolated static func set(_ notes: [Evening]) async {
        let center = UNUserNotificationCenter.current()
        center.removePendingNotificationRequests(withIdentifiers: await center.pendingNotificationRequests().map(\.identifier).filter { $0.hasPrefix(night) })
        for n in notes {
            let c = UNMutableNotificationContent()
            c.title = n.note.title; c.body = n.note.body; c.sound = .default; c.threadIdentifier = Name.night; c.interruptionLevel = .active
            if let day = n.day { c.userInfo = ["place": News.Place.day.rawValue, "day": day] }
            if let study = n.study { c.userInfo["study"] = study; c.categoryIdentifier = Name.night }
            let parts = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute, .second], from: n.at)
            try? await center.add(UNNotificationRequest(identifier: n.id, content: c, trigger: UNCalendarNotificationTrigger(dateMatching: parts, repeats: false)))
        }
    }

    // MARK: News from Together

    /// Ask iOS to wake the app for a look. It decides when: often for an app that's opened often, hours apart for one that isn't.
    func arrange() {
        guard real, on else { return }
        let r = BGAppRefreshTaskRequest(identifier: Self.look)
        r.earliestBeginDate = Date().addingTimeInterval(15 * 60)
        try? BGTaskScheduler.shared.submit(r)
    }
    #if DEBUG
    /// Tests: nothing was said yet, and it's the middle of the day wherever the tests run.
    func fresh() {
        said = News.Said()
        let hour = Calendar(identifier: .gregorian).dateComponents(in: .gmt, from: Date()).hour ?? 12
        calendar.timeZone = TimeZone(secondsFromGMT: (12 - hour) * 3600) ?? .current
    }
    #endif
    /// They saw who's studying in the app itself.
    func saw(_ people: [Person]) { News.seen(people, said: &said, now: Date(), calendar: calendar); keep() }
    func tell(friends people: [Person]) async { if friends, let n = News.friends(people, said: &said, now: Date(), calendar: calendar) { await send(n) } }
    func tell(race: Race) async { if land, let n = News.land(race, said: &said, now: Date(), calendar: calendar) { await send(n) } }
    private func keep() { UserDefaults.standard.set(try? JSONEncoder().encode(said), forKey: "reminders.said") }
    private func send(_ n: News) async {
        keep()
        await post(n.id, n.title, n.body, info: ["place": n.place.rawValue])
    }
    /// `quiet`: the answer to a button they just pressed. Shown, without a sound.
    private func post(_ id: String, _ title: String, _ body: String, info: [String: String] = [:], quiet: Bool = false) async {
        let c = UNMutableNotificationContent()
        c.title = title; c.body = body; c.userInfo = info; c.sound = quiet ? nil : .default; c.interruptionLevel = .active
        try? await UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: id, content: c, trigger: nil))
    }

    // MARK: Pressed

    /// The app is open already, so only the time to study shows over it.
    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent n: UNNotification) async -> UNNotificationPresentationOptions { n.request.content.userInfo["study"] == nil ? [] : [.banner, .sound] }
    /// With the handler, not async: iOS takes the app's picture when this ends, and stops the app if that isn't on the main thread.
    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive r: UNNotificationResponse, withCompletionHandler done: @escaping () -> Void) {
        let info = r.notification.request.content.userInfo, study = (info["study"] as? Data).flatMap { try? JSONDecoder().decode(StudyTime.self, from: $0) }
        let action = r.actionIdentifier, place = (info["place"] as? String).flatMap(News.Place.init), day = info["day"] as? String
        nonisolated(unsafe) let done = done
        Task { @MainActor in await answered(action, study, place, day); done() }
    }
    private func answered(_ action: String, _ study: StudyTime?, _ place: News.Place?, _ day: String?) async {
        guard action != "keep" else { return }
        guard let study, let what = StudyPress(rawValue: action) else { open(place, day); return }
        switch await act(what, study) {
        case .started: break
        case .moved(let words): await post("moved.\(study.id)", study.title, words, quiet: true)
        case .no(let words): await post("moved.\(study.id)", study.title, words)
        }
        await settled()
    }
}
