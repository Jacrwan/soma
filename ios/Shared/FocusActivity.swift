import ActivityKit
import AppIntents
import Foundation

/// The running timer on the Lock Screen and in the Dynamic Island. Shared by the app and its widget.
struct FocusAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        /// When a clock that only counts up would have started; the system draws the seconds from it.
        var clockStart: Date
        /// Set while paused: the seconds to hold at.
        var pausedAt: Int?
    }
    var course: String
    var task: String
    var courseColor: String
    /// The school colors in use when it started.
    var school: String?
}

/// Pause and resume from the Lock Screen. It runs inside the app, which owns the timer.
struct ToggleFocusIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "Pause or resume focus"
    static let isDiscoverable = false
    @MainActor static var toggle: (@MainActor @Sendable () async -> Void)?

    func perform() async throws -> some IntentResult {
        await Self.toggle?()
        return .result()
    }
}
