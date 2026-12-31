import SomaKit
import SwiftUI

/// The four tabs in a pill of glass over the page, and Buddy beside it. He opens Ask Soma and listens while he's held;
/// without Premium he adds a task, and holding him says what Premium would do.
struct SomaTabBar: View {
    /// The pill, Buddy, the space on each side of him, and what's kept free above them so a page's last row never touches either.
    static let height: CGFloat = 58, buddy: CGFloat = 30, beside: CGFloat = 13, above: CGFloat = 10

    @Environment(AppModel.self) private var model
    @Environment(FocusTimer.self) private var timer
    @Environment(\.palette) private var palette
    @Environment(\.scenePhase) private var scene
    @Environment(\.colorScheme) private var scheme
    @State private var state = Listening.off
    @State private var starting: Task<Void, Never>?
    @State private var happy = false
    @State private var smiling: Task<Void, Never>?
    @State private var adding = false
    @State private var offering = false

    private var voice: Dictation { model.voice }
    private enum Listening { case off, on, sending }

    /// The running timer takes the whole screen in the school's color, and the bar with it.
    private var onTimer: Bool { model.tab == .focus && timer.showing != nil }

    var body: some View {
        HStack(spacing: 0) {
            HStack(spacing: 0) {
                tab(.today, "Today", "checklist")
                tab(.work, "Work", "tray.full")
                tab(.insights, "Insights", "chart.bar")
                tab(.together, "Together", "person.2", count: model.together.news)
            }
            .padding(.horizontal, 6).frame(height: Self.height).modifier(Glass(color: Color(onTimer ? palette.focus : scheme == .dark ? palette.raised : palette.card), line: Color(onTimer ? palette.onFill : palette.border).opacity(onTimer ? 0.2 : 1)))
            // The place to press is larger than he is, and stays put while he moves.
            Buddy(size: Self.buddy, open: state == .on, happy: happy, awake: scene == .active && !model.showSoma, bright: onTimer && model.school != .stanford)
                .frame(width: Self.buddy + Self.beside * 2, height: Self.height).overlay { press }
        }
        .padding(.leading, 16).padding(.trailing, 16 - Self.beside + 2)
        .overlay(alignment: .top) { if state != .off { hearing.frame(height: 0, alignment: .bottom).offset(y: -14).transition(.opacity) } }
        .accessibilityElement(children: .contain).accessibilityIdentifier("tabs")
        .animation(.easeOut(duration: 0.18), value: state)
        .sheet(isPresented: $adding) { TaskSheet(task: nil, quick: true) }
        .sheet(isPresented: $offering) { VoiceOffer() }
        .onChange(of: state) { model.talking = state != .off }
        .onChange(of: model.cheers) { smile(for: 1.2) }
        .onDisappear { voice.stop(); state = .off; model.talking = false }
    }

    // MARK: Tabs

    private func tab(_ tab: AppModel.Tab, _ name: String, _ icon: String, count: Int = 0) -> some View {
        let on = model.tab == tab
        return Button { if on { BackToTop.go() } else { model.tab = tab } } label: {
            VStack(spacing: 3) {
                Image(systemName: icon).symbolVariant(on ? .fill : .none).font(.system(size: 20, weight: .medium)).frame(height: 24)
                    .overlay(alignment: .topTrailing) { if count > 0 { Badge(count: count).fixedSize().offset(x: 11, y: -5) } }
                Text(name).font(.dm(11, on ? .semibold : .medium)).lineLimit(1)
            }
            .dynamicTypeSize(...DynamicTypeSize.large)
            .foregroundStyle(Color(onTimer ? (on ? palette.onFill : palette.focusSecondary) : on ? palette.accent : palette.secondary))
            .frame(maxWidth: .infinity, maxHeight: .infinity).contentShape(.rect)
        }
        .buttonStyle(.plain).accessibilityShowsLargeContentViewer { Label(name, systemImage: icon) }
        .accessibilityLabel(name).accessibilityValue(count > 0 ? "\(count) new" : "").accessibilityAddTraits(on ? [.isSelected] : [])
        .accessibilitySortPriority(tab == .today ? 5 : tab == .work ? 4 : tab == .insights ? 3 : 2)
    }

    // MARK: Soma

    private var press: some View {
        let premium = model.talk.premium, live = state == .on
        return HoldPad(tap: tap, hold: hold, release: release, cancel: cancel)
            .accessibilityElement(children: .ignore).accessibilityAddTraits(.isButton)
            .accessibilityLabel(live ? "Send to Soma" : premium ? "Ask Soma" : "Add a task")
            .accessibilityHint(live ? "" : premium ? "Hold to talk" : "")
            .accessibilityAction { live ? release() : tap() }
            .accessibilityAction(named: "Talk to Soma") { hold() }
            .accessibilitySortPriority(1)
    }

    private func tap() {
        guard state == .off else { return }
        Tap.light(); smile(for: 0.45)
        Task {
            // Long enough to see him smile.
            try? await Task.sleep(for: .milliseconds(250))
            if model.talk.premium { model.showSoma = true } else { adding = true }
        }
    }
    private func smile(for time: Double) {
        happy = true; smiling?.cancel()
        smiling = Task { try? await Task.sleep(for: .seconds(time)); if !Task.isCancelled { happy = false } }
    }

    private func hold() {
        guard state == .off else { return }
        Tap.light()
        guard model.talk.premium else { offering = true; return }
        // Used up for the month: Ask Soma says so, and until when.
        if model.talk.ready?.budget?.out == true { model.showSoma = true; return }
        switch Dictation.allowed {
        case .no: model.toast = Toast(words: Dictation.refused, undo: ("Settings", { if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) } }))
        // The phone's own question takes the finger off the button, so this hold only answers it.
        case .notAsked: Task { model.toast = Toast(words: await Dictation.ask() ? "Ready. Hold Soma, talk, then let go." : Dictation.refused) }
        case .yes:
            state = .on
            UIAccessibility.post(notification: .announcement, argument: "Listening")
            starting = Task { await voice.start(); if voice.problem != nil { say(nil) } }
        }
    }
    private func release() {
        guard state == .on else { return }
        Tap.light(); state = .sending
        Task { await starting?.value; if state == .sending { say(await voice.finish()) } }
    }
    /// A call came in, or the phone was locked: nothing is sent.
    private func cancel() {
        guard state == .on else { return }
        state = .off
        Task { await starting?.value; voice.stop() }
    }
    private func say(_ words: String?) {
        state = .off
        if let problem = voice.problem { model.toast = Toast(words: problem) }
        else if let words, !words.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { model.ask(words) }
        else { model.toast = Toast(words: "Soma didn’t hear anything. Hold the button while you talk.") }
    }

    /// What it hears, as it hears it.
    private var hearing: some View {
        VStack(spacing: 4) {
            Text(voice.words.isEmpty ? "Listening" : voice.words).font(.dm(17, .medium)).multilineTextAlignment(.center).lineLimit(5).truncationMode(.head)
            Text(state == .sending ? "Sending" : "Let go to send").font(.dm(13)).foregroundStyle(Color(palette.secondary))
        }
        .foregroundStyle(Color(palette.text)).padding(.horizontal, 20).padding(.vertical, 14).frame(minWidth: 180, maxWidth: onTimer ? .infinity : 320, minHeight: onTimer ? 88 : nil)
        .background(Color(palette.card), in: .rect(cornerRadius: 18)).overlay(RoundedRectangle(cornerRadius: 18).stroke(Color(palette.border)))
        .shadow(color: .black.opacity(0.14), radius: 14, y: 4)
        // On the timer it covers Pause and Finish whole, instead of leaving their edges out.
        .padding(.horizontal, onTimer ? 14 : 24)
        .dynamicTypeSize(...DynamicTypeSize.accessibility2).fixedSize(horizontal: false, vertical: true).allowsHitTesting(false).accessibilityElement(children: .combine)
    }
}

/// Holding Soma without Premium. In words only: Apple doesn't allow an app to point at paying somewhere else.
private struct VoiceOffer: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    @Environment(\.dismiss) private var dismiss
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                Buddy(size: 52).padding(.leading, 2)
                Text("Talk to Soma with Premium").font(.dm(26, .semibold, relativeTo: .title)).tracking(-0.5).padding(.top, 4).accessibilityAddTraits(.isHeader)
                Text("Hold the button and say what’s going on, like “move my reading to Friday.” Soma works out the change, and you accept it.").font(.dm(16)).foregroundStyle(Color(palette.secondary))
                Button("See your plan") { dismiss(); model.youPage = .plan; Task { try? await Task.sleep(for: .milliseconds(450)); model.showYou = true } }.buttonStyle(FillButton()).padding(.top, 12)
                Button { dismiss() } label: { Text("Not now").font(.dm(16, .medium)).foregroundStyle(Color(palette.accent)).frame(maxWidth: .infinity, minHeight: 44).contentShape(.rect) }.buttonStyle(.plain)
            }
            .fixedSize(horizontal: false, vertical: true).padding(24).padding(.top, 8)
        }
        .scrollBounceBehavior(.basedOnSize)
        .foregroundStyle(Color(palette.text)).presentationBackground(Color(palette.background)).presentationDragIndicator(.visible).presentationDetents([.height(396), .large])
    }
}

/// Glass, as the phone draws it from iOS 26 on; before that, its frosted material.
private struct Glass: ViewModifier {
    let color: Color, line: Color
    func body(content: Content) -> some View {
        if #available(iOS 26, *) { content.glassEffect(.regular.tint(color.opacity(0.75)), in: .capsule) }
        else { content.background(color.opacity(0.75), in: .capsule).background(.regularMaterial, in: .capsule).overlay(Capsule().stroke(line, lineWidth: 0.5)).shadow(color: .black.opacity(0.12), radius: 16, y: 5) }
    }
}

/// A finger on the button: a tap, or a hold until it's let go. SwiftUI's own long press doesn't say when it ends.
private struct HoldPad: UIViewRepresentable {
    let tap: () -> Void, hold: () -> Void, release: () -> Void, cancel: () -> Void

    func makeUIView(context: Context) -> Pad { let v = Pad(); v.isExclusiveTouch = true; return v }
    func updateUIView(_ v: Pad, context: Context) { v.on = self }

    final class Pad: UIView {
        var on: HoldPad?
        private var wait: Task<Void, Never>?
        private var held = false

        override func point(inside p: CGPoint, with event: UIEvent?) -> Bool { bounds.contains(p) }
        override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent?) {
            held = false
            wait = Task { [weak self] in try? await Task.sleep(for: .milliseconds(400)); guard !Task.isCancelled, let self else { return }; self.held = true; self.on?.hold() }
        }
        override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent?) {
            wait?.cancel()
            if held { on?.release() } else if let t = touches.first, point(inside: t.location(in: self), with: event) { on?.tap() }
        }
        override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent?) { wait?.cancel(); if held { on?.cancel() } }
    }
}

/// Pressing the tab that's already open goes back to its first page, or up to the top, as phones do.
@MainActor enum BackToTop {
    static func go() {
        guard let root = UIApplication.shared.connectedScenes.compactMap({ ($0 as? UIWindowScene)?.keyWindow }).first?.rootViewController else { return }
        func shown(_ c: UIViewController) -> [UIViewController] { [c] + ((c as? UITabBarController).map { [$0.selectedViewController].compactMap { $0 } } ?? c.children).flatMap(shown) }
        let pages = shown(root)
        if let nav = pages.compactMap({ $0 as? UINavigationController }).first(where: { $0.viewControllers.count > 1 }) { nav.popToRootViewController(animated: true); return }
        func lists(_ v: UIView) -> [UIScrollView] { ((v as? UIScrollView).map { [$0] } ?? []) + v.subviews.flatMap(lists) }
        let page = pages.compactMap { $0 as? UITabBarController }.first?.selectedViewController ?? root
        if let list = lists(page.view).first(where: { $0.window != nil && $0.bounds.height > 300 }) { list.setContentOffset(CGPoint(x: 0, y: -list.adjustedContentInset.top), animated: true) }
    }
}
