import Foundation

/// You and Settings as src/native/you.ts answers them, key for key.
public struct University: Codable, Equatable, Hashable, Sendable { public var name: String, country: String, place: String? }

public struct Me: Codable, Equatable, Sendable {
    public var email: String, name: String
    public var education: String?, university: University?
    /// Nil: never asked.
    public var emails: Bool?
    public var google: Bool, password: Bool
}

public enum Education: String, CaseIterable, Sendable {
    case middle, high, college, grad, other
    public var name: String { switch self { case .middle: "Middle school"; case .high: "High school"; case .college: "College"; case .grad: "Grad school"; case .other: "Something else" } }
    public var hasUniversity: Bool { self == .college || self == .grad }
}

public struct Hours: Codable, Equatable, Sendable {
    public struct Window: Codable, Equatable, Sendable { public var start: String, end: String, off: Bool; public init(start: String, end: String, off: Bool = false) { self.start = start; self.end = end; self.off = off } }
    public var start: String, end: String, off: Bool, late: Bool
    /// Sunday first. Nil: the usual hours.
    public var days: [Window?]
    public var early: Int, spread: String, most: Int, imported: Bool
}
/// A planned block the new study hours leave outside.
public struct Outside: Codable, Equatable, Identifiable, Sendable { public var id: String, title: String, start: Date, pinned: Bool }

public struct Courses: Codable, Equatable, Sendable {
    public struct One: Codable, Equatable, Identifiable, Sendable { public var id: String, name: String, color: String, archived: Bool, canvas: Bool, due: Int }
    public var colors: [String], courses: [One]
}

public struct Calendars: Codable, Equatable, Sendable {
    public struct One: Codable, Equatable, Identifiable, Sendable { public var id: String, name: String; public var color: String?; public var main: Bool, on: Bool }
    public struct Account: Codable, Equatable, Identifiable, Sendable { public var id: String, email: String, failed: Bool, calendars: [One] }
    public var limit: Int, accounts: [Account]
}

public struct Membership: Codable, Equatable, Sendable {
    public var status: String
    public var until: Date?
    public var ending: Bool
    /// How much of the month's Ask Soma is used, in percent.
    public var used: Double?, resets: Date?

    public func words(_ day: (Date) -> String) -> (title: String, detail: String) {
        switch status {
        case "trialing", "trial_extended": ("Free trial", until.map { ending ? "Ends \(day($0))" : "Until \(day($0))" } ?? "Everything is included")
        case "active": ("Premium", until.map { ending ? "Ends \(day($0))" : "Renews \(day($0))" } ?? "Everything is included")
        case "past_due", "unpaid": ("Payment didn’t go through", "Soma keeps your plan safe meanwhile")
        case "canceled": ("Ended", "Your plan and study time are safe")
        case "unavailable": ("Couldn’t check", "Try again in a moment")
        default: ("Free", "")
        }
    }
}

public struct Memory: Codable, Equatable, Sendable {
    public struct Note: Codable, Equatable, Identifiable, Sendable { public var id: String, title: String, note: String, at: String }
    public struct Fact: Codable, Equatable, Identifiable, Sendable { public var key: String, words: String, learned: Bool; public var id: String { key } }
    public var on: Bool, notes: [Note], facts: [Fact]
}

public struct Invites: Codable, Equatable, Sendable { public var link: String, counted: Int, needed: Int; public var wait: Date?; public var joined: Int, weeks: Int }
public struct HelpMessage: Codable, Equatable, Identifiable, Sendable { public var id: String, mine: Bool, text: String, at: Date }

public struct Setup: Codable, Equatable, Sendable {
    public struct Heard: Codable, Equatable, Identifiable, Sendable { public var value: String, name: String; public var id: String { value } }
    public var done: Bool, step: Int
    public var birthYear: Int?, education: String?, university: University?
    public var heard: [Heard]

    /// Soma is for thirteen and up.
    public static func oldEnough(_ birthday: Date, now: Date = Date()) -> Bool { (Calendar(identifier: .gregorian).dateComponents([.year], from: birthday, to: now).year ?? 0) >= 13 }
}
