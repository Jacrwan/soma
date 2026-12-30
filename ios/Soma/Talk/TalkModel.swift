import AVFoundation
import Observation
import SomaKit
import Speech

/// The chats with Soma. Everything it knows and does is the website's (src/native/talk.ts).
@MainActor @Observable final class TalkModel {
    private(set) var ready: TalkReady?
    private(set) var list: [TalkLine]?
    /// The chat on screen; nil is a new one that hasn't started.
    private(set) var talk: Talk?
    private(set) var asking = false
    /// Soma's answer as it arrives.
    private(set) var arriving = ""
    /// Offers being saved, by id.
    private(set) var saving: Set<String> = []
    var draft = ""
    var problem: String?
    @ObservationIgnored private let core: SomaCore
    @ObservationIgnored var changed: () -> Void = {}

    /// Where the last answer about their plan is kept, so the Soma button knows what it does before the next one is in.
    @ObservationIgnored private let disk: UserDefaults?
    private var known: String?

    init(core: SomaCore, disk: UserDefaults?) { self.core = core; self.disk = disk; known = disk?.string(forKey: "soma.access") }
    func forget() { known = nil; disk?.removeObject(forKey: "soma.access"); ready = nil; list = nil; talk = nil; asking = false; arriving = ""; draft = ""; problem = nil; saving = [] }

    /// Asking Soma is part of their plan (the website's rule, trials included). Only a plain no counts as one: not knowing yet may be someone who pays.
    var premium: Bool { known != "off" }
    /// Only whether they can ask, for the button.
    func check() async { if let r: TalkReady = try? await core.ask("talkReady") { take(r) } }
    private func take(_ next: TalkReady) {
        var next = next
        #if DEBUG
        if disk == nil, ProcessInfo.processInfo.arguments.contains("-free") { next.access = "off"; next.budget = nil }
        #endif
        ready = next
        guard next.access != "unknown" else { return }
        known = next.access; disk?.set(next.access, forKey: "soma.access")
    }

    func load() async {
        async let r: TalkReady? = try? core.ask("talkReady")
        async let l: [TalkLine]? = try? core.ask("talks")
        let (nextReady, nextList) = await (r, l)
        if let nextReady { take(nextReady) }
        if let nextList { list = nextList } else if list == nil { problem = "Your chats couldn’t load. Check your connection." }
    }
    /// Pieces of an answer, and the chat with their own message in it.
    func news(_ what: String, _ json: Data) {
        struct Of<T: Decodable>: Decodable { var value: T }
        struct Piece: Decodable { var chat: String, words: String }
        if what == "reply", asking, let p = try? JSONDecoder().decode(Of<Piece>.self, from: json).value { arriving = p.words }
        if what == "talk", asking, let t = try? CoreAnswer.decoder.decode(Of<Talk>.self, from: json).value { talk = t }
    }

    func open(_ id: String) async { do { talk = try await core.ask("talk", id); problem = nil } catch { problem = (error as? SomaError ?? .failed("")).errorDescription } }
    func startNew() { talk = nil; draft = ""; problem = nil }
    func delete(_ id: String) async {
        list?.removeAll { $0.id == id }
        if talk?.id == id { talk = nil }
        do { try await core.tell("deleteTalk", id) } catch { problem = (error as? SomaError ?? .failed("")).errorDescription; list = try? await core.ask("talks") }
    }

    func send(_ words: String) async {
        let text = words.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty, !asking, ready?.budget?.out != true else { return }
        draft = ""; problem = nil; asking = true; arriving = ""
        do { talk = try await core.ask("sendTalk", talk?.id, text) }
        catch { problem = (error as? SomaError ?? .failed("")).errorDescription; if talk?.messages.last?.words != text { draft = text } }
        asking = false; arriving = ""
        await load()
    }

    /// `ids` nil is everything still open in that reply.
    func answer(_ message: Talk.Message, _ ids: [String]?, accept: Bool) async {
        guard let id = talk?.id, saving.isEmpty else { return }
        saving = Set(ids ?? message.offers.filter { $0.state == .open }.map(\.id)); problem = nil
        struct Answer: Decodable { var chat: Talk, problem: String? }
        do {
            let a: Answer = try await core.ask("answerOffer", id, message.id, ids, accept)
            if talk?.id == id { talk = a.chat }
            problem = a.problem
            if accept { if a.problem == nil { Tap.good() }; changed() }
        } catch { problem = (error as? SomaError ?? .failed("")).errorDescription }
        saving = []
    }
}

/// Speaking to Soma: into the box, where nothing is sent until they press Send, or by holding the Soma button (Views/TabBar.swift).
/// It keeps listening through pauses, on the phone itself where the phone can.
@MainActor @Observable final class Dictation {
    enum Allowed { case yes, no, notAsked }
    private(set) var listening = false
    private(set) var words = ""
    /// How loud it is right now, 0 to 1.
    private(set) var level = 0.0
    var problem: String?
    @ObservationIgnored private let engine = AVAudioEngine()
    @ObservationIgnored private var request: SFSpeechAudioBufferRecognitionRequest?
    @ObservationIgnored private var task: SFSpeechRecognitionTask?
    @ObservationIgnored private var heard = Heard()
    /// Which recording this is, so the last one's words can't land in it.
    @ObservationIgnored private var turn = 0
    /// The phone has said all it's going to about this recording.
    @ObservationIgnored private var over = true
    static let refused = "Allow the microphone and speech recognition for Soma in Settings to talk to it."

    #if DEBUG
    /// The tests say something without a microphone: "-says" and the words.
    private static let says: String? = { let a = ProcessInfo.processInfo.arguments; return a.contains("-demo") ? a.firstIndex(of: "-says").map { a[$0 + 1] } : nil }()
    #endif

    static var allowed: Allowed {
        #if DEBUG
        if says != nil { return .yes }
        #endif
        let speech = SFSpeechRecognizer.authorizationStatus(), mic = AVAudioApplication.shared.recordPermission
        if speech == .denied || speech == .restricted || mic == .denied { return .no }
        return speech == .authorized && mic == .granted ? .yes : .notAsked
    }
    static func ask() async -> Bool {
        if allowed == .yes { return true }
        return await speech() ? await AVAudioApplication.requestRecordPermission() : false
    }
    /// The phone answers this one away from the main thread, so it can't belong to it: the app would stop right there.
    private nonisolated static func speech() async -> Bool { await withCheckedContinuation { c in SFSpeechRecognizer.requestAuthorization { c.resume(returning: $0 == .authorized) } } }

    func start(after typed: String = "", _ write: @escaping (String) -> Void = { _ in }) async {
        problem = nil; words = ""; level = 0; heard = Heard(); turn += 1
        let turn = turn
        guard await Self.ask() else { problem = Self.refused; return }
        #if DEBUG
        if let says = Self.says {
            listening = true
            Task { for w in says.split(separator: " ") { try? await Task.sleep(for: .milliseconds(120)); guard listening else { break }; words += (words.isEmpty ? "" : " ") + w; level = .random(in: 0.1...0.8) }; while listening { level = .random(in: 0...0.8); try? await Task.sleep(for: .milliseconds(140)) } }
            return
        }
        #endif
        guard let recognizer = SFSpeechRecognizer(), recognizer.isAvailable else { problem = "Dictation isn’t available right now."; return }
        let r = SFSpeechAudioBufferRecognitionRequest(); r.shouldReportPartialResults = true; r.addsPunctuation = true
        if recognizer.supportsOnDeviceRecognition { r.requiresOnDeviceRecognition = true }
        do {
            let s = AVAudioSession.sharedInstance(); try s.setCategory(.record, mode: .measurement, options: .duckOthers); try? s.setAllowHapticsAndSystemSoundsDuringRecording(true); try s.setActive(true, options: .notifyOthersOnDeactivation)
            let input = engine.inputNode, format = input.outputFormat(forBus: 0)
            guard format.sampleRate > 0 else { problem = "No microphone was found."; return }
            Self.tap(input, format, into: r) { [weak self] loud in Task { @MainActor in if self?.turn == turn, self?.listening == true { self?.level = loud } } }
            engine.prepare(); try engine.start()
        } catch { problem = "The microphone couldn’t start."; stop(); return }
        request = r; listening = true; over = false
        let before = typed.isEmpty || typed.hasSuffix(" ") ? typed : typed + " "
        task = recognizer.recognitionTask(with: r) { [weak self] result, error in
            let said = result?.bestTranscription.formattedString, paused = result?.speechRecognitionMetadata != nil, over = result?.isFinal == true || error != nil
            Task { @MainActor in
                guard let self, self.turn == turn, !self.over else { return }
                if let said { self.heard.take(said, paused: paused); self.words = self.heard.words; if self.listening { write(before + self.words) } }
                if over { self.over = true; if self.listening { self.stop() } }
            }
        }
    }
    private nonisolated static func tap(_ input: AVAudioInputNode, _ format: AVAudioFormat, into r: SFSpeechAudioBufferRecognitionRequest, loud: @escaping @Sendable (Double) -> Void) {
        input.installTap(onBus: 0, bufferSize: 2048, format: format) { buffer, _ in r.append(buffer); loud(volume(buffer)) }
    }
    /// A whisper is near 0, talking to the phone near 1.
    private nonisolated static func volume(_ buffer: AVAudioPCMBuffer) -> Double {
        guard let samples = buffer.floatChannelData?[0], buffer.frameLength > 0 else { return 0 }
        var sum: Float = 0
        for i in 0..<Int(buffer.frameLength) { sum += samples[i] * samples[i] }
        return min(1, max(0, (20 * log10(max(1e-6, Double((sum / Float(buffer.frameLength)).squareRoot()))) + 50) / 40))
    }
    private func close() {
        listening = false; level = 0
        if engine.isRunning { engine.stop(); engine.inputNode.removeTap(onBus: 0) }
        request?.endAudio(); request = nil
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }
    func stop() {
        guard listening || engine.isRunning else { return }
        close(); task?.finish(); task = nil
    }
    /// Stops, and waits a moment for the last words to be made out.
    func finish() async -> String {
        guard listening else { return words }
        close()
        for _ in 0..<30 where !over { try? await Task.sleep(for: .milliseconds(50)) }
        over = true; task?.cancel(); task = nil
        return words
    }
}
