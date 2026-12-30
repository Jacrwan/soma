import SomaKit
import SwiftUI

/// The four tabs with Soma between them. The Soma button opens Ask Soma and listens while it's held;
/// without Premium it adds a task, and holding it says what Premium would do.
struct SomaTabBar: View {
    /// The bar, the button in it, and how much of the button stands above the bar: a third.
    static let height: CGFloat = 52, button: CGFloat = 54, rise: CGFloat = 18
    /// What a page keeps free at the bottom, so its last row can always come out from under the button.
    static let room = height + rise + 4

    @Environment(AppModel.self) private var model
    @Environment(FocusTimer.self) private var timer
    @Environment(\.palette) private var palette
    @Environment(\.scenePhase) private var scene
    @State private var state = Listening.off
    @State private var starting: Task<Void, Never>?
    @State private var pressed = false
    @State private var pokes = 0
    @State private var adding = false
    @State private var offering = false

    private var voice: Dictation { model.voice }
    private enum Listening { case off, on, sending }

    /// The running timer takes the whole screen in the school's color, and the bar with it.
    private var onTimer: Bool { model.tab == .focus && timer.session != nil }

    var body: some View {
        HStack(spacing: 0) {
            tab(.today, "Today", "checklist")
            tab(.work, "Work", "tray.full")
            Spacer(minLength: 0).frame(maxWidth: .infinity)
            tab(.focus, "Focus", "timer")
            tab(.together, "Together", "person.2", count: model.together.news)
        }
        .frame(height: Self.height).padding(.horizontal, 4)
        .background { Color(onTimer ? palette.focus : palette.card).ignoresSafeArea(edges: .bottom) }
        .overlay(alignment: .top) {
            Color(onTimer ? palette.onFill : palette.border).opacity(onTimer ? 0.16 : 1).frame(height: 1)
        }
        .overlay(alignment: .top) { soma.offset(y: -Self.rise) }
        // Apart from the drawing: the character moves, the place to press doesn't.
        .overlay(alignment: .top) { press.frame(width: Self.button, height: Self.button).offset(y: -Self.rise) }
        .overlay(alignment: .top) { if state != .off { hearing.frame(height: 0, alignment: .bottom).offset(y: -Self.rise - 24).transition(.opacity) } }
        .accessibilityElement(children: .contain).accessibilityIdentifier("tabs")
        .animation(.easeOut(duration: 0.18), value: state)
        .sheet(isPresented: $adding) { TaskSheet(task: nil, quick: true) }
        .sheet(isPresented: $offering) { VoiceOffer() }
        .onChange(of: state) { model.talking = state != .off }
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
        .accessibilitySortPriority(tab == .today ? 5 : tab == .work ? 4 : tab == .focus ? 2 : 1)
    }

    // MARK: Soma

    private var soma: some View {
        SomaCharacter(size: Self.button, mood: state == .on ? .listening : state == .sending ? .thinking : .resting, level: voice.level, pressed: pressed,
                      awake: scene == .active && !model.showSoma, bright: onTimer && model.school != .stanford,
                      pokes: pokes, cheers: model.cheers, toward: [.today: -1, .work: -0.7, .focus: 0.7, .together: 1][model.tab] ?? 0)
            .shadow(color: .black.opacity(0.22), radius: 6, y: 3)
    }

    private var press: some View {
        let premium = model.talk.premium, live = state == .on
        return HoldPad(pressed: $pressed, tap: tap, hold: hold, release: release, cancel: cancel)
            .accessibilityElement(children: .ignore).accessibilityAddTraits(.isButton)
            .accessibilityLabel(live ? "Send to Soma" : premium ? "Ask Soma" : "Add a task")
            .accessibilityHint(live ? "" : premium ? "Hold to talk" : "")
            .accessibilityAction { live ? release() : tap() }
            .accessibilityAction(named: "Talk to Soma") { hold() }
            .accessibilitySortPriority(3)
    }

    private func tap() {
        guard state == .off else { return }
        Tap.light(); pokes += 1
        if model.talk.premium { model.showSoma = true } else { adding = true }
    }

    private func hold() {
        guard state == .off else { return }
        Tap.done()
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
        .foregroundStyle(Color(palette.text)).padding(.horizontal, 20).padding(.vertical, 14).frame(minWidth: 180, maxWidth: onTimer ? .infinity : 320)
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
                SomaCharacter(size: 56).padding(.leading, 2)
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

/// A finger on the button: a tap, or a hold until it's let go. SwiftUI's own long press doesn't say when it ends.
private struct HoldPad: UIViewRepresentable {
    @Binding var pressed: Bool
    let tap: () -> Void, hold: () -> Void, release: () -> Void, cancel: () -> Void

    func makeUIView(context: Context) -> Pad { let v = Pad(); v.isExclusiveTouch = true; return v }
    func updateUIView(_ v: Pad, context: Context) { v.on = self }

    final class Pad: UIView {
        var on: HoldPad?
        private var wait: Task<Void, Never>?
        private var held = false

        override func point(inside p: CGPoint, with event: UIEvent?) -> Bool { bounds.insetBy(dx: -6, dy: -4).contains(p) }
        override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent?) {
            held = false; on?.pressed = true
            wait = Task { [weak self] in try? await Task.sleep(for: .milliseconds(400)); guard !Task.isCancelled, let self else { return }; self.held = true; self.on?.hold() }
        }
        override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent?) {
            wait?.cancel(); on?.pressed = false
            if held { on?.release() } else if let t = touches.first, point(inside: t.location(in: self), with: event) { on?.tap() }
        }
        override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent?) { wait?.cancel(); on?.pressed = false; if held { on?.cancel() } }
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
