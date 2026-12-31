import Foundation

/// What src/native/core.ts answers with. The names match it key for key.
public struct Plan: Codable, Equatable, Sendable {
    public var today: String
    public var days: [PlanDay]
    public var courses: [Course]
    /// Google Calendar couldn't be read: the plan is there, the classes may not be.
    public var calendarFailed: Bool

    public func day(_ date: String) -> PlanDay? { days.first { $0.date == date } }
}

public struct PlanDay: Codable, Equatable, Identifiable, Sendable {
    public var date: String
    public var blocks: [PlanBlock]
    public var plannedMinutes: Int
    public var studiedSeconds: Int
    public var bars: [CourseBar]
    public var id: String { date }

    /// Study blocks, without classes and other calendar events.
    public var work: [PlanBlock] { blocks.filter { !$0.event } }

    /// What to do now: the block whose time it is, else the next one still open.
    /// Work with no time comes last, and calendar events never count.
    public func next(at now: Date) -> PlanBlock? {
        let open = work.filter { !$0.done }
        return open.first { ($0.start ?? .distantFuture) <= now && now < ($0.end ?? .distantPast) }
            ?? open.first { ($0.start ?? .distantPast) > now }
            ?? open.first { $0.start == nil }
    }
}

public struct PlanBlock: Codable, Equatable, Identifiable, Sendable {
    public var id: String
    public var day: String
    public var title: String
    public var detail: String
    public var subject: String
    public var subjectId: String?
    /// The task's own name. Focus time is filed under it, so it must be saved exactly as it is.
    public var task: String
    public var color: String?
    public var start: Date?
    public var end: Date?
    public var minutes: Int
    public var studiedSeconds: Int
    public var done: Bool
    public var started: Bool
    public var event: Bool
    public var canCheck: Bool
    /// The task it belongs to; whether it stays at its time; whether they aren't going (events); whether it was added in Soma
    /// rather than read from a calendar; and where it moved from today, and why.
    public var taskId: String?
    public var pinned: Bool?
    public var skipped: Bool?
    public var mine: Bool?
    public var note: String?

    /// Its time is over and it was never checked off. Soma doesn't guess that it was done.
    public func isPast(at now: Date) -> Bool { !done && !event && (end.map { $0 <= now } ?? false) }
}

public struct CourseBar: Codable, Equatable, Sendable {
    public var subject: String
    public var color: String?
    /// How much of the day's bar is this course, and how much of that is studied.
    public var share: Double
    public var fill: Double
    public var minutes: Int
}

public struct Course: Codable, Equatable, Hashable, Identifiable, Sendable {
    public var id: String
    public var name: String
    public var color: String
    public init(id: String, name: String, color: String) { self.id = id; self.name = name; self.color = color }
}

public struct AccountSettings: Codable, Equatable, Sendable {
    public var set: Bool
    public var theme: String?
    public var timeFormat: String?
    public var university: String?
    public var colors: String?
    public var setupDone: Bool
    public init(set: Bool = false, theme: String? = nil, timeFormat: String? = nil, university: String? = nil, colors: String? = nil, setupDone: Bool = true) {
        self.set = set; self.theme = theme; self.timeFormat = timeFormat; self.university = university; self.colors = colors; self.setupDone = setupDone
    }
}

public enum SomaError: Error, Equatable, LocalizedError {
    case signedOut, offline, changedElsewhere, failed(String)
    /// The shared code's own sentence for the student.
    case words(String)
    /// What they typed is wrong, and typing it again can fix it.
    case typo(String)

    public init(core message: String) {
        if message.hasPrefix("typo:") { self = .typo(String(message.dropFirst(5))); return }
        if message.hasPrefix("say:") { self = .words(String(message.dropFirst(4))); return }
        switch message {
        case "signed_out", "auth_required": self = .signedOut
        case "changed_elsewhere": self = .changedElsewhere
        case "offline", "Load failed", "TypeError: Load failed": self = .offline
        default: self = .failed(message)
        }
    }

    public var errorDescription: String? {
        switch self {
        case .signedOut: "You’ve been signed out. Sign in again to keep going."
        case .offline: "Can’t reach Soma. Check your connection and try again."
        case .changedElsewhere: "That changed on another device. Here’s the latest."
        // The words from a failed request are for us, not for a student.
        case .words(let words), .typo(let words): words
        case .failed: "That didn’t work. Please try again."
        }
    }
}

/// The core's answers: `{"ok": …}` or `{"error": "…"}`.
public enum CoreAnswer {
    private struct Envelope<T: Decodable>: Decodable { var ok: T?; var error: String? }

    public static func decode<T: Decodable>(_ type: T.Type, from json: String) throws -> T {
        let answer: Envelope<T>
        do { answer = try decoder.decode(Envelope<T>.self, from: Data(json.utf8)) }
        catch { throw SomaError.failed("unreadable answer") }
        if let error = answer.error { throw SomaError(core: error) }
        guard let ok = answer.ok else { throw SomaError.failed("empty answer") }
        return ok
    }

    public static let decoder: JSONDecoder = {
        let d = JSONDecoder()
        d.dateDecodingStrategy = .custom { decoder in
            let text = try decoder.singleValueContainer().decode(String.self)
            guard let date = Moment.parse(text) else { throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "Not a time")) }
            return date
        }
        return d
    }()
}
