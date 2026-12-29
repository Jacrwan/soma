import AuthenticationServices
import SomaKit
import SwiftUI

struct SignInView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    @Environment(\.webAuthenticationSession) private var browser
    @State private var email = ""
    @State private var password = ""
    @State private var busy = false
    @State private var problem: String?
    @FocusState private var field: Field?
    private enum Field { case email, password }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                VStack(alignment: .leading, spacing: 10) {
                    Text("soma").font(.dm(44, .semibold, relativeTo: .largeTitle)).tracking(-2.2)
                        // Which server this is, for the tests: they never type a thing unless it's theirs.
                        .accessibilityIdentifier(model.account?.server.site.host() ?? "demo")
                    Text("Your plan and your focus timer, the same as on somastudy.app.").font(.dm(17)).foregroundStyle(Color(palette.secondary))
                }
                .padding(.top, 72)
                if let words = problem ?? model.problem { Problem(words: words) }
                VStack(spacing: 12) {
                    TextField("Email", text: $email).textContentType(.username).keyboardType(.emailAddress).textInputAutocapitalization(.never).autocorrectionDisabled()
                        .focused($field, equals: .email).submitLabel(.next).onSubmit { field = .password }.modifier(Box(on: field == .email))
                    SecureField("Password", text: $password).textContentType(.password).focused($field, equals: .password).submitLabel(.go).onSubmit(signIn).modifier(Box(on: field == .password))
                    Button(action: signIn) { if busy { ProgressView().tint(Color(palette.onFill)) } else { Text("Log in") } }.buttonStyle(FillButton()).disabled(busy || email.isEmpty || password.isEmpty)
                    Button(action: google) { Text("Continue with Google").font(.dm(16, .semibold)).frame(maxWidth: .infinity, minHeight: 50).contentShape(.rect) }
                        .buttonStyle(.plain).background(Color(palette.card), in: .rect(cornerRadius: 12)).overlay(RoundedRectangle(cornerRadius: 12).stroke(Color(palette.border))).disabled(busy)
                }
                VStack(alignment: .leading, spacing: 4) {
                    link("Forgot your password?", "https://somastudy.app/login")
                    link("New here? Sign up on somastudy.app", "https://somastudy.app/signup")
                }
                .font(.dm(15, .medium)).foregroundStyle(Color(palette.accent))
            }
            .padding(.horizontal, 24).frame(maxWidth: 480).frame(maxWidth: .infinity)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(Color(palette.background).ignoresSafeArea())
    }

    private func link(_ words: String, _ to: String) -> some View {
        Link(destination: URL(string: to)!) { Text(words).multilineTextAlignment(.leading).frame(minHeight: 44).contentShape(.rect) }
    }

    private func signIn() { run { try await $0.signIn(email: email, password: password) } }

    private func google() {
        run { account in
            let web = account.googleSignIn()
            // A private sheet would ask for their Google password every time; this one shares Safari's sign-in.
            let back = try await browser.authenticate(using: web.url, callback: .customScheme(AccountClient.callbackScheme), additionalHeaderFields: [:])
            return try await account.finish(web, callback: back)
        }
    }

    private func run(_ work: @escaping (AccountClient) async throws -> Session) {
        guard let account = model.account, !busy else { return }
        busy = true; problem = nil; model.dismissProblem(); field = nil
        Task {
            defer { busy = false }
            do { let s = try await work(account); password = ""; await model.signedIn(s) }
            catch is CancellationError {} catch let e as ASWebAuthenticationSessionError where e.code == .canceledLogin {}
            catch { problem = (error as? SignInError)?.errorDescription ?? (error as? SomaError)?.errorDescription ?? "That didn’t work. Please try again." }
        }
    }

    private struct Box: ViewModifier {
        @Environment(\.palette) private var palette
        let on: Bool
        func body(content: Content) -> some View {
            content.font(.dm(16)).padding(.horizontal, 14).frame(minHeight: 50).background(Color(palette.card), in: .rect(cornerRadius: 12))
                .overlay(RoundedRectangle(cornerRadius: 12).stroke(Color(on ? palette.accent : palette.border), lineWidth: on ? 2 : 1))
        }
    }
}
