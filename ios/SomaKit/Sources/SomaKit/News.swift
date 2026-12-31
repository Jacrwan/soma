import Foundation

/// What's worth a notification from Together, and in which words. Only true things: who is studying comes from their own
/// timer and sharing, the hours from the race itself.
public struct News: Equatable, Sendable {
    public enum Place: String, Codable, Sendable { case friends, race, day }
    public var id: String, title: String, body: String, place: Place

    /// What was already said, so nothing is said twice. Kept on the phone.
    public struct Said: Codable, Equatable, Sendable {
        /// Friends by username, and the day each was last mentioned.
        public var friends: [String: String] = [:]
        /// How many notes about friends went out on `day`.
        public var day = "", notes = 0
        /// The last day the land was mentioned.
        public var land = ""
        public init() {}
    }

    /// Nothing from Together at night.
    public static func quiet(_ now: Date, calendar: Calendar = .current) -> Bool { let h = calendar.component(.hour, from: now); return h >= 23 || h < 8 }

    /// Each friend at most once a day, three notes a day in all, and not one who's been at it for hours.
    public static func friends(_ people: [Person], said: inout Said, now: Date, calendar: Calendar = .current) -> News? {
        let day = Moment.day(now, calendar: calendar)
        let new = people.filter { p in p.subject != nil && p.since.map { now.timeIntervalSince($0) < 2 * 3600 } ?? false && said.friends[p.username] != day }
        if said.day != day { said.day = day; said.notes = 0; said.friends = said.friends.filter { $0.value == day } }
        guard let first = new.first, said.notes < 3, !quiet(now, calendar: calendar) else { return nil }
        for p in new { said.friends[p.username] = day }
        said.notes += 1
        let names = new.count == 1 ? first.name : new.count == 2 ? "\(first.name) and \(new[1].name)" : "\(first.name), \(new[1].name) and \(new.count - 2) more"
        return News(id: "friends.\(first.username)", title: "\(names) \(new.count == 1 ? "is" : "are") studying", body: new.count == 1 ? "\(first.line(at: now)). Study along?" : "Study along with them?", place: .friends)
    }
    /// They saw it in the app, so it isn't news anymore.
    public static func seen(_ people: [Person], said: inout Said, now: Date, calendar: Calendar = .current) {
        for p in people where p.subject != nil { said.friends[p.username] = Moment.day(now, calendar: calendar) }
    }

    /// Their school is behind in a week that's still open. The school that wins it takes border tiles. Once a day.
    public static func land(_ race: Race, said: inout Said, now: Date, calendar: Calendar = .current) -> News? {
        let day = Moment.day(now, calendar: calendar)
        guard race.counts, race.mine == .in, race.schools.count == 2, let week = race.week, let s = week.score, s[1] > s[0], said.land != day, !quiet(now, calendar: calendar) else { return nil }
        said.land = day
        let gap = s[1] - s[0], left = week.under.split(separator: ", ").last.map(String.init) ?? ""
        return News(id: "land", title: "\(race.schools[1].name) is coming for your land", body: "They’re \(gap.formatted()) hour\(gap == 1 ? "" : "s") ahead this week\(left.isEmpty ? "" : left.contains("last") ? ", and it’s the \(left)" : " with \(left)"). Whoever wins the week moves the border. Go study.", place: .race)
    }
}

/// A study block on the Lock Screen or in a notification: everything it takes to start it without reading the plan again.
public struct StudyTime: Codable, Hashable, Sendable, Identifiable {
    public var id: String, day: String, title: String, task: String, courseId: String, course: String, color: String, start: Date, end: Date
    public var minutes: Int { max(1, Int((end.timeIntervalSince(start) / 60).rounded())) }

    /// Nil for a class, for something done, and for work with no course or no time.
    public init?(_ b: PlanBlock) {
        guard !b.event, !b.done, let start = b.start, let end = b.end, let course = b.subjectId else { return nil }
        id = b.id; day = b.day; title = b.title; task = b.task; courseId = course; self.course = b.subject; color = b.color ?? "#42a5f5"; self.start = start; self.end = end
    }

    /// What's coming up, soonest first, `lead` minutes before each. iOS keeps 64 notifications at most.
    public static func due(_ plan: Plan?, lead: Int, now: Date) -> [(at: Date, study: StudyTime)] {
        (plan?.days ?? []).flatMap(\.blocks).compactMap(StudyTime.init).map { ($0.start.addingTimeInterval(Double(-lead * 60)), $0) }.filter { $0.0 > now }.sorted { $0.0 < $1.0 }.prefix(50).map { (at: $0.0, study: $0.1) }
    }
}
