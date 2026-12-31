import ActivityKit
import Foundation
import Observation
import SomaKit
import UIKit

/// The one running timer: on this phone right away, then shared with the account so the website shows it too.
@MainActor @Observable final class FocusTimer {
    private(set) var session: FocusSession?
    private(set) var saving = false
    /// One being started, while the account is asked whether a timer already runs. The screen shows it right away.
    private(set) var starting: FocusSession?
    var showing: FocusSession? { session ?? starting }
    /// Something the student should know, in plain words.
    private(set) var problem: String?
    /// A session just ended: how long it was.
    var finished: Finished?
    struct Finished: Equatable, Identifiable { var seconds: Int, task: String, course: Course; var id: String { "\(task)\(seconds)" } }

    private let store: TimerStore
    private let userId: () async -> String?
    /// Goes up with every change here. A reading that began before one is out of date and thrown away.
    @ObservationIgnored private var revision = 0
    @ObservationIgnored private var writing = 0
    @ObservationIgnored private var activity: Activity<FocusAttributes>?
    @ObservationIgnored private var lockScreenWork: Task<Void, Never>?
    /// Sessions that ended here but haven't reached the account yet, oldest first. Kept until they do.
    @ObservationIgnored private(set) var unsaved: [Unsaved] = []
    struct Unsaved: Codable { var row: TimerSessionRow, active: ActiveTimerRow }

    @ObservationIgnored var school: () -> ColorSchool? = { nil }
    @ObservationIgnored var courseFor: (String) -> Course? = { _ in nil }
    @ObservationIgnored var onSaved: () -> Void = {}
    @ObservationIgnored var onStarted: () -> Void = {}

    private static let key = "focus.session", unsavedKey = "focus.unsaved", ownerKey = "focus.owner"
    private let disk: UserDefaults?

    /// `disk` nil keeps nothing (the demo).
    init(store: TimerStore, userId: @escaping () async -> String?, disk: UserDefaults?) {
        self.store = store; self.userId = userId; self.disk = disk
        session = read(Self.key); unsaved = read(Self.unsavedKey) ?? []
        activity = Activity<FocusAttributes>.activities.first
        ToggleFocusIntent.toggle = { [weak self] in await self?.toggle() }
        if session == nil { endActivity() }
    }

    // MARK: Buttons

    /// From a button that opens the timer's page: there's something to show before the account has answered.
    func begin(_ course: Course, task: String) {
        guard session == nil, starting == nil, !saving else { return }
        starting = FocusSession(course: course, task: task, at: Date())
        Task { await start(course, task: task); starting = nil }
    }

    func start(_ course: Course, task: String) async {
        guard session == nil, !saving else { return }
        problem = nil; finished = nil
        // Something may be running on the website: follow that instead of writing over it.
        await sync()
        guard session == nil else { problem = "A timer was already running, so Soma kept that one."; return }
        set(FocusSession(course: course, task: task, at: Date())); starting = nil
        startActivity(); onStarted()
        UIImpactFeedbackGenerator(style: .medium).impactOccurred()
        await send()
    }

    func toggle() async {
        guard var s = session, !saving else { return }
        if s.isPaused { s.resume(at: Date()) } else { s.pause(at: Date()) }
        set(s); updateActivity()
        UIImpactFeedbackGenerator(style: .light).impactOccurred()
        await send()
    }

    func finish(at end: Date? = nil) async {
        guard let s = session, !saving, let user = await userId() else { return }
        saving = true
        let now = end ?? Date(), row = s.finished(userId: user, at: now)
        var stopped = s; stopped.pause(at: now)
        unsaved.append(Unsaved(row: row, active: stopped.row(userId: user, now: Date()))); write(unsaved, Self.unsavedKey)
        set(nil); endActivity()
        finished = Finished(seconds: row.duration_seconds, task: s.task, course: s.course)
        UINotificationFeedbackGenerator().notificationOccurred(.success)
        await saveUnsaved()
        saving = false
    }

    /// The website's order: hold the shared timer, save the session, then clear the timer.
    /// Stopped at any point it can run again, and the session's id keeps it one row. A newer
    /// timer in the shared record (started while this phone was offline) is left alone.
    func saveUnsaved() async {
        guard !unsaved.isEmpty, writing == 0 else { return }
        writing += 1; defer { writing -= 1 }
        do { while let u = unsaved.first {
            let ours = try await store.active().map { abs($0.sessionStart.timeIntervalSince(u.active.sessionStart)) < 0.001 } ?? false
            if ours { try await store.save(active: u.active) }
            try await store.save(session: u.row)
            if ours { try await store.clearActive() }
            if !unsaved.isEmpty { unsaved.removeFirst() }
            write(unsaved, Self.unsavedKey); problem = nil
            onSaved()
        } } catch { problem = "Your focus time is safe on this phone. Soma will save it when you’re back online." }
    }

    // MARK: Every device

    /// Read the shared timer and follow it. Called when the app opens and every few seconds while it's on screen.
    func sync() async {
        if !unsaved.isEmpty { await saveUnsaved() }
        guard unsaved.isEmpty, writing == 0 else { return }
        if let s = session, let end = s.abandoned(at: Date()) { await finish(at: end); return }
        let began = revision
        guard let row = try? await Optional(store.active()) else { return }
        guard began == revision, writing == 0, unsaved.isEmpty else { return }
        guard let s = session else {
            if let row { adopt(FocusSession(shared: row, course: course(row))) }
            return
        }
        switch s.reconcile(with: row) {
        case .keep: break
        case .sendAgain: await send()
        case .stoppedElsewhere: set(nil); endActivity(); onSaved()
        case .replaced(let next): adopt(row.map { next.startedAt == s.startedAt ? next : FocusSession(shared: $0, course: course($0)) } ?? next)
        }
    }

    /// Whose timer this phone holds. Someone else signing in starts without it.
    func claim(_ user: String) {
        if disk?.string(forKey: Self.ownerKey) != user { clear() }
        disk?.set(user, forKey: Self.ownerKey)
    }

    func clear() { set(nil); unsaved = []; write(unsaved, Self.unsavedKey); problem = nil; finished = nil; endActivity() }

    // MARK: -

    private func course(_ row: ActiveTimerRow) -> Course { courseFor(row.subjectId) ?? Course(id: row.subjectId, name: row.subjectName ?? "Focus session", color: "#42a5f5") }
    private func adopt(_ s: FocusSession) {
        let same = s.startedAt == session?.startedAt
        set(s)
        if same { updateActivity() } else { endActivity(); startActivity() }
    }

    private func send() async {
        guard let s = session, let user = await userId() else { return }
        let began = revision
        writing += 1; defer { writing -= 1 }
        do {
            try await store.save(active: s.row(userId: user, now: Date()))
            guard began == revision, var now = session else { return }
            now.synced = true; now.seen = true
            session = now; write(now, Self.key); problem = nil
        } catch { problem = "The timer is running on this phone. It will reach your other devices when you’re back online." }
    }

    private func set(_ s: FocusSession?) { revision += 1; session = s; write(s, Self.key) }
    private func read<T: Decodable>(_ key: String) -> T? { disk?.data(forKey: key).flatMap { try? JSONDecoder().decode(T.self, from: $0) } }
    private func write<T: Encodable>(_ value: T?, _ key: String) { disk?.set(value.flatMap { try? JSONEncoder().encode($0) }, forKey: key) }

    // MARK: Lock Screen

    private var state: FocusAttributes.ContentState? { session.map { .init(clockStart: $0.clockStart, pausedAt: $0.isPaused ? $0.banked : nil) } }
    private func startActivity() {
        guard let s = session, let state, ActivityAuthorizationInfo().areActivitiesEnabled else { return }
        activity = try? Activity.request(attributes: FocusAttributes(course: s.course.name, task: s.task, courseColor: s.course.color, school: school()?.rawValue), content: .init(state: state, staleDate: nil))
    }
    private func updateActivity() {
        guard let id = activity?.id, let state else { return }
        lockScreen { await Self.each([id]) { await $0.update(.init(state: state, staleDate: nil)) } }
    }
    private func endActivity() {
        // Only the ones there now: a new timer may put its own up right after this.
        let ids = Activity<FocusAttributes>.activities.map(\.id)
        activity = nil
        guard !ids.isEmpty else { return }
        lockScreen { await Self.each(ids) { await $0.end(nil, dismissalPolicy: .immediate) } }
    }
    /// One change at a time, in order, so a quick pause and resume can't land the wrong way round.
    private func lockScreen(_ change: @escaping @Sendable () async -> Void) {
        let before = lockScreenWork
        lockScreenWork = Task.detached { await before?.value; await change() }
    }
    private nonisolated static func each(_ ids: [String], _ change: @Sendable (Activity<FocusAttributes>) async -> Void) async {
        for a in Activity<FocusAttributes>.activities where ids.contains(a.id) { await change(a) }
    }
}

/// The demo's timer: nothing leaves the phone.
actor DemoTimerStore: TimerStore {
    private var row: ActiveTimerRow?
    func active() async throws -> ActiveTimerRow? { row }
    func save(active r: ActiveTimerRow) async throws { row = r }
    func clearActive() async throws { row = nil }
    func save(session row: TimerSessionRow) async throws {}
}
