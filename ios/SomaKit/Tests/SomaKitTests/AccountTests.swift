import Foundation
import Testing
@testable import SomaKit

private final class Vault: SessionVault, @unchecked Sendable {
    private let lock = NSLock(); private var held: Session?
    init(_ s: Session? = nil) { held = s }
    func read() -> Session? { lock.withLock { held } }
    func write(_ s: Session?) { lock.withLock { held = s } }
}
private final class Fake: Transport, @unchecked Sendable {
    private let lock = NSLock(); private var sent: [URLRequest] = []
    let answer: @Sendable (URLRequest) throws -> (Int, String)
    init(_ answer: @escaping @Sendable (URLRequest) throws -> (Int, String)) { self.answer = answer }
    var requests: [URLRequest] { lock.withLock { sent } }
    func send(_ r: URLRequest) async throws -> (Data, HTTPURLResponse) {
        lock.withLock { sent.append(r) }
        try await Task.sleep(for: .milliseconds(10))
        let (code, body) = try answer(r)
        return (Data(body.utf8), HTTPURLResponse(url: r.url!, statusCode: code, httpVersion: nil, headerFields: nil)!)
    }
}
private let server = Server(supabase: URL(string: "https://x.supabase.co")!, key: "public", site: URL(string: "https://somastudy.app")!)
private func session(expiresIn: Double) -> Session { Session(accessToken: "old", refreshToken: "r1", expiresAt: Date(timeIntervalSinceNow: expiresIn), userId: "u", email: "a@b.c") }
private let good = #"{"access_token":"new","refresh_token":"r2","expires_in":3600,"user":{"id":"u","email":"a@b.c"}}"#

struct AccountTests {
    @Test func signsInAndKeepsTheSession() async throws {
        let vault = Vault(), net = Fake { _ in (200, good) }, a = AccountClient(server: server, transport: net, vault: vault)
        _ = try await a.signIn(email: " a@b.c ", password: "pw")
        #expect(vault.read()?.accessToken == "new")
        #expect(net.requests[0].url?.absoluteString == "https://x.supabase.co/auth/v1/token?grant_type=password")
        #expect(String(data: net.requests[0].httpBody!, encoding: .utf8)!.contains(#""a@b.c""#))
    }

    @Test func saysWhatWentWrong() async {
        for (code, body, error) in [(400, #"{"error_code":"invalid_credentials"}"#, SignInError.wrong), (400, #"{"error_code":"email_not_confirmed"}"#, .unconfirmed), (429, "", .tooMany)] {
            let a = AccountClient(server: server, transport: Fake { _ in (code, body) }, vault: Vault())
            await #expect(throws: error) { try await a.signIn(email: "a", password: "b") }
        }
    }

    /// A refresh token works once. Two requests at the same moment must share one refresh.
    @Test func refreshesOnceForEveryoneAsking() async throws {
        let net = Fake { _ in (200, good) }, a = AccountClient(server: server, transport: net, vault: Vault(session(expiresIn: 5)))
        let tokens = try await withThrowingTaskGroup(of: String.self) { g in for _ in 0..<8 { g.addTask { try await a.token() } }; return try await g.reduce(into: []) { $0.append($1) } }
        #expect(tokens == Array(repeating: "new", count: 8) && net.requests.count == 1)
    }

    @Test func offlineKeepsTheSessionAndARefusalEndsIt() async {
        let vault = Vault(session(expiresIn: 5))
        let off = AccountClient(server: server, transport: Fake { _ in throw SomaError.offline }, vault: vault)
        await #expect(throws: SomaError.offline) { try await off.token() }
        let down = AccountClient(server: server, transport: Fake { _ in (503, "") }, vault: vault)
        await #expect(throws: SomaError.offline) { try await down.token() }
        #expect(vault.read() != nil)
        let refused = AccountClient(server: server, transport: Fake { _ in (400, #"{"error_code":"refresh_token_not_found"}"#) }, vault: vault)
        await #expect(throws: SomaError.signedOut) { try await refused.token() }
        #expect(vault.read() == nil)
    }

    @Test func googleComesBackWithACodeOnlyThisPhoneCanUse() async throws {
        let net = Fake { _ in (200, good) }, a = AccountClient(server: server, transport: net, vault: Vault())
        let web = a.googleSignIn(), url = web.url.absoluteString
        #expect(url.contains("provider=google") && url.contains("code_challenge_method=s256") && !url.contains(web.verifier))
        _ = try await a.finish(web, callback: URL(string: "somastudy://signed-in?code=abc")!)
        let sent = String(data: net.requests[0].httpBody!, encoding: .utf8)!
        #expect(sent.contains("abc") && sent.contains(web.verifier))
        await #expect(throws: (any Error).self) { try await a.finish(web, callback: URL(string: "other://signed-in?code=abc")!) }
    }

    /// The link in the email is no use on another phone, and it still works after the app was closed.
    @Test func theEmailedLinkNeedsThisPhonesSecret() async throws {
        let net = Fake { r in r.url!.path().hasSuffix("signup") ? (200, #"{"id":"u","identities":[{}]}"#) : (200, good) }, a = AccountClient(server: server, transport: net, vault: Vault())
        guard case .confirm(let p) = try await a.signUp(email: " a@b.c ", password: "123456") else { Issue.record("no confirmation asked"); return }
        let asked = String(data: net.requests[0].httpBody!, encoding: .utf8)!
        #expect(asked.contains("code_challenge") && !asked.contains(p.verifier) && net.requests[0].url!.absoluteString.contains("redirect_to=somastudy%3A%2F%2Fsigned%2Din"))
        let kept = try JSONDecoder().decode(AccountClient.Pending.self, from: JSONEncoder().encode(p))
        #expect(try await AccountClient(server: server, transport: net, vault: Vault()).finish(kept, link: URL(string: "somastudy://signed-in?code=abc")!).accessToken == "new")
        #expect(String(data: net.requests[1].httpBody!, encoding: .utf8)!.contains(p.verifier))
        await #expect(throws: SignInError.oldLink) { try await a.finish(p, link: URL(string: "somastudy://signed-in?error=access_denied")!) }
    }
    @Test func anAddressWithAnAccount() async {
        for body in [#"{"id":"u","identities":[]}"#, #"{"user":{"identities":[]}}"#] {
            await #expect(throws: SignInError.taken) { try await AccountClient(server: server, transport: Fake { _ in (200, body) }, vault: Vault()).signUp(email: "a@b.c", password: "123456") }
        }
    }

    @Test func theTimerWritesTheWebsitesRows() async throws {
        let net = Fake { _ in (200, "[]") }, a = AccountClient(server: server, transport: net, vault: Vault(session(expiresIn: 900))), store = AccountTimerStore(account: a)
        let s = FocusSession(course: Course(id: "c", name: "CS 61B", color: "#42a5f5"), task: "Project 2", at: Moment.parse("2027-02-05T18:00:00Z")!)
        #expect(try await store.active() == nil)
        try await store.save(active: s.row(userId: "u", now: s.startedAt)); try await store.save(session: s.finished(userId: "u", at: s.startedAt + 60)); try await store.clearActive()
        #expect(net.requests.map { "\($0.httpMethod!) \($0.url!.path())?\($0.url!.query() ?? "")" } == [
            "GET /rest/v1/active_timer?user_id=eq.u&limit=1", "POST /rest/v1/active_timer?", "POST /rest/v1/timer_sessions?", "DELETE /rest/v1/active_timer?user_id=eq.u"])
        #expect(net.requests.allSatisfy { $0.value(forHTTPHeaderField: "Authorization") == "Bearer old" })
    }

    @Test func signingOutForgetsEvenOffline() async {
        let vault = Vault(session(expiresIn: 900)), a = AccountClient(server: server, transport: Fake { _ in throw SomaError.offline }, vault: vault)
        await a.signOut()
        #expect(vault.read() == nil)
        await #expect(throws: SomaError.signedOut) { try await a.token() }
    }
}
