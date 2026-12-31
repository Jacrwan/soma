import ActivityKit
import AppIntents
import SomaKit

/// "It's time": a study block on the Lock Screen when it's due, with buttons to start it or put it off. Shared by the app and its widget.
struct StudyAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        /// What happened to a press, when there's something to say.
        var note: String?
        var busy = false
    }
    var study: StudyTime
    /// When it's meant to appear.
    var at: Date
    var school: String?
    /// "3:00 PM", as this student reads times.
    var clock: String
}

/// `day`: to another day. Only in the evening's look at tomorrow.
enum StudyPress: String, Sendable { case start, push, later, day }

/// A button on that card. It runs inside the app, without opening it.
struct StudyIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "Answer a study reminder"
    static let isDiscoverable = false
    @MainActor static var act: (@MainActor @Sendable (StudyPress, String) async -> Void)?

    @Parameter(title: "Button") var what: String
    @Parameter(title: "Block") var id: String
    init() {}
    init(_ what: StudyPress, _ id: String) { self.what = what.rawValue; self.id = id }

    func perform() async throws -> some IntentResult {
        if let press = StudyPress(rawValue: what) { await Self.act?(press, id) }
        return .result()
    }
}
