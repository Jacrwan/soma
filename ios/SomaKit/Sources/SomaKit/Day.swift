import Foundation

/// What Today shows around the plan, as src/native/day.ts answers it, key for key.
public struct Changes: Codable, Equatable, Sendable {
    public struct Move: Codable, Equatable, Identifiable, Sendable {
        public var id: String, title: String, at: Date
        public var from: Date?, to: Date?
        public var why: String, undone: Bool, canUndo: Bool
    }
    /// Work Soma couldn't settle by itself.
    public struct Loose: Codable, Equatable, Identifiable, Sendable {
        public var id: String, title: String
        public var when: String?
        public var words: String
        public var blockId: String?, day: String?
        /// Minutes that would fit where it is.
        public var shorten: Int?
    }
    /// Time opened up today, and something later could use it.
    public struct Ahead: Codable, Equatable, Sendable { public var title: String, opened: Int; public var from: Date?; public var start: Date, end: Date }
    public var sentences: [String], moves: [Move], loose: [Loose]
    public var ahead: Ahead?
}

public struct Habits: Codable, Equatable, Sendable {
    public struct Habit: Codable, Equatable, Identifiable, Sendable {
        public var id: String, title: String, perWeek: Int, done: [String]
        public func count(in week: [String]) -> Int { week.filter(done.contains).count }
    }
    /// Monday to Sunday, "YYYY-MM-DD".
    public var week: [String], room: Bool, items: [Habit]
}

public struct DumpItem: Codable, Equatable, Identifiable, Sendable { public var id: String, text: String }

public struct Insights: Codable, Equatable, Sendable {
    public struct Day: Codable, Equatable, Sendable { public var day: String, minutes: Int }
    public struct Course: Codable, Equatable, Sendable { public var name: String, color: String, minutes: Int }
    /// How far their own estimates are from how long it takes: minutes over (or under), on average.
    public struct Guess: Codable, Equatable, Sendable { public var name: String, color: String, off: Double, tasks: Int, sitting: Double }
    public var any: Bool, week: [Day], courses: [Course], streak: Int, atRisk: Bool
    /// Minutes by hour of the day, midnight first.
    public var hours: [Double]
    /// The first of the month shown, and minutes for each of its days.
    public var month: String, days: [Double]
    public var guesses: [Guess]

    public var total: Int { week.reduce(0) { $0 + $1.minutes } }
    /// A shade for a day: 0 for nothing, then one more for every two hours, five at most. As on the website.
    public static func level(_ minutes: Double) -> Int { minutes <= 0 ? 0 : min(5, Int((minutes / 120).rounded(.up))) }
}

/// Side by side where things overlap: which column each gets, and how many share the row.
public enum Columns {
    public static func place(_ spans: [(start: Double, end: Double)]) -> [(column: Int, of: Int)] {
        var out = [(column: Int, of: Int)](repeating: (0, 1), count: spans.count)
        let order = spans.indices.sorted { (spans[$0].start, -spans[$0].end) < (spans[$1].start, -spans[$1].end) }
        var group: [Int] = [], ends: [Double] = [], until = -Double.infinity
        func close() { for i in group { out[i].of = max(1, ends.count) }; group = []; ends = [] }
        for i in order {
            if spans[i].start >= until { close(); until = -.infinity }
            let free = ends.firstIndex { $0 <= spans[i].start }
            if let free { ends[free] = spans[i].end; out[i].column = free } else { out[i].column = ends.count; ends.append(spans[i].end) }
            group.append(i); until = max(until, spans[i].end)
        }
        close()
        return out
    }
}
