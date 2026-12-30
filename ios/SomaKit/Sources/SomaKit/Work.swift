import Foundation

/// Tasks, deadlines and grades as src/native/work.ts answers them, key for key.
public enum Priority: String, Codable, CaseIterable, Sendable {
    case high, medium, low
    public var name: String { switch self { case .high: "High"; case .medium: "Medium"; case .low: "Low" } }
}

public struct Work: Codable, Equatable, Sendable {
    public var dated: [WorkTask]
    public var undated: [WorkTask]
    public var courses: [Course]
    /// Something the student should know about what was just saved.
    public var note: String?
    /// The id of what was just added or changed.
    public var saved: String?

    public var all: [WorkTask] { dated + undated }
}

public struct WorkTask: Codable, Equatable, Identifiable, Sendable {
    public struct Sitting: Codable, Equatable, Identifiable, Sendable { public var id: String, start: Date, end: Date, pinned: Bool, started: Bool, step: String? }
    public struct Step: Codable, Equatable, Identifiable, Sendable {
        public var id: String, title: String, minutes: Int, done: Bool
        public init(id: String, title: String, minutes: Int, done: Bool = false) { self.id = id; self.title = title; self.minutes = minutes; self.done = done }
    }
    public enum Standing: String, Codable, Sendable { case scheduled, missed, none }

    public var id: String, title: String, course: String
    public var courseId: String?, color: String?
    /// When it's due for them: their own deadline when they set one, else the posted one.
    public var due: Date?
    public var dueHasTime: Bool
    public var posted: Date?
    public var myDue: Bool
    /// From Canvas or a course's site: its name and posted date aren't theirs to change.
    public var imported: Bool
    public var priority: Priority?
    public var autoPriority: Priority
    public var why: String
    public var total: Int, left: Int, logged: Int
    public var basis: String?
    public var guess: Bool
    public var managed: Bool
    /// Minutes that don't fit before it's due.
    public var short: Int
    public var finishBy: Date?
    public var status: Standing
    public var statusAt: Date?
    public var tags: [String]
    public var sittings: [Sitting]
    public var steps: [Step]
    /// How Soma split it by itself. Changing one turns them into steps.
    public var parts: [Step]
    public var count: Int?
    public var from: String?, until: String?

    public var level: Priority { priority ?? autoPriority }
    public func isOverdue(at now: Date) -> Bool { due.map { $0 < now } ?? false }
}

/// What saving a task sends: the website's Task details, field for field.
public struct TaskDraft: Codable, Equatable, Sendable {
    public var id: String?, title = "", courseId: String?
    /// "YYYY-MM-DDTHH:MM" on the student's own clock.
    public var due = ""
    public var minutes = 60
    public var count: Int?, from: String?, until: String?
    public var steps: [WorkTask.Step] = []
    public var priority: Priority?
    public var assignmentId: Int?, posted: String?
    public init() {}

    public static func local(_ date: Date, calendar: Calendar = .current) -> String {
        let c = calendar.dateComponents([.hour, .minute], from: date)
        return "\(Moment.day(date, calendar: calendar))T\(String(format: "%02d:%02d", c.hour!, c.minute!))"
    }
}

public struct Deadlines: Codable, Equatable, Sendable {
    public struct Item: Codable, Equatable, Identifiable, Sendable {
        public enum Status: String, Codable, CaseIterable, Sendable {
            case notStarted = "not_started", inProgress = "in_progress", done
            public var name: String { switch self { case .notStarted: "Not started"; case .inProgress: "In progress"; case .done: "Done" } }
        }
        public var key: String
        public var assignmentId: Int?, taskId: String?
        public var title: String, course: String
        public var courseId: String?, color: String?, due: Date?
        public var allDay: Bool
        public var status: Status
        public var url: URL?, from: String?, progress: String?
        public var exam: Bool, unsorted: Bool
        public var minutes: Int?
        public var id: String { key }
    }
    public struct Change: Codable, Equatable, Identifiable, Sendable { public var id: String, title: String, course: String, color: String?, what: String, detail: String?, url: URL? }

    public var items: [Item]
    /// Canvas is connected some way; and by its calendar link, which the phone can read again itself.
    public var canvas: Bool, linked: Bool
    public var readAt: Date?, problem: String?
    public var changes: [Change]

    public struct Day: Equatable, Identifiable, Sendable { public var id: String; public var title: String; public var late: Bool; public var items: [Item] }

    /// What's left, by day: overdue first as one group, then each day, then work with no date. `done` lists what's finished, newest first.
    public func days(now: Date = Date(), course: String? = nil, done: Bool = false, calendar: Calendar = .current) -> [Day] {
        let shown = items.filter { ($0.status == .done) == done && !$0.unsorted && (course == nil || $0.courseId == course) }
        let today = Moment.day(now, calendar: calendar), tomorrow = Moment.day(calendar.date(byAdding: .day, value: 1, to: now)!, calendar: calendar)
        var groups: [String: [Item]] = [:]
        for i in shown { groups[i.due.map { Moment.day($0, calendar: calendar) } ?? "", default: []].append(i) }
        let name = { (key: String) -> String in
            guard let d = Moment.noon(of: key, calendar: calendar) else { return "No date" }
            let date = d.formatted(.dateTime.weekday(.abbreviated).month(.abbreviated).day())
            return key == today ? "Today, \(date)" : key == tomorrow ? "Tomorrow, \(date)" : date
        }
        let keys = groups.keys.filter { !$0.isEmpty }.sorted()
        if done { return keys.reversed().map { Day(id: $0, title: name($0), late: false, items: groups[$0]!) } + (groups[""].map { [Day(id: "none", title: "No date", late: false, items: $0)] } ?? []) }
        let late = keys.filter { $0 < today }.flatMap { groups[$0]! }
        return (late.isEmpty ? [] : [Day(id: "late", title: "Overdue", late: true, items: late)])
            + keys.filter { $0 >= today }.map { Day(id: $0, title: name($0), late: false, items: groups[$0]!) }
            + (groups[""].map { [Day(id: "none", title: "No date", late: false, items: $0)] } ?? [])
    }
    public var unsorted: [Item] { items.filter { $0.unsorted && $0.status != .done } }
}

public struct CourseGrade: Codable, Equatable, Identifiable, Sendable {
    public struct Category: Codable, Equatable, Identifiable, Sendable { public var id: String, name: String, covers: String, amount: Double, drop: Int, percent: Double?, detail: String }
    public struct Step: Codable, Equatable, Hashable, Sendable { public var letter: String, min: Double; public init(letter: String, min: Double) { self.letter = letter; self.min = min } }
    public struct Need: Codable, Equatable, Sendable { public var letter: String, percent: Double }
    public struct Item: Codable, Equatable, Identifiable, Sendable {
        public var key: String, name: String, score: String, max: String?, percent: String?, low: Bool, grade: String?, late: Bool, due: Date?, mine: Bool, from: String, categoryId: String?, picked: Bool
        public var id: String { key }
    }
    public var key: String, code: String, title: String, name: String, color: String?, starred: Bool
    /// The one grade: big "A-", small "91.2%". Nothing graded yet has neither.
    public var big: String?, small: String?, kind: String, count: Int, percent: Double?
    /// Graded by a total of points rather than weights.
    public var points: Bool, canvasWeights: Bool
    public var categories: [Category], scale: [Step], notes: [String], ungraded: [String], needs: [Need], items: [Item]
    public var id: String { key }
}

public struct Grading: Codable, Equatable, Sendable {
    public struct Row: Codable, Equatable, Identifiable, Sendable {
        public var id: String, name: String, covers: String, amount: Double, drop: Int
        public init(id: String = UUID().uuidString.lowercased(), name: String = "", covers: String = "", amount: Double = 0, drop: Int = 0) { self.id = id; self.name = name; self.covers = covers; self.amount = amount; self.drop = drop }
    }
    public var points: Bool, categories: [Row], scale: [CourseGrade.Step]
    public init(points: Bool = false, categories: [Row] = [], scale: [CourseGrade.Step] = []) { self.points = points; self.categories = categories; self.scale = scale }

    /// "A 93, A- 90, B+ 87", as it's typed.
    public static func scale(from text: String) -> [CourseGrade.Step] {
        text.matches(of: /([A-Fa-f][+-]?|[Nn]?[Pp])\s*[:=≥>]*\s*(\d+(?:\.\d+)?)/).compactMap { m in Double(m.2).map { .init(letter: m.1.uppercased(), min: $0) } }.sorted { $0.min > $1.min }
    }
    public static func text(_ scale: [CourseGrade.Step]) -> String { scale.map { "\($0.letter) \($0.min.formatted(.number.grouping(.never)))" }.joined(separator: ", ") }
}
