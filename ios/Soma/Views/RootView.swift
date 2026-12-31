import SomaKit
import SwiftUI

struct RootView: View {
    @Environment(AppModel.self) private var model
    @Environment(FocusTimer.self) private var timer
    @Environment(\.scenePhase) private var scene

    /// The phone's own setting, which `colorScheme` no longer tells once the status bar below is asked to change.
    @State private var phoneIsDark = UIScreen.main.traitCollection.userInterfaceStyle == .dark

    private var look: ColorScheme { model.appearance.scheme ?? (phoneIsDark ? .dark : .light) }
    private var palette: Palette { Palette(school: model.phase == .ready ? model.school : nil, dark: look == .dark) }
    /// Behind the clock and battery: light marks on a school's color or the running timer.
    private var barIsDark: Bool {
        if model.launching { return phoneIsDark }
        // The bookshelf behind the characters runs under the clock.
        if model.phase == .signedOut { return true }
        guard model.phase == .ready, model.settings.setupDone, model.locked == nil, model.inner == 0 || model.showYou || model.tab == .focus else { return look == .dark }
        return palette.headerIsDark || model.tab == .focus && timer.showing != nil
    }

    /// How tall what sits over the bottom of every page is: the tab bar, and the running timer above it.
    @State private var bottom: CGFloat = 0
    /// Whether the phone has a home indicator to stay clear of, or a button below the screen.
    @State private var indicator = true

    private func page(_ view: some View, _ tab: AppModel.Tab) -> some View {
        view.background(BottomRoom(height: bottom)).environment(\.colorScheme, look).toolbar(.hidden, for: .tabBar).tag(tab)
    }

    var body: some View {
        @Bindable var model = model
        Group {
            if model.launching, !model.unfolding { Color.clear } else if model.phase == .signedOut { StartView().environment(\.colorScheme, look) } else if let why = model.locked { Locked(why: why) } else if !model.settings.setupDone { SetupView() } else {
                ZStack {
                    TabView(selection: $model.tab) {
                        page(TodayView(), .today)
                        page(WorkView(), .work)
                        page(InsightsView(), .insights)
                        page(TogetherView(), .together)
                        page(FocusView(), .focus)
                    }
                    .tint(Color(palette.accent))
                    VStack(spacing: 0) {
                        Spacer(minLength: 0)
                        VStack(spacing: 0) { RunningBars(on: model.tab != .focus); SomaTabBar().padding(.top, SomaTabBar.above).padding(.bottom, indicator ? -8 : 10) }
                            .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { bottom = $0 }
                    }
                    .onGeometryChange(for: Bool.self) { $0.safeAreaInsets.bottom > 0 } action: { indicator = $0 }
                    .environment(\.colorScheme, look).ignoresSafeArea(.keyboard)
                }
            }
        }
        .overlay { if model.launching { LaunchView(ready: model.started, dark: phoneIsDark, opening: { model.unfolding = true }) { withAnimation(.easeOut(duration: 0.3)) { model.launching = false } }.transition(.opacity) } }
        .overlay { EdgeGlow(on: model.talking, level: model.voice.level, pale: model.tab == .focus && timer.showing != nil && model.school != .stanford).environment(\.colorScheme, look) }
        .sheet(isPresented: $model.showYou) { YouView().environment(\.colorScheme, look).preferredColorScheme(look) }
        .fullScreenCover(isPresented: Binding(get: { model.room.showing }, set: { if !$0 { model.room.showing = false } })) { RoomScreen().environment(\.colorScheme, look).preferredColorScheme(palette.headerIsDark ? .dark : look) }
        .fullScreenCover(isPresented: Binding(get: { model.showSoma && model.phase == .ready && model.locked == nil }, set: { if !$0 { model.showSoma = false } }), onDismiss: { let next = model.afterSoma; model.afterSoma = nil; next?() }) {
            SomaView().environment(\.colorScheme, look).preferredColorScheme(palette.headerIsDark ? .dark : look)
        }
        .sheet(isPresented: $model.newPassword) { NewPasswordSheet().preferredColorScheme(look) }
        .onOpenURL { url in Task { await model.opened(url) } }
        .sheet(isPresented: Binding(get: { model.showCanvas && !model.showSoma }, set: { if !$0 { model.showCanvas = false } })) { CanvasLinkSheet().preferredColorScheme(look) }
        .environment(\.palette, palette)
        .foregroundStyle(Color(palette.text))
        .preferredColorScheme(barIsDark ? .dark : .light)
        .task(id: scene) {
            guard scene == .active else { return }
            phoneIsDark = UIScreen.main.traitCollection.userInterfaceStyle == .dark
            Studio.shared.park(in: UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first)
            await model.open()
            // The website's rhythm: look at the shared timer every few seconds while on screen.
            while !Task.isCancelled { try? await Task.sleep(for: .seconds(5)); if !Task.isCancelled { await model.tick() } }
        }
        .task(id: scene) {
            // Messages and friends, for the number on the tab. The open page looks more often by itself.
            while scene == .active, !Task.isCancelled { try? await Task.sleep(for: .seconds(45)); if !Task.isCancelled, model.phase == .ready, model.locked == nil { await model.together.load() } }
        }
    }
}

/// The website's paywall in words only: Apple doesn't allow an app to point at paying somewhere else.
private struct Locked: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    let why: String
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(why == "payment" ? "Your payment didn’t go through." : "Your subscription has ended.").font(.dm(28, .semibold, relativeTo: .title)).tracking(-0.5)
            Text("Your plan and your study time are safe in your account, and will be here when it’s active again.").font(.dm(17)).foregroundStyle(Color(palette.secondary))
            Button("Check again") { Task { await model.checkAgain() } }.buttonStyle(FillButton()).padding(.top, 12)
            Button { Task { await model.signOut() } } label: { Text("Log out").font(.dm(16, .medium)).foregroundStyle(Color(palette.accent)).frame(minWidth: 88, minHeight: 44, alignment: .leading).contentShape(.rect) }
        }
        .padding(24).frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading).background(Color(palette.background).ignoresSafeArea())
    }
}

/// Room at the bottom of every page behind the tabs, the way iOS makes it for its own tab bar: a page that's opened from another gets it too.
private struct BottomRoom: UIViewControllerRepresentable {
    let height: CGFloat
    func makeUIViewController(context: Context) -> Finder { Finder() }
    func updateUIViewController(_ c: Finder, context: Context) { c.height = height; c.make() }
    final class Finder: UIViewController {
        var height: CGFloat = 0
        override func loadView() { view = UIView(); view.isUserInteractionEnabled = false }
        override func viewWillAppear(_ animated: Bool) { super.viewWillAppear(animated); make() }
        func make() { if let tabs = tabBarController, tabs.additionalSafeAreaInsets.bottom != height { tabs.additionalSafeAreaInsets.bottom = height } }
    }
}

/// The running timer stays in sight on the other tabs, just above the tab bar. What just happened shows there on every one.
struct RunningBars: View {
    @Environment(AppModel.self) private var model
    @Environment(FocusTimer.self) private var timer
    @Environment(\.palette) private var palette
    var on = true

    var body: some View {
            VStack(spacing: 0) {
            if let toast = model.toast { ToastView(toast: toast) { withAnimation(.easeOut(duration: 0.2)) { model.toast = nil } }.transition(.move(edge: .bottom).combined(with: .opacity)) }
            if on, model.room.here, !model.room.showing {
                Button { model.leaveSoma { model.room.back() } } label: {
                    HStack(spacing: 10) {
                        Image(systemName: "person.2.fill").font(.system(size: 14, weight: .semibold)).foregroundStyle(Color(palette.accent))
                        VStack(alignment: .leading, spacing: 0) { Text(model.room.name).font(.dm(15, .semibold)).lineLimit(1); Text("\((model.room.now?.people.count ?? 0) + 1) here, mic and camera off").font(.dm(12)).monospacedDigit().foregroundStyle(Color(palette.secondary)) }
                        Spacer(minLength: 8)
                        if model.room.unread > 0 { Badge(count: model.room.unread) }
                        Text("Back").font(.dm(15, .semibold)).foregroundStyle(Color(palette.accent))
                    }
                    .padding(.horizontal, 16).frame(minHeight: 50).background(Color(palette.card), in: .rect(cornerRadius: 14)).overlay(RoundedRectangle(cornerRadius: 14).stroke(Color(palette.border))).contentShape(.rect)
                }
                .buttonStyle(.plain).padding(.horizontal, 12).padding(.bottom, 8).accessibilityLabel("Back to \(model.room.name)")
            }
            if on, let s = timer.session {
                HStack(spacing: 12) {
                    Button { model.openTimer(); model.showSoma = false } label: {
                        HStack(spacing: 10) {
                            Circle().fill(Color(hex: s.course.color)).frame(width: 9, height: 9).overlay(Circle().stroke(Color(palette.onFill).opacity(0.5), lineWidth: 1))
                            Text(s.task.isEmpty ? s.course.name : s.task).font(.dm(15, .medium)).lineLimit(1)
                            Spacer(minLength: 8)
                            Clock(session: s).font(.dm(17, .semibold))
                        }
                        .frame(minHeight: 48).contentShape(.rect)
                    }
                    .accessibilityIdentifier("Open the timer").accessibilityHint("Opens the timer")
                    Button { Task { await timer.toggle() } } label: { Image(systemName: s.isPaused ? "play.fill" : "pause.fill").font(.system(size: 17, weight: .semibold)).frame(width: 44, height: 44) }
                        .accessibilityLabel(s.isPaused ? "Resume" : "Pause")
                }
                .buttonStyle(.plain)
                .padding(.leading, 16).padding(.trailing, 6)
                .foregroundStyle(Color(palette.onFill))
                .background(Color(palette.focus), in: .rect(cornerRadius: 14))
                .padding(.horizontal, 12).padding(.bottom, 8)
                .transition(.move(edge: .bottom).combined(with: .opacity))
            }
            }
            .animation(.snappy(duration: 0.25), value: model.toast)
    }
}

/// The running time, counted from when it began rather than tick by tick.
struct Clock: View {
    let session: FocusSession
    var body: some View {
        TimelineView(.periodic(from: session.clockStart, by: 1)) { context in
            let seconds = session.elapsed(at: context.date)
            Text(Length.clock(seconds)).monospacedDigit().contentTransition(.identity)
                .accessibilityLabel("\(Length.spoken(minutes: seconds / 60))\(session.isPaused ? ", paused" : "")")
        }
    }
}

/// One line when something went wrong, with a way to close it.
struct Problem: View {
    @Environment(\.palette) private var palette
    let words: String
    var action: (name: String, run: () -> Void)?
    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 10) {
            Image(systemName: "exclamationmark.circle").foregroundStyle(Color(palette.danger)).accessibilityHidden(true)
            Text(words).font(.dm(14)).frame(maxWidth: .infinity, alignment: .leading)
            if let action { Button(action: action.run) { Text(action.name).font(.dm(14, .semibold)).foregroundStyle(Color(palette.accent)).frame(minHeight: 44).contentShape(.rect) } }
        }
        .padding(.horizontal, 14).padding(.vertical, action == nil ? 12 : 2)
        .background(Color(palette.card), in: .rect(cornerRadius: 12))
        .overlay(RoundedRectangle(cornerRadius: 12).stroke(Color(palette.border)))
    }
}

struct FillButton: ButtonStyle {
    @Environment(\.palette) private var palette
    @Environment(\.isEnabled) private var enabled
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.font(.dm(16, .semibold)).foregroundStyle(Color(palette.onFill)).frame(maxWidth: .infinity, minHeight: 50)
            .background(Color(palette.fill).opacity(enabled ? 1 : 0.5), in: .rect(cornerRadius: 12)).opacity(configuration.isPressed ? 0.85 : 1)
    }
}
