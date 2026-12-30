import SomaKit
import WebKit

/// The web view a study room is drawn in. Its page, the 3D and the models that read a face all come out of
/// the app itself (ios/Soma/Core/room, from src/native/room.tsx); only Soma's own server is asked for anything.
@MainActor final class RoomWeb: NSObject, WKScriptMessageHandlerWithReply, WKNavigationDelegate, WKUIDelegate {
    static let scheme = "soma-room"
    let view: WKWebView
    private let files = RoomFiles()
    private let account: AccountClient?
    private let onNews: @MainActor (String, Data) -> Void
    private var loaded: CheckedContinuation<Void, Never>?

    init(account: AccountClient?, onNews: @escaping @MainActor (String, Data) -> Void) {
        self.account = account; self.onNews = onNews
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.setURLSchemeHandler(files, forURLScheme: Self.scheme)
        config.allowsInlineMediaPlayback = true; config.mediaTypesRequiringUserActionForPlayback = []
        view = WKWebView(frame: UIScreen.main.bounds, configuration: config)
        super.init()
        view.configuration.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "somaToken")
        view.configuration.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "somaNews")
        view.configuration.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "somaApi")
        view.navigationDelegate = self; view.uiDelegate = self
        view.isOpaque = false; view.backgroundColor = UIColor(red: 0.36, green: 0.27, blue: 0.21, alpha: 1)
        view.scrollView.isScrollEnabled = false; view.scrollView.contentInsetAdjustmentBehavior = .never
    }

    /// The page's own requests to Soma go through the app: a page from inside the app isn't on somastudy.app.
    private static let api = """
    (() => { const real = window.fetch.bind(window);
      window.fetch = async (input, init = {}) => {
        const at = String(input instanceof Request ? input.url : input), i = at.startsWith('/api/') ? 0 : at.startsWith(location.origin + '/api/') ? location.origin.length : -1;
        if (i < 0) return real(input, init);
        const a = await window.webkit.messageHandlers.somaApi.postMessage({ path: at.slice(i), method: init.method || 'GET', headers: Object.fromEntries(new Headers(init.headers || {})), body: typeof init.body === 'string' ? init.body : null });
        return new Response(a.status === 204 ? null : a.body, { status: a.status, headers: { 'Content-Type': 'application/json' } });
      }; })();
    """

    func start(_ first: String) async throws {
        let demo = account == nil
        if let account, let s = await account.session {
            let host = ["url": account.server.supabase.absoluteString, "key": account.server.key, "userId": s.userId, "email": s.email]
            let json = String(data: try JSONEncoder().encode(host), encoding: .utf8)!
            view.configuration.userContentController.addUserScript(WKUserScript(source: "window.__SOMA_HOST__ = \(json)", injectionTime: .atDocumentStart, forMainFrameOnly: true))
            view.configuration.userContentController.addUserScript(WKUserScript(source: Self.api, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        #if DEBUG
        view.isInspectable = true
        view.configuration.userContentController.addUserScript(WKUserScript(source: "const say = m => window.webkit.messageHandlers.somaNews.postMessage(JSON.stringify({ what: 'log', value: String(m) })); window.addEventListener('error', e => say(e.message + ' ' + (e.filename || e.target?.src || e.target?.href || '') + ':' + e.lineno), true); window.addEventListener('unhandledrejection', e => say(e.reason?.stack || e.reason)); const old = console.error; console.error = (...a) => { say(a.map(x => x?.stack || x).join(' ')); old(...a); };", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        #endif
        #if DEBUG
        // The simulator has no camera: `-camera <picture>` stands in for one.
        let args = ProcessInfo.processInfo.arguments
        if let i = args.firstIndex(of: "-camera"), let picture = try? Data(contentsOf: URL(fileURLWithPath: args[i + 1])) {
            view.configuration.userContentController.addUserScript(WKUserScript(source: "say(['secure', isSecureContext, 'camera', !!navigator.mediaDevices?.getUserMedia, 'calls', !!window.RTCPeerConnection].join(' ')); const shot = new Image(); shot.src = 'data:image/jpeg;base64,\(picture.base64EncodedString())'; MediaDevices.prototype.getUserMedia = async () => { const c = document.createElement('canvas'); c.width = 960; c.height = 720; const g = c.getContext('2d'); setInterval(() => { const k = Math.max(960 / shot.width, 720 / shot.height); g.drawImage(shot, 480 - shot.width * k / 2, 0, shot.width * k, shot.height * k); }, 40); return c.captureStream(25); };", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        #endif
        await withCheckedContinuation { c in loaded = c; view.load(URLRequest(url: URL(string: "\(Self.scheme)://room/\(demo ? "demo" : "")")!)) }
        // Its code is a module, which runs a moment after the page is there.
        for _ in 0..<100 { if (try? await view.evaluateJavaScript("!!window.soma")) as? Bool == true { break }; try await Task.sleep(for: .milliseconds(50)) }
        do { try await run("start", first) } catch { NSLog("room start: %@", String(describing: error)); throw error }
    }
    /// Throws the page's own words when it couldn't.
    func run(_ name: String, _ arguments: String = "") async throws {
        guard let answer = try await view.callAsyncJavaScript("return await window.soma.\(name)(\(arguments))", contentWorld: .page) as? String else { throw SomaError.failed("no answer") }
        struct Whatever: Decodable {}
        if answer == #"{"ok":null}"# { return }
        _ = try CoreAnswer.decode(Whatever.self, from: answer)
    }
    func close() {
        let c = view.configuration.userContentController; c.removeAllScriptMessageHandlers(); c.removeAllUserScripts()
        view.stopLoading(); view.loadHTMLString("", baseURL: nil); view.removeFromSuperview()
    }

    // MARK: What it asks for

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { loaded?.resume(); loaded = nil }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { loaded?.resume(); loaded = nil }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { loaded?.resume(); loaded = nil }
    /// iOS took the memory back: the seat is held for a few minutes, so the room can be opened again.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { onNews("died", Data()) }
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy { action.request.url?.scheme == Self.scheme || action.request.url?.absoluteString == "about:blank" ? .allow : .cancel }
    /// The iPhone has already asked for the camera or microphone; asking twice says nothing new.
    func webView(_ webView: WKWebView, decideMediaCapturePermissionsFor origin: WKSecurityOrigin, initiatedBy frame: WKFrameInfo, type: WKMediaCaptureType) async -> WKPermissionDecision { frame.isMainFrame && origin.protocol == Self.scheme ? .grant : .deny }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) async -> (Any?, String?) {
        guard message.frameInfo.isMainFrame else { return (nil, nil) }
        switch message.name {
        case "somaNews":
            struct News: Decodable { var what: String }
            if let text = message.body as? String, let n = try? JSONDecoder().decode(News.self, from: Data(text.utf8)) { 
                #if DEBUG
                if n.what == "log" { NSLog("room page: %@", text) }
                #endif
                onNews(n.what, Data(text.utf8))
            }
            return (nil, nil)
        case "somaApi":
            guard let account, let ask = message.body as? [String: Any], let path = ask["path"] as? String, path.hasPrefix("/api/"), let url = URL(string: path, relativeTo: account.server.site) else { return (nil, "not for Soma") }
            var request = URLRequest(url: url, timeoutInterval: 20); request.httpMethod = ask["method"] as? String
            for (k, v) in ask["headers"] as? [String: String] ?? [:] { request.setValue(v, forHTTPHeaderField: k) }
            request.httpBody = (ask["body"] as? String).map { Data($0.utf8) }
            guard let (data, response) = try? await URLSession.shared.data(for: request) else { return (nil, "offline") }
            return (["status": (response as? HTTPURLResponse)?.statusCode ?? 500, "body": String(data: data, encoding: .utf8) ?? ""], nil)
        default:
            guard let account else { return (nil, nil) }
            do { return (try await account.token(), nil) } catch SomaError.signedOut { return (nil, nil) } catch { return (nil, "offline") }
        }
    }
}

/// The page and everything it loads, out of the app.
@MainActor private final class RoomFiles: NSObject, WKURLSchemeHandler {
    private static let types = ["js": "text/javascript", "css": "text/css", "wasm": "application/wasm", "ttf": "font/ttf"]
    func webView(_ webView: WKWebView, start task: any WKURLSchemeTask) {
        let url = task.request.url!, name = url.lastPathComponent
        if name == "/" || name.isEmpty || name == "demo" {
            let which = name == "demo" ? "room-demo" : "room"
            let page = "<!doctype html><html lang=en><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover'><title>Study room</title><link rel=stylesheet href='/\(which).css'><body><div id=root></div><script type=module src='/\(which).js'></script>"
            return answer(task, url, Data(page.utf8), "text/html")
        }
        let file = name as NSString
        guard let at = Bundle.main.url(forResource: file.deletingPathExtension, withExtension: file.pathExtension), let data = try? Data(contentsOf: at, options: .mappedIfSafe) else { task.didFailWithError(URLError(.fileDoesNotExist)); return }
        answer(task, url, data, Self.types[file.pathExtension] ?? "application/octet-stream")
    }
    private func answer(_ task: any WKURLSchemeTask, _ url: URL, _ data: Data, _ type: String) {
        task.didReceive(HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": type, "Content-Length": "\(data.count)", "Cache-Control": "no-store"])!)
        task.didReceive(data); task.didFinish()
    }
    func webView(_ webView: WKWebView, stop task: any WKURLSchemeTask) {}
}
