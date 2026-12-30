import Foundation

/// Everything social as src/native/together.ts answers it, key for key.
public struct Together: Codable, Equatable, Sendable {
    /// What the website has switched on. Nil when it couldn't be asked.
    public struct Open: Codable, Equatable, Sendable { public var race: Bool, rooms: Bool; public init(race: Bool, rooms: Bool) { self.race = race; self.rooms = rooms } }
    public struct Team: Codable, Equatable, Sendable { public var school: String, name: String, email: String? }
    public var open: Open?, team: Team?
    /// False when whether they're on a team couldn't be read, so nothing is offered.
    public var teamKnown: Bool
}

public struct Person: Codable, Equatable, Hashable, Identifiable, Sendable {
    public var username: String, name: String
    public var school: String?, schoolName: String?
    /// While their timer runs and they share it.
    public var subject: String?, since: Date?
    public var id: String { username }
    public init(username: String, name: String) { self.username = username; self.name = name }

    /// "Physics II, 47m"
    public func line(at now: Date) -> String {
        guard let subject, let since else { return "Not studying" }
        let m = max(0, Int(now.timeIntervalSince(since)) / 60)
        return "\(subject), \(m < 1 ? "just started" : Length.short(minutes: m))"
    }
}
public struct Friends: Codable, Equatable, Sendable {
    public struct Me: Codable, Equatable, Sendable {
        public var username: String, name: String, sharing: Bool
        /// When the username may change next, or "plan" without Premium. Nil: it can't be changed (yet).
        public var rename: String?
    }
    public var me: Me?
    public var invited: [String], unnamed: Int, friends: [Person], asks: [Person], sent: [Person], blocked: [Person]
    public var studying: [Person] { friends.filter { $0.subject != nil } }
    public var others: [Person] { friends.filter { $0.subject == nil } }
}

public struct ChatList: Codable, Equatable, Sendable {
    public struct Last: Codable, Equatable, Sendable { public var mine: Bool, text: String, at: Date }
    public struct Chat: Codable, Equatable, Identifiable, Sendable { public var username: String, name: String, unread: Int, last: Last; public var id: String { username } }
    public var named: Bool, chats: [Chat]
    public var unread: Int { chats.reduce(0) { $0 + $1.unread } }
}
public struct Chat: Codable, Equatable, Sendable {
    public struct Message: Codable, Equatable, Identifiable, Sendable { public var id: Int, mine: Bool, text: String, at: Date, name: String?, username: String? }
    /// `same`: nothing new since the mark that was sent. `gone`: no conversation with them anymore.
    public var same: Bool, gone: Bool, mark: String?, messages: [Message], more: Bool, can: Bool, person: Person?

    /// What was on screen, brought up to date with the newest part. Older messages already shown stay above it.
    public static func join(_ had: [Message], _ newest: [Message], more: Bool) -> [Message] {
        guard more, let first = newest.first else { return newest }
        return had.filter { $0.id < first.id } + newest
    }
}

/// A school's colors, light then dark, as the website has them.
public struct Tint: Codable, Equatable, Sendable {
    public var fill: [[Double]], ink: [[Double]]
    private func pick(_ c: [[Double]], _ dark: Bool) -> OKLCH { let v = c[dark ? 1 : 0]; return OKLCH(v[0], v[1], v[2]) }
    public func fill(dark: Bool) -> OKLCH { pick(fill, dark) }
    public func ink(dark: Bool) -> OKLCH { pick(ink, dark) }
}

public struct Race: Codable, Equatable, Sendable {
    public struct School: Codable, Equatable, Identifiable, Sendable {
        public var id: String, name: String, fill: [[Double]], ink: [[Double]], terms: [String]
        public var tint: Tint { Tint(fill: fill, ink: ink) }
    }
    public struct Part: Codable, Equatable, Sendable {
        public var heading: String, under: String
        /// Hours, the student's school first. Nil until both show.
        public var score: [Int]?
        /// What this student added, and what part of their school's hours that is, in percent.
        public var minutes: Int, share: Double
        public var leftShare: Double { guard let s = score, s[0] + s[1] > 0 else { return 0.5 }; return Double(s[0]) / Double(s[0] + s[1]) }
    }
    public struct Week: Codable, Equatable, Sendable { public var name: String, gap: Int?, live: Bool, words: String }
    public struct Other: Codable, Equatable, Sendable { public var name: String, people: Int }
    public enum Mine: String, Codable, Sendable { case `in`, soon, none }
    public var phase: String, season: String, starts: String, ends: String, schools: [School], week: Part?, whole: Part, waiting: [String], weeks: [Week], won: [Int], others: [Other]
    public var mine: Mine, school: String?
    /// The season is still going, so an hour now would count.
    public var counts: Bool
}

/// The season as land: which state each tile is in, and every tile taken, in the order it was.
public struct RaceMap: Codable, Equatable, Sendable {
    public struct School: Codable, Equatable, Sendable { public var id: String, name: String, fill: [[Double]], ink: [[Double]], at: [Double]; public var tint: Tint { Tint(fill: fill, ink: ink) } }
    public struct Region: Codable, Equatable, Sendable { public var name: String, box: [Double] }
    public struct Place: Codable, Equatable, Sendable { public var name: String, at: [Double], zoom: Double, left: Bool }
    public var width: Int, height: Int, land: Data, grain: Data, states: Int, cells: Data, owners: Data, start: Int
    public var grown: [Int], fought: [Int], winner: [Int], taken: [Int], schools: [School], order: [Int], hours: [[Double]], live: Bool
    public var regions: [Region], places: [Place], starts: String?, waiting: [String], season: String, mine: Int?, school: String?

    public var weeks: Int { hours.first?.count ?? 0 }
    public var moves: [Int] { cells.withUnsafeBytes { raw in (0..<raw.count / 4).map { Int(UInt32(littleEndian: raw.loadUnaligned(fromByteOffset: $0 * 4, as: UInt32.self))) } } }

    /// How many moves have happened `t` weeks in: growth takes most of a week, the fight over the border its end (lib/schoolMap.ts movesAt).
    public func moves(at t: Double) -> Int {
        let w = Int(t)
        if t <= 0 { return start }
        if w >= grown.count { return owners.count }
        let from = w > 0 ? fought[w - 1] : start, f = t - Double(w)
        return Int((f < 0.72 ? Double(from) + Double(grown[w] - from) * f / 0.72 : Double(grown[w]) + Double(fought[w] - grown[w]) * (f - 0.72) / 0.28).rounded())
    }
    /// What happened by then, in a sentence.
    public func news(at t: Double) -> String {
        let done = Int(t + 1e-6), number = max(1, min(weeks, Int((t - 1e-6).rounded(.up)))), counting = live && number == weeks
        if weeks == 0 || t == 0 { return "Both schools start on campus." }
        if counting { return "When the week ends, the school with more hours in it takes border tiles." }
        if done < number, t.truncatingRemainder(dividingBy: 1) <= 0.72 { return "Both schools grow with their hours." }
        guard winner[number - 1] >= 0 else { return "Week \(number) was a tie. The border stays where it is." }
        let name = schools[winner[number - 1]].name, took = taken[number - 1]
        return took == 0 ? "\(name) won week \(number). The two don’t touch yet, so no tiles changed hands." : "\(name) won week \(number) and took \(took.formatted()) border tile\(took == 1 ? "" : "s")."
    }
    public func title(at t: Double) -> String {
        if let starts { return "Starts \(starts)" }
        if weeks == 0 { return season }
        if t == 0 { return "The start" }
        let number = max(1, min(weeks, Int((t - 1e-6).rounded(.up))))
        return Int(t + 1e-6) < number ? "Week \(number)" : live && number == weeks ? "Week \(number), so far" : "End of week \(number)"
    }
    public func hours(at t: Double, _ school: Int) -> Int { Int(hours[school].enumerated().reduce(0) { $0 + $1.element * max(0, min(1, t - Double($1.offset))) }.rounded()) }
}

public struct Rooms: Codable, Equatable, Sendable {
    public struct Mine: Codable, Equatable, Sendable { public var id: String, name: String }
    public struct Invite: Codable, Equatable, Identifiable, Sendable { public var id: String, name: String, from: String, count: Int, school: String? }
    public struct Room: Codable, Equatable, Identifiable, Sendable { public var id: String, name: String, count: Int, friends: [String], characters: [String] }
    public var school: String?, schoolName: String?
    public var top: String, named: Bool, size: Int
    public var room: Mine?
    public var removed: [String], invites: [Invite], rooms: [Room]
}

public struct Wardrobe: Codable, Equatable, Sendable {
    public struct Kind: Codable, Equatable, Identifiable, Sendable { public var id: String, name: String, color: String, eyes: String }
    public struct Choice: Codable, Equatable, Identifiable, Sendable { public var id: String, name: String }
    public struct Swatch: Codable, Equatable, Identifiable, Sendable { public var id: String, name: String, css: String; public init(id: String, name: String, css: String) { self.id = id; self.name = name; self.css = css } }
    /// `look` is the character as the website writes it; `top` the color of a top in their school's color.
    public var look: String, chosen: Bool, top: String, topName: String
    public var kinds: [Kind], eyes: [Choice], hats: [Choice], extras: [Choice], outfits: [Choice], scenes: [Choice], colors: [Swatch]
}

/// A character in one word, `frog.green.amber.headphones.none.hoodie.school.library` (src/lib/character.ts).
public struct Look: Equatable, Sendable {
    public enum Part: Int, CaseIterable, Sendable { case kind, color, eyes, hat, extra, outfit, cloth, scene }
    private var parts: [String]
    public init?(_ text: String) { parts = text.split(separator: ".").map(String.init); if parts.count != Part.allCases.count { return nil } }
    public subscript(_ p: Part) -> String { get { parts[p.rawValue] } set { parts[p.rawValue] = newValue } }
    public var text: String { parts.joined(separator: ".") }
    public func with(_ p: Part, _ value: String) -> Look { var l = self; l[p] = value; return l }
}
extension OKLCH {
    /// "oklch(39% .115 255)"
    public init?(css: String) {
        let n = css.matches(of: /[\d.]+/).compactMap { Double($0.output.hasPrefix(".") ? "0\($0.output)" : String($0.output)) }
        guard n.count >= 3 else { return nil }
        self.init(n[0] <= 1 ? n[0] * 100 : n[0], n[1], n[2])
    }
}
