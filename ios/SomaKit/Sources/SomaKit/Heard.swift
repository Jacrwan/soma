import Foundation

/// What the phone has heard so far. After a pause the phone may start over with only the new words, so the ones before it are kept here.
public struct Heard: Equatable, Sendable {
    private var kept = "", last = "", paused = false
    public init() {}
    public var words: String { [kept, last].filter { !$0.isEmpty }.joined(separator: " ") }

    /// `paused`: the phone took this for the end of a sentence.
    public mutating func take(_ text: String, paused: Bool) {
        let text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if !text.isEmpty {
            if self.paused, !Self.goesOn(from: last, to: text) { kept = words }
            last = text
        }
        self.paused = paused
    }
    /// The same sentence, longer or corrected, rather than a new one.
    private static func goesOn(from old: String, to new: String) -> Bool {
        func first(_ s: String) -> String { String(s.lowercased().prefix { !$0.isWhitespace }.filter { $0.isLetter || $0.isNumber }) }
        return first(old) == first(new) && new.count * 2 >= old.count
    }
}
