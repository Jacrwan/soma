import SomaKit
import SwiftUI
import WebKit

/// The 3D characters, drawn by the website's own code (src/native/studio.ts) in a web view that never leaves the phone.
/// Out of sight it takes the pictures beside names; on the character page it's the big one that moves.
@MainActor @Observable final class Studio: NSObject, WKNavigationDelegate {
    static let shared = Studio()
    /// Taken pictures, by look, top color and size. Views watch this.
    private(set) var pictures: [String: UIImage] = [:]
    @ObservationIgnored let web: WKWebView
    @ObservationIgnored private var ready: Task<Bool, Never>?
    @ObservationIgnored private var loaded: CheckedContinuation<Void, Never>?
    @ObservationIgnored private var asked: Set<String> = []
    @ObservationIgnored private var line: Task<Void, Never>?
    @ObservationIgnored private let shelf = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appending(path: "characters-1")

    private override init() {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        web = WKWebView(frame: CGRect(x: 0, y: 0, width: 200, height: 200), configuration: config)
        super.init()
        web.navigationDelegate = self; web.isOpaque = false; web.backgroundColor = .clear; web.scrollView.isScrollEnabled = false; web.scrollView.contentInsetAdjustmentBehavior = .never; web.isUserInteractionEnabled = false; web.isAccessibilityElement = false
        try? FileManager.default.createDirectory(at: shelf, withIntermediateDirectories: true)
    }

    /// Somewhere for it to be: iOS stops a web view that isn't in a window.
    func park(in window: UIWindow?) {
        guard let window, web.window == nil else { return }
        web.frame = CGRect(x: -400, y: 0, width: 200, height: 200); window.insertSubview(web, at: 0)
    }

    private func start() async -> Bool {
        if let ready { return await ready.value }
        let task = Task { @MainActor in
            guard let file = Bundle.main.url(forResource: "studio", withExtension: "js"), let code = try? String(contentsOf: file, encoding: .utf8) else { return false }
            web.configuration.userContentController.addUserScript(WKUserScript(source: code, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
            await withCheckedContinuation { c in
                loaded = c
                web.loadHTMLString("<!doctype html><meta name=viewport content='width=device-width,initial-scale=1,user-scalable=no'><style>html,body{margin:0;height:100%;background:transparent;overflow:hidden}canvas{width:100%;height:100%;display:block}</style><body>", baseURL: nil)
            }
            return (try? await web.callAsyncJavaScript("return window.studio.able()", contentWorld: .page) as? Bool) ?? false
        }
        ready = task
        return await task.value
    }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { loaded?.resume(); loaded = nil }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { loaded?.resume(); loaded = nil }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { ready = nil; asked = []; web.configuration.userContentController.removeAllUserScripts() }

    // MARK: Pictures

    /// The school's color only matters to someone wearing it.
    static func key(_ look: String, _ top: String, _ px: Int) -> String { "\(look)|\(look.split(separator: ".").dropFirst(6).first == "school" ? top : "")|\(px)" }
    private func file(_ key: String) -> URL { shelf.appending(path: key.map { $0.isLetter || $0.isNumber || $0 == "." ? String($0) : "_" }.joined() + ".png") }

    /// Asks for a picture; it turns up in `pictures`.
    func want(_ look: String, _ top: String, _ px: Int) {
        let key = Self.key(look, top, px)
        guard pictures[key] == nil, asked.insert(key).inserted else { return }
        let file = file(key)
        if let had = UIImage(contentsOfFile: file.path) { pictures[key] = had; return }
        take(key, file) { "return await window.studio.photo(\(Self.quoted(look)), \(Self.quoted(top)), \(px))" }
    }
    func wantScene(_ scene: String) {
        let key = "scene:\(scene)"
        guard pictures[key] == nil, asked.insert(key).inserted else { return }
        let file = file(key)
        if let had = UIImage(contentsOfFile: file.path) { pictures[key] = had; return }
        take(key, file) { "return window.studio.wall(\(Self.quoted(scene)), 480, 360)" }
    }
    /// One at a time: each takes a moment to sculpt.
    private func take(_ key: String, _ file: URL, _ script: @escaping () -> String) {
        let before = line
        line = Task {
            await before?.value
            guard await start(), let url = try? await web.callAsyncJavaScript(script(), contentWorld: .page) as? String, let comma = url.firstIndex(of: ","), let data = Data(base64Encoded: String(url[url.index(after: comma)...])), let picture = UIImage(data: data) else { asked.remove(key); return }
            withAnimation(.easeOut(duration: 0.2)) { pictures[key] = picture }
            try? data.write(to: file)
        }
    }

    // MARK: The big one

    func show(_ look: String, _ top: String) async { guard await start() else { return }; _ = try? await web.callAsyncJavaScript("window.studio.show(\(Self.quoted(look)), \(Self.quoted(top)))", contentWorld: .page) }
    func turn(_ x: Double, _ y: Double) { web.evaluateJavaScript("window.studio?.look(\(x), \(y))") }
    func act(_ what: String) { web.evaluateJavaScript("window.studio?.act(\(Self.quoted(what)))") }
    func hide() { web.evaluateJavaScript("window.studio?.hide()") }

    private static func quoted(_ s: String) -> String { String(data: (try? JSONEncoder().encode(s)) ?? Data("\"\"".utf8), encoding: .utf8)! }
}

/// A character that moves, filling the space it's given.
struct LiveCharacter: UIViewRepresentable {
    let look: String, top: String
    final class Stage: UIView { override func layoutSubviews() { super.layoutSubviews(); subviews.first?.frame = bounds } }
    func makeUIView(context: Context) -> UIView {
        let stage = Stage(), web = Studio.shared.web
        web.removeFromSuperview(); web.frame = stage.bounds; stage.addSubview(web)
        return stage
    }
    func updateUIView(_ view: UIView, context: Context) { Task { await Studio.shared.show(look, top) } }
    static func dismantleUIView(_ view: UIView, coordinator: ()) {
        let window = view.window ?? UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first
        Studio.shared.hide(); Studio.shared.web.removeFromSuperview(); Studio.shared.park(in: window)
    }
}

/// Someone's picture: their character, or the first letter of their name.
struct Face: View {
    @Environment(\.palette) private var palette
    let name: String
    var look: String?
    /// The color of a top in their school's color.
    var top = "oklch(46% .19 266)"
    var size: CGFloat = 40
    var here: Bool?
    private var px: Int { size > 90 ? 400 : 160 }
    var body: some View {
        ZStack {
            Circle().fill(Color(palette.raised))
            if let look, let picture = Studio.shared.pictures[Studio.key(look, top, px)] { Image(uiImage: picture).resizable().scaledToFill().transition(.opacity) }
            else if look == nil { Text(name.first.map { String($0).uppercased() } ?? "?").font(.system(size: size * 0.42, weight: .semibold)).foregroundStyle(Color(palette.text)) }
        }
        .frame(width: size, height: size).clipShape(.circle)
        .overlay(alignment: .bottomTrailing) {
            if here == true { Circle().fill(Color(palette.success)).frame(width: max(10, size * 0.27), height: max(10, size * 0.27)).overlay(Circle().stroke(Color(palette.card), lineWidth: 2)) }
        }
        .accessibilityHidden(true)
        .task(id: look) { if let look { Studio.shared.want(look, top, px) } }
    }
}

/// A character standing in its place, for a card.
struct Portrait: View {
    @Environment(\.accessibilityReduceMotion) private var still
    let looks: [String], top: String, scene: String
    /// In the list of rooms: they look up, one after another, while you're being let in. Nil elsewhere: they stand still.
    var up: Bool?
    var body: some View {
        GeometryReader { box in
            ZStack(alignment: .bottom) {
                Color(scene == "night" ? OKLCH(28, 0.04, 275) : OKLCH(78, 0.04, 70))
                if let wall = Studio.shared.pictures["scene:\(scene)"] { Image(uiImage: wall).resizable().scaledToFill().frame(width: box.size.width, height: box.size.height).blur(radius: 1.5).clipped() }
                HStack(spacing: -box.size.height * 0.22) {
                    ForEach(Array(looks.prefix(3).enumerated()), id: \.offset) { i, look in
                        Group { if let p = Studio.shared.pictures[Studio.key(look, top, 400)] { Image(uiImage: p).resizable().scaledToFit().transition(still || up == nil ? .opacity : .offset(y: 18).combined(with: .opacity)) } else { Color.clear } }
                            .frame(width: min(box.size.height, box.size.width / CGFloat(max(1, min(3, looks.count))) * 1.25), height: box.size.height * 0.95, alignment: .bottom)
                            .scaleEffect(up == true && !still ? 1.06 : 1, anchor: .bottom).offset(y: up == false && !still ? box.size.height * 0.06 : 0)
                            .animation(still ? nil : .spring(duration: 0.4, bounce: 0.35).delay(Double(i) * 0.05), value: up)
                            .task(id: look) { Studio.shared.want(look, top, 400) }
                    }
                }
            }
            .frame(width: box.size.width, height: box.size.height).clipped()
        }
        .task(id: scene) { Studio.shared.wantScene(scene) }
        .accessibilityHidden(true)
    }
}
