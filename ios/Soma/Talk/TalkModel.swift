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

    init(core: SomaCore) { self.core = core }
    func forget() { ready = nil; list = nil; talk = nil; asking = false; arriving = ""; draft = ""; problem = nil; saving = [] }

    func load() async {
        async let r: TalkReady? = try? core.ask("talkReady")
        async let l: [TalkLine]? = try? core.ask("talks")
        let (nextReady, nextList) = await (r, l)
        if let nextReady { ready = nextReady }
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

/// Speaking into the box. It keeps listening through pauses, on the phone itself where the phone can, and nothing is sent until they press Send.
@MainActor @Observable final class Dictation {
    private(set) var listening = false
    var problem: String?
    @ObservationIgnored private let engine = AVAudioEngine()
    @ObservationIgnored private var request: SFSpeechAudioBufferRecognitionRequest?
    @ObservationIgnored private var task: SFSpeechRecognitionTask?
    var possible: Bool { SFSpeechRecognizer()?.isAvailable == true }

    func start(after typed: String, _ write: @escaping (String) -> Void) async {
        problem = nil
        let allowed = await withCheckedContinuation { c in SFSpeechRecognizer.requestAuthorization { c.resume(returning: $0 == .authorized) } }
        guard allowed, await AVAudioApplication.requestRecordPermission() else { problem = "Allow the microphone and speech recognition for Soma in Settings to dictate."; return }
        guard let recognizer = SFSpeechRecognizer(), recognizer.isAvailable else { problem = "Dictation isn’t available right now."; return }
        let r = SFSpeechAudioBufferRecognitionRequest(); r.shouldReportPartialResults = true; r.addsPunctuation = true
        if recognizer.supportsOnDeviceRecognition { r.requiresOnDeviceRecognition = true }
        do {
            let s = AVAudioSession.sharedInstance(); try s.setCategory(.record, mode: .measurement, options: .duckOthers); try s.setActive(true, options: .notifyOthersOnDeactivation)
            let input = engine.inputNode, format = input.outputFormat(forBus: 0)
            guard format.sampleRate > 0 else { problem = "No microphone was found."; return }
            Self.tap(input, format, into: r)
            engine.prepare(); try engine.start()
        } catch { problem = "The microphone couldn’t start."; stop(); return }
        request = r; listening = true
        let before = typed.isEmpty || typed.hasSuffix(" ") ? typed : typed + " "
        task = recognizer.recognitionTask(with: r) { [weak self] result, error in
            let words = result?.bestTranscription.formattedString, over = result?.isFinal == true || error != nil
            Task { @MainActor in if let words, self?.listening == true { write(before + words) }; if over { self?.stop() } }
        }
    }
    private nonisolated static func tap(_ input: AVAudioInputNode, _ format: AVAudioFormat, into r: SFSpeechAudioBufferRecognitionRequest) { input.installTap(onBus: 0, bufferSize: 1024, format: format) { buffer, _ in r.append(buffer) } }
    func stop() {
        guard listening || engine.isRunning else { return }
        listening = false
        engine.stop(); engine.inputNode.removeTap(onBus: 0); request?.endAudio(); task?.finish(); request = nil; task = nil
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }
}
