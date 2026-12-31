import Foundation

/// What the evening notifications are made of, as src/native/nights.ts answers it, key for key.
public struct Nights: Codable, Equatable, Sendable {
    public struct Streak: Codable, Equatable, Sendable {
        /// Days in a row, up to today or, when nothing is logged yet today, up to yesterday.
        public var days: Int, today: Bool
        public init(days: Int, today: Bool) { self.days = days; self.today = today }
    }
    public struct Evening: Codable, Equatable, Sendable {
        public struct First: Codable, Equatable, Sendable { public var title: String, at: Date, event: Bool; public init(title: String, at: Date, event: Bool) { self.title = title; self.at = at; self.event = event } }
        /// Something that could wait on a day with a lot: the block, and where it would go.
        public struct Offer: Codable, Equatable, Sendable { public var id: String, title: String, to: Date; public init(id: String, title: String, to: Date) { self.id = id; self.title = title; self.to = to } }
        /// The day it's about, not the evening it's said.
        public var day: String, minutes: Int, due: [String]
        public var first: First?, offer: Offer?
        public init(day: String, minutes: Int, due: [String], first: First? = nil, offer: Offer? = nil) { self.day = day; self.minutes = minutes; self.due = due; self.first = first; self.offer = offer }
    }
    public var streak: Streak, evenings: [Evening]
    public init(streak: Streak, evenings: [Evening]) { self.streak = streak; self.evenings = evenings }

    public struct Note: Equatable, Sendable { public var title: String, body: String }

    /// When a streak could end, or nil. Studied today: tomorrow evening. Not yet: tonight, and no further, because by then
    /// it's over. Under three days there's nothing to lose. `studying`: a timer runs, so today is as good as counted.
    public func streakEnds(now: Date, studying: Bool = false, calendar: Calendar = .current) -> Date? {
        guard streak.days >= 3 else { return nil }
        guard let tonight = calendar.date(bySettingHour: 20, minute: 0, second: 0, of: now) else { return nil }
        if streak.today || studying { return calendar.date(byAdding: .day, value: 1, to: tonight) }
        return tonight > now ? tonight : nil
    }
    /// The phone may not know yet about time logged on the website, so no wording says they haven't studied.
    /// Another one each day: the same line every evening stops being read.
    public func streakNote(on date: Date, calendar: Calendar = .current) -> Note {
        let n = streak.days
        switch (calendar.ordinality(of: .day, in: .era, for: date) ?? 0) % 3 {
        case 0: return Note(title: "\(n) days in a row", body: "Studied yet today? Ten minutes is enough to keep it.")
        case 1: return Note(title: "Your \(n)-day streak", body: "If today got away from you, ten minutes still counts.")
        default: return Note(title: "\(n) days and counting", body: "Logged anything today? A short one before midnight keeps it going.")
        }
    }
    /// The evening before `e.day`, at nine.
    public static func time(before e: Evening, calendar: Calendar = .current) -> Date? {
        Moment.noon(of: e.day, calendar: calendar).flatMap { calendar.date(byAdding: .day, value: -1, to: $0) }.flatMap { calendar.date(bySettingHour: 21, minute: 0, second: 0, of: $0) }
    }
    /// A long title, cut at a word.
    static func brief(_ title: String) -> String {
        guard title.count > 32 else { return title }
        let cut = title.prefix(30)
        return (cut.lastIndex(of: " ").map { String(cut[..<$0]) } ?? String(cut)).trimmingCharacters(in: .whitespaces.union(.punctuationCharacters)) + "…"
    }
    /// Nil when there's nothing to study and nothing due.
    public static func note(_ e: Evening, clock: (Date) -> String, weekday: (Date) -> String) -> Note? {
        guard e.minutes > 0 || !e.due.isEmpty else { return nil }
        var says: [String] = []
        // First, because a notification shows two lines until it's held.
        if let o = e.offer { says.append("That’s a lot. Move \(brief(o.title)) to \(weekday(o.to)), \(clock(o.to))?") }
        switch e.due.count {
        case 0: break
        case 1: says.append("\(e.due[0]) is due.")
        case 2: says.append("\(e.due[0]) and \(e.due[1]) are due.")
        default: says.append("\(e.due[0]) and \(e.due.count - 1) more are due.")
        }
        if e.offer == nil, let f = e.first { says.append(f.event ? "First up is \(f.title) at \(clock(f.at))." : "You start at \(clock(f.at)) with \(f.title).") }
        return Note(title: e.minutes > 0 ? "Tomorrow: \(Length.short(minutes: e.minutes)) to study" : "Tomorrow: \(e.due.count) thing\(e.due.count == 1 ? "" : "s") due", body: says.joined(separator: " "))
    }
}
