import SomaKit
import WebKit

/// Runs Soma's planning code (src/native/core.ts) in a web view that's never shown. The page
/// is empty and local; only its address is somastudy.app, so the code can call Soma's own API.
@MainActor final class SomaCore: NSObject, WKScriptMessageHandlerWithReply, WKNavigationDelegate {
    private let account: AccountClient?, demo: Bool
    private var web: WKWebView?
    private var starting: Task<WKWebView, Error>?
    private var loaded: CheckedContinuation<Void, Error>?
    private(set) var settings: AccountSettings?
    /// Something happened without being asked: Soma's words arriving, Canvas read again.
    var onNews: (@MainActor (_ what: String, _ json: Data) -> Void)?

    /// Without an account: the made-up student.
    init(account: AccountClient?) { self.account = account; demo = account == nil }

    // MARK: What the app can ask

    func open() async throws -> AccountSettings {
        if let settings { return settings }
        let s: AccountSettings = try await call("open")
        settings = s
        return s
    }
    func plan(from: Int, days: Int) async throws -> Plan { _ = try await open(); return try await call("plan", "\(from), \(days)") }
    func check(_ block: PlanBlock, done: Bool) async throws {
        _ = try await open()
        let _: Nothing = try await call("check", "\(literal(block.id)), \(literal(block.day)), \(done)")
    }
    /// Moves missed and unfinished work on. True when the plan changed.
    func refresh() async throws -> Bool { _ = try await open(); return try await call("refresh") }

    /// "payment" or "ended" when the website would show its paywall.
    func locked() async throws -> String? { try await call("locked") }

    /// "school", "soma" or a school, as the website stores it.
    func save(colors: String) async throws {
        _ = try await open()
        let _: Nothing = try await call("saveColors", literal(colors))
        settings?.colors = colors
    }

    /// Any other question to the shared code, by the name it has in src/native.
    func ask<T: Decodable>(_ name: String, _ arguments: any Encodable...) async throws -> T {
        _ = try await open()
        return try await call(name, arguments.map(json).joined(separator: ", "))
    }
    /// The same, when there's nothing to answer.
    func tell(_ name: String, _ arguments: any Encodable...) async throws {
        _ = try await open()
        let _: Nothing = try await call(name, arguments.map(json).joined(separator: ", "))
    }

    /// Read the settings again next time: study hours changed on the website decide where work goes.
    func forgetSettings() { settings = nil }

    /// Another account, or signed out: nothing of the last one stays.
    private var owner = 0
    func close() async {
        owner += 1
        starting?.cancel(); starting = nil
        let store = web?.configuration.websiteDataStore
        web = nil; settings = nil
        await store?.removeData(ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(), modifiedSince: .distantPast)
    }

    // MARK: -

    struct Nothing: Decodable { init(from decoder: Decoder) throws {} }
    private func literal(_ s: String) -> String { json(s) }
    private func json(_ value: any Encodable) -> String {
        let e = JSONEncoder()
        e.dateEncodingStrategy = .custom { date, encoder in var c = encoder.singleValueContainer(); try c.encode(Moment.iso(date)) }
        return (try? e.encode(value)).flatMap { String(data: $0, encoding: .utf8) } ?? "null"
    }

    private func call<T: Decodable>(_ name: String, _ arguments: String = "") async throws -> T {
        let web = try await page()
        let answer = try await web.callAsyncJavaScript("return await window.soma.\(name)(\(arguments))", contentWorld: .page)
        guard let json = answer as? String else { throw SomaError.failed("no answer") }
        // Nothing to say comes back as null, and sometimes that is the answer.
        if json == #"{"ok":null}"# {
            if T.self == Nothing.self { return try JSONDecoder().decode(T.self, from: Data("{}".utf8)) }
            if let empty = T.self as? any ExpressibleByNilLiteral.Type { return empty.init(nilLiteral: ()) as! T }
        }
        #if DEBUG
        do { return try CoreAnswer.decode(T.self, from: json) }
        catch SomaError.failed(let why) { print("core \(name): \(why) \(json.prefix(300))"); throw SomaError.failed(why) }
        #else
        return try CoreAnswer.decode(T.self, from: json)
        #endif
    }

    private func page() async throws -> WKWebView {
        if let web { return web }
        if let starting { return try await starting.value }
        // A page started with nobody signed in would answer "signed out" to the next person too.
        if let account, await account.session == nil { throw SomaError.signedOut }
        if let web { return web }
        if let starting { return try await starting.value }
        let mine = owner
        let task = Task { try await start() }
        starting = task
        defer { if mine == owner { starting = nil } }
        let ready = try await task.value
        guard mine == owner else { throw SomaError.signedOut }
        web = ready
        return ready
    }

    private func start() async throws -> WKWebView {
        guard let file = Bundle.main.url(forResource: demo ? "core-demo" : "core", withExtension: "js"), let code = try? String(contentsOf: file, encoding: .utf8)
        else { throw SomaError.failed("core missing: run npm run ios") }
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "somaToken")
        config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "somaNews")
        if let account, let s = await account.session {
            // What a browser would keep for this student (what's crossed off, what Canvas said last), in a place of
            // their own that signing out empties. Without it every launch would start from nothing.
            if let id = UUID(uuidString: s.userId) { config.websiteDataStore = WKWebsiteDataStore(forIdentifier: id) }
            let host = ["url": account.server.supabase.absoluteString, "key": account.server.key, "userId": s.userId, "email": s.email]
            let json = String(data: try JSONEncoder().encode(host), encoding: .utf8)!
            config.userContentController.addUserScript(WKUserScript(source: "window.__SOMA_HOST__ = \(json)", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        config.userContentController.addUserScript(WKUserScript(source: code, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
        let view = WKWebView(frame: .zero, configuration: config)
        view.navigationDelegate = self
        view.isInspectable = false
        try await withCheckedThrowingContinuation { (c: CheckedContinuation<Void, Error>) in
            loaded = c
            view.loadHTMLString("<!doctype html><title>Soma</title>", baseURL: account?.server.site ?? URL(string: "https://demo.somastudy.app")!)
        }
        return view
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { loaded?.resume(); loaded = nil }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { loaded?.resume(throwing: error); loaded = nil }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { loaded?.resume(throwing: error); loaded = nil }
    /// iOS took the memory back while the app was away. The next question starts a new one.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { web = nil; settings = nil }
    /// It never goes anywhere but the empty page.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy { action.navigationType == .other && loaded != nil ? .allow : .cancel }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) async -> (Any?, String?) {
        if message.name == "somaNews" {
            struct News: Decodable { var what: String }
            if let text = message.body as? String, let n = try? JSONDecoder().decode(News.self, from: Data(text.utf8)) { onNews?(n.what, Data(text.utf8)) }
            return (nil, nil)
        }
        guard message.frameInfo.isMainFrame, let account else { return (nil, nil) }
        do { return (try await account.token(), nil) }
        catch SomaError.signedOut { return (nil, nil) }
        catch { return (nil, "offline") }
    }
}
