import Foundation
import Observation
import SomaKit

/// Everything on Today besides the plan itself: what moved, loose ends, habits, the brain dump, and changing a block.
/// The rules are the website's (src/native/day.ts).
@MainActor @Observable final class DayModel {
    private(set) var changes: Changes?
    private(set) var habits: Habits?
    private(set) var dump: [DumpItem]?
    /// A block is being saved and the rest placed around it.
    private(set) var busy = false
    var problem: String?
    @ObservationIgnored private let core: SomaCore
    @ObservationIgnored var changed: () async -> Void = {}
    @ObservationIgnored var say: (Toast) -> Void = { _ in }

    init(core: SomaCore) { self.core = core }
    func forget() { changes = nil; habits = nil; dump = nil; problem = nil }

    static func words(_ e: Error) -> String { (e as? SomaError ?? .failed("")).errorDescription ?? "" }

    func load() async {
        habits = (try? await core.ask("habits")) ?? habits
        dump = (try? await core.ask("dump")) ?? dump
    }
    func loadChanges() async { show(await readChanges()) }
    /// Read apart from shown, so what sits above the plan appears with it and doesn't push it down later.
    func readChanges() async -> Changes? { try? await core.ask("changes") }
    func show(_ c: Changes?) { if let c, c != changes { changes = c } }

    // MARK: Blocks

    struct Edit: Encodable, Equatable { var id: String?, was: String?, title = "", courseId: String?, event = false, day = "", start: String?, minutes = 60 }
    /// Nil when it's saved, else what to say.
    private func act(_ words: String?, _ run: () async throws -> Void) async -> String? {
        guard !busy else { return nil }
        busy = true; defer { busy = false }
        do { try await run(); await changed(); await loadChanges(); if let words { say(Toast(words: words)) }; return nil }
        catch { if case SomaError.changedElsewhere = error { await changed() }; return Self.words(error) }
    }
    func save(_ e: Edit) async -> String? { await act(e.id == nil ? "On your plan" : e.start == nil ? "Saved" : "Saved. It stays at that time.") { try await core.tell("blockSave", e) } }
    /// Somewhere else on the day's timeline.
    func move(_ b: PlanBlock, to start: Date) async {
        problem = await save(Edit(id: b.id, was: b.day, title: b.task, courseId: b.subjectId, event: b.event, day: Moment.day(start), start: Self.hm(start), minutes: max(5, b.minutes)))
    }
    func remove(_ b: PlanBlock, task: Bool) async -> String? { await act(task ? "Deleted: \(b.task)" : b.event ? "Removed" : "Off your plan. It’s still in Work.") { try await core.tell("blockRemove", b.id, b.day, task) } }
    func pin(_ b: PlanBlock, _ on: Bool) async -> String? { await act(on ? "Pinned. Soma won’t move it." : "Soma can move it again") { try await core.tell("blockPin", b.id, b.day, on) } }
    func skip(_ b: PlanBlock, _ on: Bool) async -> String? { await act(on ? "Skipping it. Soma can use that time." : "Back on your plan") { try await core.tell("eventSkip", b.id, b.day, on) } }

    static func hm(_ d: Date) -> String { let c = Calendar.current.dateComponents([.hour, .minute], from: d); return String(format: "%02d:%02d", c.hour!, c.minute!) }

    // MARK: What Soma moved

    private func answer(_ words: String?, _ name: String, _ arguments: any Encodable...) async {
        guard !busy else { return }
        busy = true; defer { busy = false }
        do {
            let next: Changes
            switch arguments.count { case 1: next = try await core.ask(name, arguments[0]); default: next = try await core.ask(name, arguments[0], arguments[1]) }
            changes = next; await changed(); if let words { say(Toast(words: words)) }; problem = nil
        } catch { problem = Self.words(error) }
    }
    func undo(_ m: Changes.Move) async { await answer("Back where it was", "moveUndo", m.id) }
    func leave(_ l: Changes.Loose) async { await answer(nil, "looseEnd", l.id, false) }
    func shorten(_ l: Changes.Loose) async { await answer("Shortened to fit", "looseEnd", l.id, true) }
    func ahead(_ yes: Bool) async { await answer(yes ? "On today’s plan" : nil, "aheadAnswer", yes) }

    // MARK: Habits

    func toggle(_ h: Habits.Habit, _ day: String) async {
        let before = habits
        if let i = habits?.items.firstIndex(where: { $0.id == h.id }) { if h.done.contains(day) { habits?.items[i].done.removeAll { $0 == day }; Tap.light() } else { habits?.items[i].done.append(day); Tap.done() } }
        do { habits = try await core.ask("habitDay", h.id, day) } catch { habits = before; problem = Self.words(error) }
    }
    func save(habit id: String?, _ title: String, _ perWeek: Int) async -> String? { do { habits = try await core.ask("habitSave", id, title, perWeek); return nil } catch { return Self.words(error) } }
    func remove(habit id: String) async -> String? { do { habits = try await core.ask("habitRemove", id); return nil } catch { return Self.words(error) } }

    // MARK: Brain dump

    func jot(_ text: String) async -> Bool { do { dump = try await core.ask("dumpAdd", text); Tap.light(); return true } catch { problem = Self.words(error); return false } }
    func drop(_ item: DumpItem) async {
        let before = dump
        dump?.removeAll { $0.id == item.id }
        do { dump = try await core.ask("dumpRemove", item.id) } catch { dump = before; problem = Self.words(error) }
    }
}
