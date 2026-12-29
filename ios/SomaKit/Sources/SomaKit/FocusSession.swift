import CryptoKit
import Foundation

/// One run of the focus timer, on the same rules as the website (src/contexts/TimerContext.tsx).
/// It counts from moments, not ticks, so it's right after the phone was locked or the app was closed.
public struct FocusSession: Codable, Equatable, Sendable {
    public struct Pause: Codable, Equatable, Sendable { public var from: Date; public var to: Date? }

    public let course: Course
    public let task: String
    public let startedAt: Date
    /// Seconds counted before `markedAt`, the last pause or resume.
    public private(set) var banked: Int
    public private(set) var markedAt: Date
    public private(set) var isPaused: Bool
    public private(set) var pauses: [Pause]
    /// The account has the last change. Until then this phone's version is the right one.
    public var synced = false
    /// The account has had this session. Only then can its absence mean "stopped on another device".
    public var seen = false

    /// A pause this long ends the session, as of when the pause began.
    public static let longestPause: TimeInterval = 30 * 60

    public init(course: Course, task: String, at now: Date) {
        let now = Moment.trim(now)
        self.course = course; self.task = task; startedAt = now; markedAt = now; banked = 0; isPaused = false; pauses = []
    }

    /// Picked up from the account: started on the website or another phone.
    public init(shared row: ActiveTimerRow, course: Course) {
        self.course = course; task = row.taskText ?? ""; startedAt = row.sessionStart; markedAt = row.changedAt
        banked = max(0, row.accumulatedSeconds); isPaused = row.isPaused
        pauses = row.isPaused ? [Pause(from: row.changedAt)] : []
        synced = true; seen = true
    }

    public func elapsed(at now: Date) -> Int { isPaused ? banked : banked + max(0, Int(now.timeIntervalSince(markedAt))) }
    public var pausedSince: Date? { isPaused ? pauses.last?.from : nil }
    /// The moment a clock that only counts up would have started, for the system's own timers.
    public var clockStart: Date { markedAt.addingTimeInterval(-Double(banked)) }

    public mutating func pause(at now: Date) {
        guard !isPaused else { return }
        let now = Moment.trim(now)
        banked = elapsed(at: now); isPaused = true; markedAt = now; pauses.append(Pause(from: now)); synced = false
    }
    public mutating func resume(at now: Date) {
        guard isPaused else { return }
        let now = Moment.trim(now)
        isPaused = false; markedAt = now; synced = false
        if let i = pauses.indices.last, pauses[i].to == nil { pauses[i].to = max(pauses[i].from, now) }
    }

    /// When a pause has gone on too long: the moment to end the session at.
    public func abandoned(at now: Date) -> Date? {
        guard let since = pausedSince, now.timeIntervalSince(since) >= Self.longestPause else { return nil }
        return since
    }

    /// The finished session, as the row the website would have saved.
    public func finished(userId: String, at end: Date, calendar: Calendar = .current) -> TimerSessionRow {
        let end = max(Moment.trim(end), startedAt)
        let into = { (d: Date) in Int(d.timeIntervalSince(startedAt).rounded()) }
        let spans = pauses.map { [max(0, into($0.from)), into($0.to ?? end)] }.filter { $0[1] - $0[0] >= 30 }
        return TimerSessionRow(
            id: Self.id(courseId: course.id, startedAt: startedAt), user_id: userId, subject_id: course.id, subject_name: course.name,
            task_text: task.isEmpty ? nil : task, start_time: Moment.iso(startedAt), end_time: Moment.iso(end), duration_seconds: elapsed(at: end),
            date: Moment.day(startedAt, calendar: calendar), pauses: spans.isEmpty ? nil : spans)
    }

    /// The same id the website makes, so a session saved from both is one row. The school race counts ids of this kind.
    public static func id(courseId: String, startedAt: Date) -> String {
        let hex = SHA256.hash(data: Data("\(courseId):\(Moment.iso(startedAt))".utf8)).prefix(16).map { String(format: "%02x", $0) }.joined()
        let c = Array(hex), part = { (a: Int, b: Int) in String(c[a..<b]) }
        return "\(part(0, 8))-\(part(8, 12))-5\(part(13, 16))-a\(part(17, 20))-\(part(20, 32))"
    }

    public func row(userId: String, now: Date) -> ActiveTimerRow {
        ActiveTimerRow(userId: userId, subjectId: course.id, subjectName: course.name, taskText: task.isEmpty ? nil : task,
                       sessionStart: startedAt, changedAt: markedAt, accumulatedSeconds: banked, isPaused: isPaused, updatedAt: now)
    }

    /// What to do after reading the account's record.
    public enum Step: Equatable, Sendable {
        case keep, sendAgain, replaced(FocusSession), stoppedElsewhere
    }

    public func reconcile(with row: ActiveTimerRow?) -> Step {
        guard let row else { return seen ? .stoppedElsewhere : synced ? .keep : .sendAgain }
        guard abs(row.sessionStart.timeIntervalSince(startedAt)) < 0.001 else { return .replaced(FocusSession(shared: row, course: Course(id: row.subjectId, name: row.subjectName ?? "Focus session", color: "#42a5f5"))) }
        // Older than this phone's last change: that change never arrived.
        if !synced && row.changedAt < markedAt { return .sendAgain }
        var next = self
        next.seen = true; next.synced = true
        if row.isPaused != isPaused || row.changedAt > markedAt {
            if row.isPaused && !isPaused { next.pauses.append(Pause(from: row.changedAt)) }
            if !row.isPaused, let i = next.pauses.indices.last, next.pauses[i].to == nil { next.pauses[i].to = max(next.pauses[i].from, row.changedAt) }
            next.banked = max(0, row.accumulatedSeconds); next.markedAt = row.changedAt; next.isPaused = row.isPaused
        }
        return next == self ? .keep : .replaced(next)
    }
}

/// `active_timer`: the one running timer an account has, shared by every device.
public struct ActiveTimerRow: Codable, Equatable, Sendable {
    public var userId: String, subjectId: String, subjectName: String?, taskText: String?
    public var sessionStart: Date, changedAt: Date, accumulatedSeconds: Int, isPaused: Bool, updatedAt: Date?

    enum CodingKeys: String, CodingKey {
        case userId = "user_id", subjectId = "subject_id", subjectName = "subject_name", taskText = "task_text"
        case sessionStart = "session_start_time", changedAt = "start_time", accumulatedSeconds = "accumulated_seconds", isPaused = "is_paused", updatedAt = "updated_at"
    }
    public init(userId: String, subjectId: String, subjectName: String?, taskText: String?, sessionStart: Date, changedAt: Date, accumulatedSeconds: Int, isPaused: Bool, updatedAt: Date?) {
        self.userId = userId; self.subjectId = subjectId; self.subjectName = subjectName; self.taskText = taskText
        self.sessionStart = sessionStart; self.changedAt = changedAt; self.accumulatedSeconds = accumulatedSeconds; self.isPaused = isPaused; self.updatedAt = updatedAt
    }
    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let moment = { (k: CodingKeys) in try Moment.parse(c.decode(String.self, forKey: k)) ?? { throw DecodingError.dataCorruptedError(forKey: k, in: c, debugDescription: "Not a time") }() }
        userId = try c.decodeIfPresent(String.self, forKey: .userId) ?? ""
        subjectId = try c.decode(String.self, forKey: .subjectId)
        subjectName = try c.decodeIfPresent(String.self, forKey: .subjectName)
        taskText = try c.decodeIfPresent(String.self, forKey: .taskText)
        sessionStart = try moment(.sessionStart); changedAt = try moment(.changedAt)
        accumulatedSeconds = try c.decode(Int.self, forKey: .accumulatedSeconds)
        isPaused = try c.decode(Bool.self, forKey: .isPaused)
        updatedAt = try c.decodeIfPresent(String.self, forKey: .updatedAt).flatMap(Moment.parse)
    }
    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(userId, forKey: .userId); try c.encode(subjectId, forKey: .subjectId)
        // Sent even when empty: an upsert leaves out-of-date words in place otherwise.
        try c.encode(subjectName, forKey: .subjectName); try c.encode(taskText, forKey: .taskText)
        try c.encode(Moment.iso(sessionStart), forKey: .sessionStart); try c.encode(Moment.iso(changedAt), forKey: .changedAt)
        try c.encode(accumulatedSeconds, forKey: .accumulatedSeconds); try c.encode(isPaused, forKey: .isPaused)
        try c.encode(updatedAt.map(Moment.iso), forKey: .updatedAt)
    }
}

/// `timer_sessions`, column for column.
public struct TimerSessionRow: Codable, Equatable, Sendable {
    public var id: String, user_id: String, subject_id: String, subject_name: String, task_text: String?
    public var start_time: String, end_time: String, duration_seconds: Int, date: String, pauses: [[Int]]?
}
