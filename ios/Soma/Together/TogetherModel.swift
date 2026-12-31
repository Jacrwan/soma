import Observation
import SomaKit
import SwiftUI

/// Friends, messages, the race, rooms and their character. Who may see what is decided by Soma's database.
@MainActor @Observable final class TogetherModel {
    enum Page: String, Hashable { case race, rooms, friends, messages }
    /// A list that may not be switched on yet ("closed") or couldn't be read.
    enum Shelf<T: Equatable & Sendable>: Equatable, Sendable {
        case waiting, closed, failed(String), on(T)
        var value: T? { if case .on(let v) = self { v } else { nil } }
        var waiting: Bool { self == .waiting }
    }
    var page: Page = .friends
    private(set) var home: Together?
    private(set) var friends: Shelf<Friends> = .waiting
    private(set) var chats: Shelf<ChatList> = .waiting
    private(set) var race: Shelf<Race> = .waiting
    private(set) var rooms: Shelf<Rooms> = .waiting
    private(set) var wardrobe: Wardrobe?
    /// The conversation to open next, by username.
    var talkTo: Person?
    @ObservationIgnored let core: SomaCore
    /// They sat down in a room, or chose a new look.
    @ObservationIgnored var entered: (Rooms.Mine, Bool) -> Void = { _, _ in }
    @ObservationIgnored var dressed: (String) -> Void = { _ in }
    /// Who's studying was read while the app is open.
    @ObservationIgnored var saw: ([Person]) -> Void = { _ in }
    @ObservationIgnored private var chosen = false

    init(core: SomaCore) { self.core = core }
    func forget() { home = nil; friends = .waiting; chats = .waiting; race = .waiting; rooms = .waiting; wardrobe = nil; talkTo = nil; page = .friends; chosen = false }

    #if DEBUG
    func start(at place: String) { if let p = Page(rawValue: ["map": "race", "team": "friends", "add": "friends", "chat": "messages", "make": "rooms", "character": "rooms"][place] ?? place) { page = p; chosen = true } }
    #endif

    var look: String? { wardrobe?.look }
    var top: String { wardrobe?.top ?? "oklch(46% .19 266)" }
    var pages: [(value: Page, name: String, count: Int)] {
        var p: [(Page, String, Int)] = []
        if home?.open?.race == true { p.append((.race, "Race", 0)) }
        if home?.open?.rooms == true { p.append((.rooms, "Rooms", rooms.value?.invites.count ?? 0)) }
        return p + [(.friends, "Friends", friends.value?.asks.count ?? 0), (.messages, "Messages", chats.value?.unread ?? 0)]
    }
    var news: Int { (friends.value?.asks.count ?? 0) + (chats.value?.unread ?? 0) + (home?.open?.rooms == true ? rooms.value?.invites.count ?? 0 : 0) }

    static func words(_ e: Error) -> String { (e as? SomaError ?? .failed("")).errorDescription ?? "" }
    private func read<T: Codable & Equatable & Sendable>(_ name: String, _ now: Shelf<T>) async -> Shelf<T> {
        do { let v: T? = try await core.ask(name); return v.map { .on($0) } ?? .closed }
        catch is CancellationError { return now }
        // A failed refresh keeps what's on the page.
        catch { return now.value == nil ? .failed(Self.words(error)) : now }
    }

    /// Everything the tab and its badge need. Often: friends and messages. The rest when its page is open.
    func load() async {
        if home == nil || home?.open == nil || home?.teamKnown == false { await loadHome() }
        if wardrobe == nil { await loadWardrobe() }
        friends = await read("friends", friends); chats = await read("chats", chats)
        if let f = friends.value { saw(f.friends) }
        if home?.open?.rooms == true { await loadRooms() }
    }
    func loadHome() async {
        guard let h: Together = try? await core.ask("together") else { return }
        home = h
        if !chosen { chosen = true; if h.open?.race == true { page = .race } }
        if !pages.contains(where: { $0.value == page }) { page = .friends }
    }
    func loadPage() async { switch page { case .race: race = await read("race", race); case .rooms: await loadRooms(); case .friends: friends = await read("friends", friends); case .messages: chats = await read("chats", chats) } }
    /// For the line on Today, when the race is on.
    func loadRace() async { if home?.open?.race == true { race = await read("race", race) } }
    func loadChats() async { chats = await read("chats", chats) }
    func loadRooms() async { rooms = await read("rooms", rooms) }

    // MARK: Friends

    struct Done: Decodable { var done: Bool, home: Friends }
    struct Asked: Decodable { var words: String, home: Friends }
    /// Nil when it's done, else what to say.
    func friend(_ action: String, _ who: String) async -> String? {
        do { let d: Done = try await core.ask("friendAct", action, who); friends = .on(d.home); if action == "accept" { Tap.good() }; return nil } catch { return Self.words(error) }
    }
    func add(_ username: String) async throws -> String { let a: Asked = try await core.ask("friendAsk", username); friends = .on(a.home); return a.words }
    func save(username: String, name: String, sharing: Bool) async -> String? {
        do { friends = .on(try await core.ask("friendSave", username, name, sharing)); await loadChats(); if home?.open?.rooms == true { await loadRooms() }; return nil } catch { return Self.words(error) }
    }

    // MARK: Team

    func join(_ email: String, code: String) async throws { home = try await core.ask("teamJoin", email, code); Tap.good(); await loadPage(); if home?.open?.rooms == true { await loadRooms() } }

    // MARK: Character

    func loadWardrobe() async { if let w: Wardrobe = try? await core.ask("character") { wardrobe = w } }
    private(set) var dressing = false
    private(set) var dressProblem: String?
    @ObservationIgnored private var wanted: String?
    /// Shown at once and saved to the account as it changes: one save at a time, and only the latest look.
    func dress(_ look: Look) {
        dressed(look.text)
        wardrobe?.look = look.text; wanted = look.text
        guard !dressing else { return }
        dressing = true; dressProblem = nil
        Task {
            while let next = wanted {
                wanted = nil
                do { try await core.tell("dress", next) } catch { if wanted == nil { dressProblem = "Couldn’t save your character. \(Self.words(error))" } }
            }
            dressing = false
        }
    }

    // MARK: Rooms

    func room(_ what: String, _ arguments: any Encodable...) async -> String? {
        do {
            let next: Rooms?
            switch arguments.count { case 0: next = try await core.ask(what); case 1: next = try await core.ask(what, arguments[0]); default: next = try await core.ask(what, arguments[0], arguments[1]) }
            rooms = next.map { .on($0) } ?? .closed
            if what != "roomLeave", let r = next?.room { entered(r, arguments.count > 1 && (arguments[1] as? Bool ?? true)) }
            return nil
        } catch { return Self.words(error) }
    }
}
