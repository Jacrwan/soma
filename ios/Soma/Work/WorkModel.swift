import Foundation
import Observation
import SwiftUI
import SomaKit

/// Tasks, deadlines and grades: what's on screen, and every change to it. The rules are the website's (src/native/work.ts).
@MainActor @Observable final class WorkModel {
    enum Page: Hashable { case tasks, deadlines, grades }
    var page: Page = .tasks
    private(set) var tasks: Work?
    private(set) var deadlines: Deadlines?
    private(set) var grades: [CourseGrade]?
    var problem: String?
    /// The task they just made, which Today shows however far off it's due.
    var added: String?
    /// Something is being saved and placed.
    private(set) var busy = 0
    @ObservationIgnored private let core: SomaCore
    @ObservationIgnored var changed: () -> Void = {}
    @ObservationIgnored var cheer: () -> Void = {}
    @ObservationIgnored var say: (Toast) -> Void = { _ in }

    init(core: SomaCore) { self.core = core }
    func forget() { tasks = nil; deadlines = nil; grades = nil; problem = nil; added = nil; page = .tasks }

    private func attempt(_ run: () async throws -> Void) async {
        do { try await run(); problem = nil }
        catch is CancellationError {} catch { problem = (error as? SomaError ?? .failed("")).errorDescription }
    }

    func loadTasks() async { guard busy == 0 else { return }; await attempt { let next: Work = try await core.ask("tasks"); if busy == 0 { tasks = next } } }
    func loadDeadlines() async { guard busy == 0 else { return }; await attempt { let next: Deadlines = try await core.ask("deadlines"); if busy == 0 { deadlines = next } } }
    func loadGrades() async { await attempt { grades = try await core.ask("grades") } }
    func load() async { switch page { case .tasks: await loadTasks(); case .deadlines: await loadDeadlines(); case .grades: await loadGrades() } }

    // MARK: Tasks

    struct Act: Encodable { var `do`: String, id: String; var priority: Priority?, minutes: Int?, sitting: String?, start: Date?, on: Bool?, to: Int? }

    /// Shown at once where that's possible, saved, then the whole list as Soma placed it.
    private func act(_ a: Act, saying words: String? = nil, undo: Toast? = nil, after beat: Duration? = nil, at once: @escaping (inout Work) -> Void = { _ in }) async {
        let before = tasks
        // Saving starts now either way; only what's on screen waits for a `beat`.
        func show() { if var now = tasks { once(&now); tasks = now } }
        var later: Task<Void, Never>?
        if let beat { later = Task { try? await Task.sleep(for: beat); withAnimation(.snappy(duration: 0.3)) { show() } } } else { show() }
        busy += 1
        do {
            let answer: Result<Work, any Error>
            do { answer = .success(try await core.ask("taskAct", a)) } catch { answer = .failure(error) }
            await later?.value
            let next = try answer.get()
            busy -= 1; problem = nil
            if busy == 0 { tasks = next }
            if let note = next.note { say(Toast(words: note)) } else if let undo { say(undo) } else if let words { say(Toast(words: words)) }
            changed()
        } catch { busy -= 1; tasks = before; problem = (error as? SomaError ?? .failed("")).errorDescription }
    }
    /// Being checked off: still in its place while its check draws.
    private(set) var finishing: Set<String> = []
    func done(_ t: WorkTask) async {
        guard finishing.insert(t.id).inserted else { return }
        defer { finishing.remove(t.id) }
        Tap.done(); cheer()
        await act(Act(do: "done", id: t.id), undo: Toast(words: "Done: \(t.title)", undo: ("Undo", { [weak self] in Task { await self?.act(Act(do: "undo", id: t.id), saying: "Back on your list") } })), after: .seconds(0.5)) { w in w.dated.removeAll { $0.id == t.id }; w.undated.removeAll { $0.id == t.id } }
    }
    func set(_ priority: Priority?, for t: WorkTask) async { await act(Act(do: "priority", id: t.id, priority: priority), saying: priority.map { "\($0.name) priority" } ?? "Soma decides the priority") { w in
        for i in w.dated.indices where w.dated[i].id == t.id { w.dated[i].priority = priority }
        for i in w.undated.indices where w.undated[i].id == t.id { w.undated[i].priority = priority }
    } }
    func pin(_ sitting: WorkTask.Sitting, _ on: Bool, of t: WorkTask) async { await act(Act(do: "pin", id: t.id, sitting: sitting.id, on: on)) { w in
        for i in w.dated.indices where w.dated[i].id == t.id { for j in w.dated[i].sittings.indices where w.dated[i].sittings[j].id == sitting.id { w.dated[i].sittings[j].pinned = on } }
    } }
    func move(_ sitting: WorkTask.Sitting, to start: Date, minutes: Int, of t: WorkTask) async { await act(Act(do: "when", id: t.id, minutes: minutes, sitting: sitting.id, start: start), saying: "Moved. It stays at that time.") }
    func schedule(_ t: WorkTask, _ on: Bool = true) async { await act(Act(do: t.due == nil ? "place" : "managed", id: t.id, on: on), saying: on ? "On your plan" : "Soma stopped scheduling it") }
    func move(_ t: WorkTask, to place: Int) async { await act(Act(do: "move", id: t.id, to: place)) { w in
        guard let from = w.dated.firstIndex(where: { $0.id == t.id }) else { return }
        let task = w.dated.remove(at: from); w.dated.insert(task, at: min(place, w.dated.count))
    } }
    func delete(_ t: WorkTask) async { await act(Act(do: "delete", id: t.id), saying: "Deleted: \(t.title)") { w in w.dated.removeAll { $0.id == t.id }; w.undated.removeAll { $0.id == t.id } } }

    /// Nil when it's saved, else what to say.
    func save(_ draft: TaskDraft) async -> String? {
        busy += 1; defer { busy -= 1 }
        do {
            let next: Work = try await core.ask("taskSave", draft)
            tasks = next; if draft.id == nil { added = next.saved }; changed()
            let at = next.all.first { $0.id == next.saved }?.sittings.first?.start
            say(Toast(words: at.map { "Saved. Next up \(Say.when($0))." } ?? "Saved"))
            Tap.good()
            Task { await loadDeadlines() }
            return nil
        } catch { return (error as? SomaError ?? .failed("")).errorDescription }
    }
    func guess(_ title: String, _ course: String?) async -> Int? { try? await core.ask("taskGuess", title, course) }

    // MARK: Deadlines

    func set(_ status: Deadlines.Item.Status, for item: Deadlines.Item) async {
        let before = deadlines
        if let i = deadlines?.items.firstIndex(where: { $0.key == item.key }) { deadlines?.items[i].status = status }
        if status == .done { Tap.done(); cheer() }
        busy += 1
        do {
            let next: Deadlines = try await core.ask("deadlineStatus", item.key, status)
            busy -= 1; problem = nil
            if busy == 0 { deadlines = next }
            if status == .done { say(Toast(words: "Done: \(item.title)", undo: ("Undo", { [weak self] in Task { await self?.set(item.status == .done ? .notStarted : item.status, for: item) } }))) }
            changed(); if tasks != nil { Task { await loadTasks() } }
        } catch { busy -= 1; deadlines = before; problem = (error as? SomaError ?? .failed("")).errorDescription }
    }
    func sort(_ item: Deadlines.Item, handIn: Bool) async {
        guard let id = item.taskId else { return }
        await attempt { deadlines = try await core.ask("sortDeadline", id, handIn) }
    }
    func readCanvas() async { await attempt { deadlines = try await core.ask("readCanvas") } }

    // MARK: Grades

    struct GradeAct: Encodable {
        var `do`: String, key: String
        var id: String?, name: String?, score: Double?, max: Double?, categoryId: String?, item: String?
        var points: Bool?, categories: [Grading.Row]?, scale: [CourseGrade.Step]?
    }
    func grade(_ a: GradeAct) async -> String? {
        do { grades = try await core.ask("gradeAct", a); return nil }
        catch { return (error as? SomaError ?? .failed("")).errorDescription }
    }
    func star(_ c: CourseGrade) async {
        if let i = grades?.firstIndex(where: { $0.key == c.key }) { grades?[i].starred.toggle() }
        Tap.light()
        if let words = await grade(GradeAct(do: "star", key: c.key)) { problem = words; await loadGrades() }
    }
    struct Paper: Decodable, Identifiable, Equatable { var id: String, name: String }
    func syllabi(_ key: String) async -> [Paper] { (try? await core.ask("syllabi", key)) ?? [] }
    struct From: Encodable { var document: String?, text: String?, canvas: Bool? }
    func grading(_ key: String, from: From) async throws -> Grading { try await core.ask("gradingFrom", key, from) }
}

/// Days and times as Soma says them.
@MainActor enum Say {
    static var clock24 = false
    static func clock(_ date: Date) -> String {
        let f = DateFormatter(); f.locale = Locale(identifier: "en_US_POSIX"); f.dateFormat = clock24 ? "HH:mm" : "h:mm a"
        return f.string(from: date)
    }
    static func day(_ date: Date, now: Date = Date()) -> String {
        let c = Calendar.current, n = c.dateComponents([.day], from: c.startOfDay(for: now), to: c.startOfDay(for: date)).day ?? 0
        switch n {
        case 0: return "today"
        case 1: return "tomorrow"
        case -1: return "yesterday"
        case 2...6: return date.formatted(.dateTime.weekday(.wide))
        default: return date.formatted(.dateTime.weekday(.abbreviated).month(.abbreviated).day())
        }
    }
    /// "today at 4:00 PM"
    static func when(_ date: Date) -> String { "\(day(date)) at \(clock(date))" }
    static func capital(_ s: String) -> String { s.prefix(1).uppercased() + s.dropFirst() }
}
