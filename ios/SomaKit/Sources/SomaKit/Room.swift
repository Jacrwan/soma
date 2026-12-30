import Foundation

/// The study room you're in, as src/native/room.tsx tells it whenever something changes.
public struct RoomNow: Codable, Equatable, Sendable {
    public struct Mate: Codable, Equatable, Identifiable, Sendable {
        public var username: String, name: String
        public var school: String?, schoolName: String?
        public var character: String, note: String
        public var away: Bool, studying: Bool, mic: Bool, cam: Bool, talking: Bool, phone: Bool
        public var id: String { username }
    }
    public enum Line: String, Codable, Sendable { case off, connecting, on, limit, moved, failed }
    public enum Mic: String, Codable, Sendable { case off, asking, on, denied, none, failed }
    public enum Camera: String, Codable, Sendable { case off, asking, loading, on, lost, denied, none, failed
        public var live: Bool { self == .on || self == .lost }
        public var busy: Bool { self == .asking || self == .loading }
    }
    public enum Doing: String, Codable, Sendable { case type, read, write, phone
        public var words: String { switch self { case .type: "on your laptop"; case .read: "reading"; case .write: "writing"; case .phone: "on your phone" } }
    }
    /// Your real camera, shown instead of the character.
    public enum Real: String, Codable, Sendable { case off, starting, on, plan, full, failed }

    public var id: String, name: String, open: Bool, school: String
    /// You lead it; and whether this room has leaders at all.
    public var mine: Bool, led: Bool
    public var leader: String?
    public var invited: [String], place: String, leads: Bool, late: Bool
    public var error: String?
    public var people: [Mate]
    public var line: Line, mic: Mic, quiet: Bool, tap: Bool, camera: Camera
    public var doing: Doing?
    public var talking: Bool, phone: Bool, real: Real, may: Bool

    public var picksPlace: Bool { mine || !led }

    /// The one line worth reading right now, and whether trying again could help.
    public var says: (words: String, again: String?)? {
        if leads { return ("You lead this room now. You pick the background, and can remove people.", nil) }
        switch mic {
        case .denied: return ("Soma can’t use the microphone. Turn it on in the iPhone’s Settings, under Soma.", nil)
        case .none: return ("No microphone found.", nil)
        case .failed: return ("The microphone didn’t start. Close other apps that use it, then try again.", nil)
        default: break
        }
        switch line {
        case .limit: return ("Voice and moving characters are paused for now. Everything else in the room works.", nil)
        case .moved: return ("You’re in this room on another device too, and voice is on there.", "Use it here")
        case .failed: return ("Couldn’t connect voice. Your network may be blocking it.", "Try again")
        case .connecting: return ("Connecting you to the others", nil)
        default: break
        }
        return late ? ("Couldn’t reach Soma for a moment. Others may see you as away until it’s back.", nil) : nil
    }
}
