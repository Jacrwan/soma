import CryptoKit
import Foundation

public struct Session: Codable, Equatable, Sendable {
    public var accessToken: String, refreshToken: String, expiresAt: Date, userId: String, email: String
}

public struct Server: Sendable {
    public var supabase: URL, key: String, site: URL
    public init(supabase: URL, key: String, site: URL) { self.supabase = supabase; self.key = key; self.site = site }
}

/// The one thing the network code needs, so tests can answer instead.
public protocol Transport: Sendable { func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) }
public struct Network: Transport {
    private let session: URLSession
    public init() {
        // Nothing about an account is left on disk by the network layer.
        let c = URLSessionConfiguration.ephemeral; c.timeoutIntervalForRequest = 15; c.waitsForConnectivity = false
        session = URLSession(configuration: c)
    }
    public func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
        do {
            let (data, response) = try await session.data(for: request)
            guard let http = response as? HTTPURLResponse else { throw SomaError.offline }
            return (data, http)
        } catch let e as SomaError { throw e } catch is CancellationError { throw CancellationError() } catch { throw SomaError.offline }
    }
}

/// Where the session is kept between launches. The app uses the Keychain.
public protocol SessionVault: Sendable { func read() -> Session?; func write(_ session: Session?) }

public enum SignInError: Error, Equatable, LocalizedError {
    case wrong, unconfirmed, tooMany, taken, weak, badEmail, tooManyEmails, oldLink
    public var errorDescription: String? {
        switch self {
        case .wrong: "That email and password don’t match. Try again, or reset your password."
        case .unconfirmed: "Confirm your email first: open the link we sent you."
        case .tooMany: "Too many tries. Wait a minute, then try again."
        case .taken: "That email already has an account. Log in instead, with Google if that’s how you made it, or reset your password."
        case .weak: "Please choose a stronger password (at least 6 characters)."
        case .badEmail: "That email address can’t receive mail. Please check it."
        case .tooManyEmails: "Too many emails were sent just now. Wait a few minutes and try again, or continue with Google."
        case .oldLink: "That link has expired or was used already. Ask for a new one."
        }
    }
}

/// Signing in, and a fresh token whenever one is needed.
public actor AccountClient {
    public nonisolated let server: Server
    private let transport: Transport, vault: SessionVault
    private var current: Session?
    private var refreshing: Task<Session, Error>?

    public init(server: Server, transport: Transport, vault: SessionVault) {
        self.server = server; self.transport = transport; self.vault = vault; current = vault.read()
    }

    public var session: Session? { current }

    public func signIn(email: String, password: String) async throws -> Session {
        try await keep(auth("token?grant_type=password", ["email": email.trimmingCharacters(in: .whitespacesAndNewlines), "password": password]))
    }

    // MARK: Google, through the browser sheet (PKCE: the code is no use without the verifier, which never leaves the phone)

    public struct WebSignIn: Sendable { public let url: URL; let verifier: String }
    public static let callbackScheme = "somastudy"
    public nonisolated func googleSignIn() -> WebSignIn {
        let verifier = Self.random(), challenge = Self.challenge(verifier)
        var c = URLComponents(url: server.supabase.appending(path: "auth/v1/authorize"), resolvingAgainstBaseURL: false)!
        c.queryItems = [.init(name: "provider", value: "google"), .init(name: "redirect_to", value: "\(Self.callbackScheme)://signed-in"),
                        .init(name: "code_challenge", value: challenge), .init(name: "code_challenge_method", value: "s256")]
        return WebSignIn(url: c.url!, verifier: verifier)
    }
    public func finish(_ web: WebSignIn, callback: URL) async throws -> Session {
        guard callback.scheme == Self.callbackScheme, let code = URLComponents(url: callback, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "code" })?.value
        else { throw SomaError.failed("no code") }
        return try await keep(auth("token?grant_type=pkce", ["auth_code": code, "code_verifier": web.verifier]))
    }

    // MARK: By email. The link in it opens the app with a code, and only this phone holds what makes the code work.

    /// Kept until the link comes back, which can be much later and after the app was closed.
    public struct Pending: Codable, Equatable, Sendable { public enum Kind: String, Codable, Sendable { case signUp, password }; public var kind: Kind, email: String, verifier: String }
    public enum SignedUp: Sendable { case now(Session), confirm(Pending) }

    public func signUp(email: String, password: String) async throws -> SignedUp {
        let p = pending(.signUp, email)
        let data = try await mail("signup", p, ["email": p.email, "password": password])
        if let s = try? session(from: data) { return .now(keep(s)) }
        // An address that has an account already comes back as someone with no identities, and no email is sent.
        struct Answer: Decodable { struct User: Decodable { var identities: [Identity]? }; struct Identity: Decodable {}; var identities: [Identity]?; var user: User? }
        let a = try? JSONDecoder().decode(Answer.self, from: data)
        if (a?.identities ?? a?.user?.identities)?.isEmpty == true { throw SignInError.taken }
        return .confirm(p)
    }
    /// Another copy of the confirmation. It keeps the first one's secret.
    public func resend(_ p: Pending) async throws { _ = try await mail("resend", p, ["email": p.email, "type": "signup"]) }
    public func forgot(_ email: String) async throws -> Pending { let p = pending(.password, email); _ = try await mail("recover", p, ["email": p.email]); return p }
    public func finish(_ p: Pending, link: URL) async throws -> Session {
        do { return try await finish(WebSignIn(url: link, verifier: p.verifier), callback: link) } catch SomaError.offline { throw SomaError.offline } catch { throw SignInError.oldLink }
    }
    private func pending(_ kind: Pending.Kind, _ email: String) -> Pending { Pending(kind: kind, email: email.trimmingCharacters(in: .whitespacesAndNewlines), verifier: Self.random()) }
    private func mail(_ path: String, _ p: Pending, _ body: [String: String]) async throws -> Data {
        let back = "\(Self.callbackScheme)://signed-in".addingPercentEncoding(withAllowedCharacters: .alphanumerics)!
        return try await post("\(path)?redirect_to=\(back)", body.merging(["code_challenge": Self.challenge(p.verifier), "code_challenge_method": "s256"]) { $1 })
    }

    /// The token to send. Refreshed a minute early, once however many ask at the same time:
    /// a refresh token works a single time, and using it twice signs the student out.
    public func token() async throws -> String {
        guard let s = current else { throw SomaError.signedOut }
        if s.expiresAt.timeIntervalSinceNow > 60 { return s.accessToken }
        if let refreshing { return try await refreshing.value.accessToken }
        let task = Task { try await auth("token?grant_type=refresh_token", ["refresh_token": s.refreshToken]) }
        refreshing = task
        defer { refreshing = nil }
        do { return try keep(await task.value).accessToken }
        // Only a clear no signs them out. Offline keeps the session for later.
        catch let e where e is SignInError || e as? SomaError == .signedOut { forget(); throw SomaError.signedOut }
    }

    public func signOut() async {
        let token = current?.accessToken
        forget()
        guard let token else { return }
        // This phone only: the website stays signed in.
        var r = request("auth/v1/logout?scope=local"); r.httpMethod = "POST"; r.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        // Not waited for: with no connection it would hold up signing out, or a new sign-in.
        let transport = transport
        Task { _ = try? await transport.send(r) }
    }

    // MARK: Database

    /// A request to the database as this student. Its rules (row level security) decide what they may touch.
    public func rest(_ method: String, _ path: String, body: Data? = nil, prefer: String? = nil) async throws -> Data {
        var r = request("rest/v1/\(path)")
        r.httpMethod = method; r.httpBody = body
        r.setValue("Bearer \(try await token())", forHTTPHeaderField: "Authorization")
        if let prefer { r.setValue(prefer, forHTTPHeaderField: "Prefer") }
        let (data, http) = try await transport.send(r)
        guard (200..<300).contains(http.statusCode) else { throw http.statusCode == 401 ? SomaError.signedOut : SomaError.failed("database \(http.statusCode)") }
        return data
    }

    // MARK: -

    private func forget() { current = nil; vault.write(nil) }
    private func keep(_ s: Session) -> Session { current = s; vault.write(s); return s }

    private func request(_ path: String) -> URLRequest {
        var r = URLRequest(url: URL(string: path, relativeTo: server.supabase.appending(path: "/"))!)
        r.setValue(server.key, forHTTPHeaderField: "apikey"); r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        return r
    }

    private func auth(_ path: String, _ body: [String: String]) async throws -> Session { try session(from: await post(path, body)) }

    private func post(_ path: String, _ body: [String: String]) async throws -> Data {
        struct Problem: Decodable { var error_code: String?; var code: String? }
        var r = request("auth/v1/\(path)"); r.httpMethod = "POST"; r.httpBody = try JSONEncoder().encode(body)
        let (data, http) = try await transport.send(r)
        guard (200..<300).contains(http.statusCode) else {
            let code = (try? JSONDecoder().decode(Problem.self, from: data))?.error_code
            if code == "over_email_send_rate_limit" { throw SignInError.tooManyEmails }
            if http.statusCode == 429 { throw SignInError.tooMany }
            guard (400..<500).contains(http.statusCode) else { throw SomaError.offline }
            switch code {
            case "email_not_confirmed": throw SignInError.unconfirmed
            case "user_already_exists", "email_exists": throw SignInError.taken
            case "weak_password": throw SignInError.weak
            case "email_address_invalid", "validation_failed": throw SignInError.badEmail
            default: throw SignInError.wrong
            }
        }
        return data
    }
    private func session(from data: Data) throws -> Session {
        struct Answer: Decodable { struct User: Decodable { var id: String; var email: String? }; var access_token: String; var refresh_token: String; var expires_in: Double; var user: User }
        guard let a = try? JSONDecoder().decode(Answer.self, from: data) else { throw SomaError.failed("sign-in answer") }
        return Session(accessToken: a.access_token, refreshToken: a.refresh_token, expiresAt: Date(timeIntervalSinceNow: a.expires_in), userId: a.user.id, email: a.user.email ?? "")
    }

    private static func challenge(_ verifier: String) -> String { urlSafe(Data(SHA256.hash(data: Data(verifier.utf8)))) }
    private static func random() -> String { urlSafe(Data((0..<48).map { _ in UInt8.random(in: .min ... .max) })) }
    private static func urlSafe(_ d: Data) -> String { d.base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "") }
}

/// The timer's rows: the running one every device shares, and the finished ones.
public protocol TimerStore: Sendable {
    func active() async throws -> ActiveTimerRow?
    func save(active row: ActiveTimerRow) async throws
    func clearActive() async throws
    func save(session row: TimerSessionRow) async throws
}

public struct AccountTimerStore: TimerStore {
    let account: AccountClient
    public init(account: AccountClient) { self.account = account }

    public func active() async throws -> ActiveTimerRow? {
        guard let id = await account.session?.userId else { throw SomaError.signedOut }
        let data = try await account.rest("GET", "active_timer?user_id=eq.\(id)&limit=1")
        guard let rows = try? JSONDecoder().decode([ActiveTimerRow].self, from: data) else { throw SomaError.failed("timer row") }
        return rows.first
    }
    public func save(active row: ActiveTimerRow) async throws {
        _ = try await account.rest("POST", "active_timer", body: JSONEncoder().encode(row), prefer: "resolution=merge-duplicates,return=minimal")
    }
    public func clearActive() async throws {
        guard let id = await account.session?.userId else { throw SomaError.signedOut }
        _ = try await account.rest("DELETE", "active_timer?user_id=eq.\(id)", prefer: "return=minimal")
    }
    public func save(session row: TimerSessionRow) async throws {
        _ = try await account.rest("POST", "timer_sessions", body: JSONEncoder().encode(row), prefer: "resolution=merge-duplicates,return=minimal")
    }
}
