import Foundation

/// Ask Soma as src/native/talk.ts answers it, key for key.
public struct TalkLine: Codable, Equatable, Identifiable, Sendable { public var id: String, title: String, at: Date }

public struct Talk: Codable, Equatable, Identifiable, Sendable {
    /// Something Soma would do to the plan. Nothing happens until it's accepted.
    public struct Offer: Codable, Equatable, Identifiable, Sendable {
        public enum State: String, Codable, Sendable { case open, accepted, dismissed, gone }
        public var id: String, title: String, course: String, color: String?, when: String, note: String?, change: String, state: State
        public var icon: String {
            switch change { case "remove": "trash"; case "complete", "habit", "progress": "checkmark"; case "reopen", "unread": "arrow.uturn.backward"; case "move", "update": "arrow.right"; case "steps": "list.bullet"; default: "plus" }
        }
    }
    public struct Email: Codable, Equatable, Sendable { public var to: String, subject: String, body: String, why: String?, link: URL? }
    public struct Event: Codable, Equatable, Sendable { public var title: String, when: String, details: String?, start: Date, end: Date, allDay: Bool }
    public struct Message: Codable, Equatable, Identifiable, Sendable { public var id: String, mine: Bool, words: String, at: Date?, offers: [Offer], emails: [Email], events: [Event] }
    public var id: String
    public var messages: [Message]
}

public struct TalkReady: Codable, Equatable, Sendable {
    public struct Budget: Codable, Equatable, Sendable {
        public var percent: Double, out: Bool, trial: Bool, until: String
        public var words: String {
            if out { return trial ? "You’ve used your trial’s Soma." : "You’ve used this month’s Soma. Asking starts again \(until); everything else still works." }
            return "\(Int(percent))% of \(trial ? "your trial’s" : "this month’s") Soma used, \(trial ? "ends" : "resets") \(until)"
        }
    }
    /// "off": no plan or trial. "unknown": it couldn't be checked, which may be someone who pays.
    public var access: String, canvas: Bool, budget: Budget?, starters: [String]
}

/// A reply in paragraphs and bullets, with its **bold** words. Soma writes nothing fancier than that.
public enum Prose {
    public struct Block: Equatable, Sendable { public let bullet: String?; public let words: AttributedString; init(bullet: String?, words: AttributedString) { self.bullet = bullet; self.words = words } }
    public static func blocks(_ text: String) -> [Block] {
        text.split(separator: "\n", omittingEmptySubsequences: true).map { raw in
            var line = raw.trimmingCharacters(in: .whitespaces), bullet: String?
            if let m = line.prefixMatch(of: /[-*•]\s+/) { bullet = "•"; line.removeSubrange(m.range) }
            else if let m = line.prefixMatch(of: /(\d{1,2}[.)])\s+/) { bullet = String(m.1); line.removeSubrange(m.range) }
            else if let m = line.prefixMatch(of: /#{1,4}\s+/) { line.removeSubrange(m.range); line = "**\(line)**" }
            return Block(bullet: bullet, words: (try? AttributedString(markdown: line, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace))) ?? AttributedString(line))
        }
    }
}
