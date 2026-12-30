import AVFoundation
import Observation
import SomaKit
import SwiftUI

/// The study room you're in. It goes on while you look at the rest of the app, with your microphone and camera off.
@MainActor @Observable final class RoomModel {
    private(set) var now: RoomNow?
    /// The name while it opens.
    private(set) var name = ""
    /// The room is on screen, over everything else.
    var showing = false
    private(set) var opening = false
    var problem: String?
    private(set) var chat: Conversation?
    /// People who left while you're here can still be reported or blocked.
    private(set) var met: [RoomNow.Mate] = []
    /// Messages that came in while the chat wasn't open.
    private(set) var unread = 0
    var reading = false { didSet { if reading { unread = 0 } } }
    @ObservationIgnored private(set) var web: RoomWeb?
    private let core: SomaCore, account: AccountClient?
    @ObservationIgnored private var newest: Int?
    @ObservationIgnored private var watching: Task<Void, Never>?
    @ObservationIgnored private var before: (mic: Bool, camera: Bool) = (false, false)
    @ObservationIgnored private var says: [String: String] = [:]
    /// The room ended: left, dropped or removed. With what to say about it.
    @ObservationIgnored var over: (String?) -> Void = { _ in }
    @ObservationIgnored var look: () -> String = { "" }

    init(core: SomaCore, account: AccountClient?) { self.core = core; self.account = account }
    var here: Bool { web != nil }
    var left: [RoomNow.Mate] { met.filter { m in !(now?.people.contains { $0.username == m.username } ?? false) } }

    // MARK: In and out

    func enter(id: String, name: String, open: Bool) async {
        guard web == nil else { showing = true; return }
        self.name = name; showing = true; opening = true; problem = nil; met = []; unread = 0; newest = nil; says = [:]
        let web = RoomWeb(account: account) { [weak self] what, json in self?.news(what, json) }
        self.web = web
        park()
        do {
            struct First: Encodable { var look: String, note: String }; struct Which: Encodable { var id: String, name: String, open: Bool }
            try await web.start("\(Self.json(First(look: look(), note: note))), \(Self.json(Which(id: id, name: name, open: open)))")
            guard self.web === web else { return }
            opening = false; listen()
        } catch { if self.web === web { opening = false; problem = "The room didn’t open. \(TogetherModel.words(error))" } }
    }
    func leave() async {
        guard let web else { showing = false; return }
        do { try await web.run("leave"); end(nil) } catch { problem = TogetherModel.words(error) }
    }
    /// Back to the rest of the app without leaving: others still see you there, and can't hear or see you.
    func hide() {
        before = (now?.mic == .on, now?.camera.live ?? false)
        if before.mic { press("mic", "false") }; if before.camera { press("camera", "false") }
        showing = false
    }
    func back() { showing = true; if before.mic { press("mic", "true") }; if before.camera { press("camera", "true") }; before = (false, false) }
    /// Signed out, or it's over.
    func end(_ words: String?) {
        watching?.cancel(); watching = nil; web?.close(); web = nil; chat = nil; now = nil; showing = false; opening = false; reading = false
        UIApplication.shared.isIdleTimerDisabled = false
        over(words)
    }

    private func news(_ what: String, _ json: Data) {
        switch what {
        case "room":
            struct News: Decodable { var value: RoomNow }
            guard let next = try? JSONDecoder().decode(News.self, from: json).value else { return }
            for m in next.people { if let i = met.firstIndex(where: { $0.username == m.username }) { met[i] = m } else { met.append(m) } }
            if next != now { now = next; name = next.name }
            opening = false
        case "over":
            struct News: Decodable { struct Value: Decodable { var lost: String, removed: Bool }; var value: Value }
            let v = try? JSONDecoder().decode(News.self, from: json).value
            end(v.flatMap { $0.lost.isEmpty ? nil : $0.removed ? "You were removed from \($0.lost) by its leader." : "You were away for a few minutes, so your seat in \($0.lost) was freed." })
        case "nudge": Task { await chat?.load(); fresh() }
        case "died": end("The room closed because the iPhone ran low on memory. Your seat is held for a few minutes.")
        default: break
        }
    }

    // MARK: What can be pressed

    private static func json(_ v: some Encodable) -> String { String(data: (try? JSONEncoder().encode(v)) ?? Data("null".utf8), encoding: .utf8)! }
    private func press(_ what: String, _ argument: String = "") { Task { [web] in try? await web?.run(what, argument) } }
    func ask(_ what: String, _ who: String) async -> String? { do { try await web?.run(what, Self.json(who)); return nil } catch { return TogetherModel.words(error) } }

    /// The iPhone's own question comes first, so a no can be told apart from a microphone that's broken.
    func mic(_ on: Bool) { Tap.light(); Task { if on { _ = await AVCaptureDevice.requestAccess(for: .audio) }; press("mic", "\(on)") } }
    func camera(_ on: Bool) { Tap.light(); Task { if on { _ = await AVCaptureDevice.requestAccess(for: .video) }; press("camera", "\(on)") } }
    func quiet(_ on: Bool) { press("quiet", "\(on)") }
    func real(_ on: Bool) { press("real", "\(on)") }
    func center() { press("center") }
    func hear() { press("hear_") }
    func again() { press("again") }
    func calm() { press("calm") }
    func face(_ what: String) { press("face", Self.json(what)) }
    func place(_ to: String) { now?.place = to; press("place", Self.json(to)) }
    /// Shows or hides the small picture of what your camera sees.
    func eye(_ on: Bool) { press("hear", "{eye: \(on)}") }
    func wear(_ look: String) { press("hear", Self.json(["look": look])) }
    /// Under your own desk: what the timer is on.
    private(set) var note = "Timer off"
    func say(_ note: String) { guard note != self.note else { return }; self.note = note; press("hear", Self.json(["note": note])) }

    // MARK: Its chat

    private func listen() {
        let talk = Conversation(nil, core: core); chat = talk
        talk.sent = { [weak self] in self?.press("nudge") }
        watching = Task { [weak self] in while !Task.isCancelled { await talk.load(); self?.fresh(); try? await Task.sleep(for: .seconds(self?.reading == true ? 3 : 6)) } }
    }
    /// What was just written also shows for a moment at the desk of whoever wrote it.
    private func fresh() {
        guard let chat, chat.ready else { return }
        let last = chat.messages.last?.id ?? 0; defer { newest = max(newest ?? 0, last) }
        guard let newest else { return }
        let new = chat.messages.filter { $0.id > newest && !$0.mine }
        guard !new.isEmpty else { return }
        if !reading { unread += new.count; Tap.light() }
        for m in new { if let who = m.username { says[who] = m.text; Task { try? await Task.sleep(for: .seconds(8)); if says[who] == m.text { says[who] = nil; tellSays() } } } }
        tellSays()
    }
    private func tellSays() { press("hear", "{says: \(Self.json(says))}") }

    // MARK: Where it is drawn

    /// iOS stops a web view that isn't in a window, so out of sight it sits just beside the screen.
    func park() {
        guard let web, let window = UIApplication.shared.connectedScenes.compactMap({ ($0 as? UIWindowScene)?.keyWindow }).first else { return }
        web.view.removeFromSuperview(); web.view.frame = window.bounds.offsetBy(dx: -window.bounds.width * 2, dy: 0); window.insertSubview(web.view, at: 0)
    }
}

struct RoomPicture: UIViewRepresentable {
    let room: RoomModel
    func makeUIView(context: Context) -> Stage { let s = Stage(); s.room = room; if let v = room.web?.view { v.removeFromSuperview(); s.addSubview(v) }; return s }
    func updateUIView(_ s: Stage, context: Context) {}
    static func dismantleUIView(_ s: Stage, coordinator: ()) { if s.subviews.first != nil { s.room?.park() } }
    final class Stage: UIView { weak var room: RoomModel?; override func layoutSubviews() { super.layoutSubviews(); subviews.first?.frame = bounds } }
}
