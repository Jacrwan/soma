import AuthenticationServices
import SomaKit
import SwiftUI

/// Before there's an account: who Soma is, and the ways in. Signing up, confirming and a forgotten password all happen here.
struct StartView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    @Environment(\.colorScheme) private var scheme
    @Environment(\.webAuthenticationSession) private var browser
    @State private var page: Page?
    @State private var busy = false
    @State private var problem: String?
    enum Page: String, Identifiable { case signUp, logIn; var id: String { rawValue } }
    private static let friends = ["bunny.cream.brown.none.glasses.knit.violet.library", "frog.green.brown.headphones.none.hoodie.team.library", "cat.gray.green.beanie.none.puffer.coral.library"]

    var body: some View {
        GeometryReader { box in
            VStack(spacing: 0) {
                Portrait(looks: Self.friends, top: "oklch(46% .19 266)", scene: "library")
                    .frame(height: max(220, box.size.height * 0.5) + box.safeAreaInsets.top)
                    .scaleEffect(1.28, anchor: .bottom).clipped()
                    .overlay(alignment: .bottom) { UnevenRoundedRectangle(topLeadingRadius: 28, topTrailingRadius: 28).fill(Color(palette.background)).frame(height: 28) }
                    .padding(.top, -box.safeAreaInsets.top)
                VStack(alignment: .leading, spacing: 10) {
                    Text("soma").font(.dm(48, .semibold, relativeTo: .largeTitle)).tracking(-2.4)
                        // Which server this is, for the tests: they never type a thing unless it's theirs.
                        .accessibilityIdentifier(model.account?.server.site.host() ?? "demo")
                    Text("Your classes, planned. Your friends, right there with you.").font(.dm(19)).foregroundStyle(Color(palette.secondary)).fixedSize(horizontal: false, vertical: true)
                }
                .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 24).padding(.top, 4)
                Spacer(minLength: 12)
                if let words = problem ?? model.problem { Problem(words: words).padding(.horizontal, 24).padding(.bottom, 12) }
                VStack(spacing: 10) {
                    Button(action: google) { Doing(busy: busy, words: "Continue with Google") }.buttonStyle(FillButton()).disabled(busy)
                    Button("Sign up with email") { page = .signUp }.buttonStyle(SoftButton(wide: true)).disabled(busy)
                    Button { page = .logIn } label: { Text("I have an account").frame(maxWidth: .infinity) }.buttonStyle(TextButton()).disabled(busy)
                }
                .padding(.horizontal, 24)
                HStack(spacing: 4) { Text("By going on you agree to the"); Button { law = model.legal("terms") } label: { Text("Terms").frame(minHeight: 44).contentShape(.rect) }; Text("and"); Button { law = model.legal("privacy") } label: { Text("Privacy").frame(minHeight: 44).contentShape(.rect) } }
                    .font(.dm(12)).foregroundStyle(Color(palette.muted)).tint(Color(palette.secondary)).lineLimit(1).minimumScaleFactor(0.6).padding(.horizontal, 24)
            }
        }
        .dynamicTypeSize(...DynamicTypeSize.accessibility1)
        .background(Color(palette.background).ignoresSafeArea())
        .sheet(item: $page, onDismiss: { resumed = false }) { p in EmailSheet(page: p, waiting: resumed).preferredColorScheme(scheme) }
        .sheet(isPresented: Binding(get: { law != nil }, set: { if !$0 { law = nil } })) { if let law { SafariPage(url: law).ignoresSafeArea() } }
        // A link from an email they asked for earlier: back to where they were waiting for it.
        .onAppear { if let p = model.pending { resumed = true; page = p.kind == .signUp ? .signUp : .logIn } }
        #if DEBUG
        .onAppear { if let p = model.place2.flatMap(Page.init) { model.place2 = nil; page = p } }
        #endif
    }
    @State private var resumed = false
    @State private var law: URL?

    private func google() {
        guard let account = model.account, !busy else { return }
        busy = true; problem = nil; model.dismissProblem()
        Task {
            defer { busy = false }
            do {
                let web = account.googleSignIn()
                // A private sheet would ask for their Google password every time; this one shares Safari's sign-in.
                let back = try await browser.authenticate(using: web.url, callback: .customScheme(AccountClient.callbackScheme), additionalHeaderFields: [:])
                await model.signedIn(try await account.finish(web, callback: back))
            } catch is CancellationError {} catch let e as ASWebAuthenticationSessionError where e.code == .canceledLogin {} catch { problem = AppModel.words(error) }
        }
    }
}

/// Email and password: a new account, logging in, or a new password. One sheet, so a mistake is one tap away from right.
private struct EmailSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    @Environment(\.scenePhase) private var scene
    @State var page: StartView.Page
    /// The page that waits for the link. Closing the sheet leaves it, and the link still works.
    @State var waiting = false
    private var pending: AccountClient.Pending? { waiting ? model.pending : nil }
    @State private var forgot = false
    @State private var email = ""
    @State private var password = ""
    @State private var shown = false
    @State private var busy = false
    @State private var problem: String?
    @State private var wrong = 0
    @State private var note: String?
    @FocusState private var field: Field?
    private enum Field { case email, password }

    var body: some View {
        SheetFrame(title: pending != nil ? "Check your email" : forgot ? "New password" : page == .signUp ? "Create your account" : "Log in") {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    if let words = problem ?? model.problem { Problem(words: words) }
                    if let p = pending { wait(p) } else { form }
                }
                .padding(20)
            }
            .scrollDismissesKeyboard(.interactively)
        }
        .interactiveDismissDisabled(busy)
        .onAppear { if pending == nil { field = .email } }
        // Back from their mail: if the address is confirmed by now, their password works.
        .onChange(of: scene) { if scene == .active, let p = pending, p.kind == .signUp, !password.isEmpty { Task { await tryAgain(quiet: true) } } }
        .onDisappear { model.dismissProblem() }
    }

    @ViewBuilder private var form: some View {
        if forgot { Text("We’ll send a link that lets you pick a new one. It works for accounts made with Google too.").font(.dm(15)).foregroundStyle(Color(palette.secondary)).fixedSize(horizontal: false, vertical: true) }
        VStack(spacing: 12) {
            TextField("Email", text: $email).textContentType(.username).keyboardType(.emailAddress).textInputAutocapitalization(.never).autocorrectionDisabled()
                .focused($field, equals: .email).submitLabel(forgot ? .go : .next).onSubmit { if forgot { go() } else { field = .password } }.modifier(InputBox(on: field == .email))
            if !forgot {
                HStack(spacing: 0) {
                    Group { if shown { TextField("Password", text: $password).textInputAutocapitalization(.never).autocorrectionDisabled() } else { SecureField("Password", text: $password) } }
                        .textContentType(page == .signUp ? .newPassword : .password).focused($field, equals: .password).submitLabel(.go).onSubmit(go)
                    Button { shown.toggle() } label: { Image(systemName: shown ? "eye.slash" : "eye").foregroundStyle(Color(palette.muted)).frame(width: 44, height: 24).contentShape(.rect) }.buttonStyle(.plain).accessibilityLabel(shown ? "Hide password" : "Show password")
                }
                .modifier(InputBox(on: field == .password))
                if page == .signUp { Text("At least 6 characters.").font(.dm(13)).foregroundStyle(Color(palette.muted)).frame(maxWidth: .infinity, alignment: .leading) }
            }
        }
        .modifier(Shake(times: wrong))
        Button(action: go) { Doing(busy: busy, words: forgot ? "Send the link" : page == .signUp ? "Create account" : "Log in") }.buttonStyle(FillButton()).disabled(busy || !ready)
        HStack {
            if forgot { Button("Back to logging in") { forgot = false; problem = nil }.buttonStyle(TextButton()) }
            else if page == .logIn { Button("Forgot your password?") { forgot = true; problem = nil }.buttonStyle(TextButton()); Spacer(); Button("Sign up") { page = .signUp; problem = nil }.buttonStyle(TextButton()) }
            else { Button("I have an account already") { page = .logIn; problem = nil }.buttonStyle(TextButton()) }
        }
    }
    private var ready: Bool { email.contains("@") && email.contains(".") && (forgot || (page == .signUp ? password.count >= 6 : !password.isEmpty)) }

    private func wait(_ p: AccountClient.Pending) -> some View {
        VStack(alignment: .leading, spacing: 18) {
            Image(systemName: "envelope.badge").font(.system(size: 40, weight: .medium)).foregroundStyle(Color(palette.accent)).accessibilityHidden(true)
            Text("We sent a link to \(p.email)").font(.dm(24, .semibold, relativeTo: .title2)).tracking(-0.4).fixedSize(horizontal: false, vertical: true)
            Text(p.kind == .signUp ? "Open it on this iPhone and you’re in. It can take a minute, and it may be in spam." : "Open it on this iPhone to pick a new password. It can take a minute, and it may be in spam.").font(.dm(16)).foregroundStyle(Color(palette.secondary)).fixedSize(horizontal: false, vertical: true)
            if let note { Label(note, systemImage: "checkmark.circle.fill").font(.dm(14, .medium)).foregroundStyle(Color(palette.success)) }
            if let mail = URL(string: "message://"), UIApplication.shared.canOpenURL(mail) { Button("Open Mail") { UIApplication.shared.open(mail) }.buttonStyle(FillButton()) }
            if p.kind == .signUp, !password.isEmpty { Button { Task { await tryAgain(quiet: false) } } label: { Doing(busy: busy, words: "I opened it", filled: false) }.buttonStyle(SoftButton(wide: true)).disabled(busy) }
            HStack {
                Button("Send it again") { run { a in if p.kind == .signUp { try await a.resend(p) } else { model.pending = try await a.forgot(p.email) }; note = "Sent again" } }.buttonStyle(TextButton()).disabled(busy)
                Spacer()
                Button("Use another email") { model.pending = nil; waiting = false; note = nil; problem = nil; field = .email }.buttonStyle(TextButton())
            }
        }
    }

    private func go() {
        guard ready else { return }
        field = nil
        run { account in
            if forgot { model.pending = try await account.forgot(email); waiting = true }
            else if page == .logIn { let s = try await account.signIn(email: email, password: password); password = ""; await model.signedIn(s) }
            else { switch try await account.signUp(email: email, password: password) { case .now(let s): password = ""; await model.signedIn(s); case .confirm(let p): model.pending = p; waiting = true } }
        }
    }
    private func tryAgain(quiet: Bool) async {
        guard let account = model.account, let p = pending, !busy else { return }
        busy = true; defer { busy = false }
        do { let s = try await account.signIn(email: p.email, password: password); password = ""; await model.signedIn(s) }
        catch { if !quiet { problem = AppModel.words(error) } }
    }
    private func run(_ work: @escaping (AccountClient) async throws -> Void) {
        guard let account = model.account, !busy else { return }
        busy = true; problem = nil; model.dismissProblem()
        Task { do { try await work(account) } catch is CancellationError {} catch { problem = AppModel.words(error); if Shake.fits(error) { wrong += 1 } }; busy = false }
    }
}

/// The link from "forgot your password" opened: they're in, and pick the new one now.
struct NewPasswordSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    @Environment(\.dismiss) private var dismiss
    @State private var password = ""
    @State private var busy = false
    @State private var problem: String?
    var body: some View {
        SheetFrame(title: "New password", leave: "Not now", act: ("Save", password.count >= 6, busy, save)) {
            VStack(alignment: .leading, spacing: 16) {
                if let problem { Problem(words: problem) }
                Text("You’re logged in. Pick the password you’ll use from now on.").font(.dm(16)).foregroundStyle(Color(palette.secondary))
                PasswordFields(password: $password, go: save)
                Text("At least 6 characters.").font(.dm(13)).foregroundStyle(Color(palette.muted))
                Spacer()
            }
            .padding(20)
        }
        .presentationDetents([.medium])
    }
    private func save() { guard password.count >= 6, !busy else { return }; busy = true; Task { do { try await model.core.tell("savePassword", password); model.toast = Toast(words: "Password saved"); dismiss() } catch { problem = DayModel.words(error) }; busy = false } }
}
