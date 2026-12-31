import SomaKit
import SwiftUI

// What every screen is built from: the colored top, groups of rows, fields, buttons.

/// The top of a tab, in the school's color, pinned while the page scrolls under it.
struct TabTop<Actions: View, Under: View>: View {
    @Environment(\.palette) private var palette
    let title: String
    /// A screen over the tabs: a way out where You would be.
    var over = false
    @Environment(AppModel.self) private var model
    @ViewBuilder var actions: Actions
    @ViewBuilder var under: Under
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 2) {
                Text(title).font(.dm(28, .semibold, relativeTo: .largeTitle)).tracking(-0.5).lineLimit(1).minimumScaleFactor(0.7).accessibilityAddTraits(.isHeader)
                Spacer(minLength: 8)
                actions
                if over { TopButton(name: "Close", icon: "xmark") { model.showSoma = false } } else { YouButton() }
            }
            .frame(minHeight: 44)
            under
        }
        .dynamicTypeSize(...DynamicTypeSize.accessibility1)
        .foregroundStyle(Color(palette.headerText))
        .padding(.leading, 20).padding(.trailing, 12).padding(.top, 2).padding(.bottom, 10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color(palette.header), ignoresSafeAreaEdges: .top)
        .overlay(alignment: .bottom) { if palette.header == palette.background { Color(palette.border).frame(height: 1) } }
    }
}
extension View {
    func tabTop(_ title: String, over: Bool = false, @ViewBuilder actions: () -> some View = { EmptyView() }, @ViewBuilder under: () -> some View = { EmptyView() }) -> some View {
        let top = TabTop(title: title, over: over, actions: actions, under: under)
        return safeAreaInset(edge: .top, spacing: 0) { top }.toolbar(.hidden, for: .navigationBar)
    }
}

/// A page behind a tab has the system's own bar, so the clock above it needs the page's colors rather than the tab's.
private struct InnerBar: ViewModifier {
    @Environment(AppModel.self) private var model
    func body(content: Content) -> some View {
        content.navigationBarTitleDisplayMode(.inline).toolbar(.visible, for: .navigationBar).onAppear { model.inner += 1 }.onDisappear { model.inner -= 1 }
    }
}
extension View { func innerBar(_ title: String) -> some View { navigationTitle(title).modifier(InnerBar()) } }

/// A round button on the colored top.
struct TopButton: View {
    let name: String, icon: String
    var count = 0
    let action: () -> Void
    var body: some View {
        Button(action: action) {
            Image(systemName: icon).font(.system(size: 19, weight: .semibold)).frame(width: 44, height: 44).contentShape(.rect)
                .overlay(alignment: .topTrailing) { if count > 0 { Badge(count: count).offset(x: 0, y: 4) } }
        }
        .buttonStyle(.plain).accessibilityLabel(count > 0 ? "\(name), \(count) new" : name)
    }
}

struct Badge: View {
    @Environment(\.palette) private var palette
    let count: Int
    var body: some View {
        Text(count > 99 ? "99+" : "\(count)").font(.dm(11, .semibold)).monospacedDigit().foregroundStyle(.white).padding(.horizontal, 5).frame(minWidth: 18, minHeight: 18)
            .background(Color(palette.danger), in: .capsule).dynamicTypeSize(...DynamicTypeSize.large).accessibilityHidden(true)
    }
}

/// Your own picture, top right on every tab. It opens You.
struct YouButton: View {
    @Environment(AppModel.self) private var model
    var body: some View {
        Button { model.showYou = true } label: { Face(name: model.name, look: model.look, size: 32).frame(width: 44, height: 44).contentShape(.rect) }
            .buttonStyle(.plain).accessibilityLabel("You").accessibilityHint("Your character and settings")
    }
}

/// Two to four pages behind one tab.
struct Segments<Value: Hashable>: View {
    @Environment(\.palette) private var palette
    @Namespace private var space
    let pages: [(value: Value, name: String, count: Int)]
    @Binding var pick: Value
    var body: some View {
        HStack(spacing: 4) {
            ForEach(pages, id: \.value) { p in
                let on = p.value == pick
                Button { withAnimation(.snappy(duration: 0.22)) { pick = p.value } } label: {
                    HStack(spacing: 6) {
                        Text(p.name).font(.dm(15, on ? .semibold : .medium)).lineLimit(1).minimumScaleFactor(0.75)
                        if p.count > 0 { Badge(count: p.count) }
                    }
                    .foregroundStyle(Color(on ? palette.headerText : palette.headerSecondary))
                    .frame(maxWidth: .infinity, minHeight: 38)
                    .background { if on { RoundedRectangle(cornerRadius: 10).fill(Color(palette.headerPick)).matchedGeometryEffect(id: "pick", in: space) } }
                    .padding(.vertical, 3).contentShape(.rect)
                }
                .buttonStyle(.plain).accessibilityLabel(p.count > 0 ? "\(p.name), \(p.count) new" : p.name).accessibilityAddTraits(on ? [.isSelected] : [])
            }
        }
        .padding(.leading, -6).padding(.trailing, 2)
    }
}

/// Rows that belong together, on one surface, with their name above and a line of help below when it's needed.
struct Group2<Rows: View, Side: View>: View {
    @Environment(\.palette) private var palette
    var title: String?
    var note: String?
    @ViewBuilder var side: Side
    @ViewBuilder var rows: Rows
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if let title { HStack(alignment: .firstTextBaseline) { Text(title).font(.dm(16, .semibold)).accessibilityAddTraits(.isHeader); Spacer(minLength: 8); side }.padding(.horizontal, 4) }
            VStack(spacing: 0) { rows }.modifier(Surface())
            if let note { Text(note).font(.dm(13)).foregroundStyle(Color(palette.muted)).fixedSize(horizontal: false, vertical: true).padding(.horizontal, 4) }
        }
    }
}
extension Group2 where Side == EmptyView {
    init(_ title: String? = nil, note: String? = nil, @ViewBuilder rows: () -> Rows) { self.init(title: title, note: note, side: { EmptyView() }, rows: rows) }
}
struct Surface: ViewModifier {
    @Environment(\.palette) private var palette
    var radius: CGFloat = 16
    func body(content: Content) -> some View {
        content.background(Color(palette.card)).clipShape(.rect(cornerRadius: radius)).overlay(RoundedRectangle(cornerRadius: radius).stroke(Color(palette.border)))
    }
}
/// Between rows, starting where the words do.
struct Line: View {
    @Environment(\.palette) private var palette
    var inset: CGFloat = 16
    var body: some View { Color(palette.border).frame(height: 1).padding(.leading, inset).accessibilityHidden(true) }
}
struct Dot: View {
    let color: String?
    var size: CGFloat = 10
    var body: some View { Circle().fill(Color(hex: color)).frame(width: size, height: size).accessibilityHidden(true) }
}

/// A line in a group that opens something or says something.
struct Row<Lead: View, Tail: View>: View {
    @Environment(\.palette) private var palette
    let title: String
    var detail: String?
    var tint: OKLCH?
    @ViewBuilder var lead: Lead
    @ViewBuilder var tail: Tail
    var body: some View {
        HStack(spacing: 12) {
            lead
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.dm(16)).foregroundStyle(Color(tint ?? palette.text)).multilineTextAlignment(.leading)
                if let detail, !detail.isEmpty { Text(detail).font(.dm(13)).foregroundStyle(Color(palette.secondary)).multilineTextAlignment(.leading) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            tail
        }
        .padding(.horizontal, 16).padding(.vertical, 10).frame(minHeight: 52).contentShape(.rect)
    }
}
struct Chevron: View {
    @Environment(\.palette) private var palette
    var body: some View { Image(systemName: "chevron.right").font(.system(size: 13, weight: .semibold)).foregroundStyle(Color(palette.muted)).accessibilityHidden(true) }
}
struct Tick: View {
    @Environment(\.palette) private var palette
    let on: Bool
    var body: some View { Image(systemName: "checkmark").font(.system(size: 14, weight: .semibold)).foregroundStyle(Color(palette.accent)).opacity(on ? 1 : 0).accessibilityHidden(true) }
}

/// The circle that checks work off, in its course's color.
struct CheckMark: View {
    let done: Bool, color: String?, name: String
    let action: () -> Void
    var body: some View {
        Button(action: action) {
            ZStack {
                Circle().strokeBorder(Color(hex: color), lineWidth: 2)
                Circle().fill(Color(hex: color)).opacity(done ? 1 : 0).animation(.easeOut(duration: 0.12), value: done)
                DrawnCheck(on: done, size: 11).foregroundStyle(.white)
            }
            .frame(width: 22, height: 22).frame(width: 44, height: 44).contentShape(.rect)
        }
        .buttonStyle(.plain).accessibilityLabel(done ? "Done: \(name)" : "Mark \(name) done").accessibilityAddTraits(done ? [.isSelected] : [])
    }
}

struct SoftButton: ButtonStyle {
    @Environment(\.palette) private var palette
    @Environment(\.isEnabled) private var enabled
    var wide = false, danger = false, small = false
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.font(.dm(small ? 14 : 15, .semibold)).lineLimit(small ? 1 : nil).minimumScaleFactor(small ? 0.7 : 1).foregroundStyle(Color(danger ? palette.danger : palette.text))
            .padding(.horizontal, small ? 14 : 16).frame(maxWidth: wide ? .infinity : nil, minHeight: small ? 36 : 46)
            .background(Color(palette.text).opacity(0.08), in: .rect(cornerRadius: 12)).padding(.vertical, small ? 4 : 0).contentShape(.rect).opacity(!enabled ? 0.5 : configuration.isPressed ? 0.7 : 1)
    }
}
struct SolidButton: ButtonStyle {
    @Environment(\.palette) private var palette
    @Environment(\.isEnabled) private var enabled
    var small = false
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.font(.dm(small ? 14 : 15, .semibold)).lineLimit(small ? 1 : nil).minimumScaleFactor(small ? 0.7 : 1).foregroundStyle(Color(palette.onFill))
            .padding(.horizontal, small ? 14 : 18).frame(minHeight: small ? 36 : 46)
            .background(Color(palette.fill), in: .rect(cornerRadius: 12)).padding(.vertical, small ? 4 : 0).contentShape(.rect).opacity(!enabled ? 0.5 : configuration.isPressed ? 0.8 : 1)
    }
}
struct TextButton: ButtonStyle {
    @Environment(\.palette) private var palette
    @Environment(\.isEnabled) private var enabled
    var danger = false
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.font(.dm(15, .semibold)).foregroundStyle(Color(danger ? palette.danger : palette.accent)).frame(minHeight: 44).contentShape(.rect).opacity(!enabled ? 0.5 : configuration.isPressed ? 0.6 : 1)
    }
}
/// A whole row that can be pressed.
struct RowPress: ButtonStyle {
    @Environment(\.palette) private var palette
    func makeBody(configuration: Configuration) -> some View { configuration.label.background(Color(palette.raised).opacity(configuration.isPressed ? 0.7 : 0)) }
}

/// Something to pick, on or off.
struct Chip: View {
    @Environment(\.palette) private var palette
    let name: String
    var color: String?
    var on: Bool
    let action: () -> Void
    var body: some View {
        Button(action: action) {
            HStack(spacing: 7) {
                if let color { Dot(color: color, size: 9) }
                Text(name).font(.dm(14, on ? .semibold : .medium)).lineLimit(1)
            }
            .foregroundStyle(Color(on ? palette.onFill : palette.text))
            .padding(.horizontal, 14).frame(minHeight: 36).background(Color(on ? palette.fill : palette.raised), in: .capsule).padding(.vertical, 4).contentShape(.rect)
        }
        .buttonStyle(.plain).accessibilityAddTraits(on ? [.isSelected] : [])
    }
}

struct InputBox: ViewModifier {
    @Environment(\.palette) private var palette
    var on = false
    func body(content: Content) -> some View {
        content.font(.dm(16)).padding(.horizontal, 14).padding(.vertical, 13).frame(minHeight: 50).background(Color(palette.card), in: .rect(cornerRadius: 12))
            .overlay(RoundedRectangle(cornerRadius: 12).stroke(Color(on ? palette.accent : palette.border), lineWidth: on ? 2 : 1))
    }
}
/// A name above whatever sets it.
struct Labeled<Content: View>: View {
    @Environment(\.palette) private var palette
    let title: String
    var note: String?
    @ViewBuilder var content: Content
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title).font(.dm(14, .semibold)).foregroundStyle(Color(palette.secondary)).accessibilityAddTraits(.isHeader)
            content
            if let note, !note.isEmpty { Text(note).font(.dm(13)).foregroundStyle(Color(palette.muted)).fixedSize(horizontal: false, vertical: true) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// How long: five minutes or a quarter hour at a time, or one tap for the usual lengths.
struct LengthPick: View {
    @Environment(\.palette) private var palette
    @Binding var minutes: Int
    var usual = [30, 45, 60, 90, 120, 180]
    private var step: Int { minutes < 30 ? 5 : 15 }
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 0) {
                button("minus", "Shorter", minutes - (minutes <= 30 ? 5 : 15))
                Text(Length.short(minutes: minutes)).font(.dm(18, .semibold)).monospacedDigit().frame(maxWidth: .infinity).contentTransition(.numericText()).accessibilityLabel(Length.spoken(minutes: minutes))
                button("plus", "Longer", minutes + step)
            }
            .frame(minHeight: 50).background(Color(palette.card), in: .rect(cornerRadius: 12)).overlay(RoundedRectangle(cornerRadius: 12).stroke(Color(palette.border)))
            ScrollView(.horizontal) { HStack(spacing: 8) { ForEach(usual, id: \.self) { m in Chip(name: Length.short(minutes: m), on: m == minutes) { withAnimation(.snappy(duration: 0.2)) { minutes = m } } } } }.scrollIndicators(.hidden).scrollClipDisabled()
        }
    }
    private func button(_ icon: String, _ name: String, _ to: Int) -> some View {
        Button { withAnimation(.snappy(duration: 0.15)) { minutes = max(5, min(1200, to)) }; UISelectionFeedbackGenerator().selectionChanged() } label: { Image(systemName: icon).font(.system(size: 16, weight: .semibold)).frame(width: 60, height: 50).contentShape(.rect) }
            .buttonStyle(.plain).buttonRepeatBehavior(.enabled).accessibilityLabel(name)
    }
}

/// How full something is.
struct Meter: View {
    @Environment(\.palette) private var palette
    let share: Double
    var color: Color?
    var height: CGFloat = 6
    var body: some View {
        GeometryReader { box in
            Capsule().fill(Color(palette.raised)).overlay(alignment: .leading) { Capsule().fill(color ?? Color(palette.fill)).frame(width: max(share > 0 ? height : 0, box.size.width * min(1, max(0, share)))) }
        }
        .frame(height: height).accessibilityHidden(true)
    }
}

/// Nothing here yet, and what to do about it.
struct Nothing: View {
    @Environment(\.palette) private var palette
    let icon: String, title: String, words: String
    var action: (name: String, run: () -> Void)?
    var body: some View {
        VStack(spacing: 8) {
            Image(systemName: icon).font(.system(size: 30, weight: .medium)).foregroundStyle(Color(palette.accent)).padding(.bottom, 6).accessibilityHidden(true)
            Text(title).font(.dm(18, .semibold)).multilineTextAlignment(.center)
            Text(words).font(.dm(15)).foregroundStyle(Color(palette.secondary)).multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
            if let action { Button(action.name, action: action.run).buttonStyle(SolidButton()).padding(.top, 10) }
        }
        .padding(.horizontal, 28).padding(.vertical, 40).frame(maxWidth: .infinity)
    }
}

/// The shape of a list while it loads. A quick load never shows it.
struct WaitingRows: View {
    @Environment(\.palette) private var palette
    let words: String
    var rows = 5
    @State private var shown = false
    var body: some View {
        VStack(alignment: .leading, spacing: 22) {
            ForEach(0..<rows, id: \.self) { i in
                HStack(spacing: 14) {
                    Circle().fill(Color(palette.raised)).frame(width: 24, height: 24)
                    VStack(alignment: .leading, spacing: 8) {
                        RoundedRectangle(cornerRadius: 4).fill(Color(palette.raised)).frame(width: 240 * [0.62, 0.48, 0.7, 0.4, 0.55][i % 5], height: 13)
                        RoundedRectangle(cornerRadius: 4).fill(Color(palette.raised)).frame(width: 110, height: 10)
                    }
                }
            }
        }
        .modifier(Shimmer()).padding(16).frame(maxWidth: .infinity, alignment: .leading).modifier(Surface())
        .opacity(shown ? 1 : 0).task { try? await Task.sleep(for: .seconds(0.25)); withAnimation(.easeOut(duration: 0.2)) { shown = true } }
        .accessibilityElement(children: .ignore).accessibilityLabel(words)
    }
}

/// A sheet with its name in the middle, a way out on the left and what it's for on the right.
struct SheetFrame<Content: View>: View {
    @Environment(\.palette) private var palette
    @Environment(\.dismiss) private var dismiss
    let title: String
    var leave = "Cancel"
    var act: (name: String, on: Bool, busy: Bool, run: () -> Void)?
    @ViewBuilder var content: Content
    var body: some View {
        NavigationStack {
            content.frame(maxWidth: .infinity, maxHeight: .infinity).background(Color(palette.background).ignoresSafeArea())
                .navigationTitle(title).navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) { Button(leave) { dismiss() } }
                    if let act {
                        ToolbarItem(placement: .confirmationAction) { Button(action: act.run) { if act.busy { ProgressView() } else { Text(act.name).fontWeight(.semibold) } }.disabled(!act.on || act.busy) }
                    }
                }
        }
        .tint(Color(palette.accent)).foregroundStyle(Color(palette.text))
        .presentationBackground(Color(palette.background)).presentationDragIndicator(.visible)
    }
}

/// A short word at the bottom about what just happened, with a way to take it back.
struct Toast: Equatable, Identifiable {
    let id = UUID()
    var words: String
    var undo: (name: String, run: @MainActor () -> Void)?
    static func == (a: Toast, b: Toast) -> Bool { a.id == b.id }
}
struct ToastView: View {
    @Environment(\.palette) private var palette
    let toast: Toast, close: () -> Void
    @State private var pulled = 0.0
    var body: some View {
        HStack(spacing: 12) {
            Text(toast.words).font(.dm(15, .medium)).lineLimit(3).id(toast.id).transition(.opacity).frame(maxWidth: .infinity, alignment: .leading)
            if let undo = toast.undo { Button(undo.name) { undo.run(); close() }.font(.dm(15, .semibold)).frame(minWidth: 44, minHeight: 44) }
        }
        .buttonStyle(.plain).foregroundStyle(Color(palette.background)).padding(.horizontal, 16).padding(.vertical, 6).frame(minHeight: 48)
        .background(Color(palette.text), in: .rect(cornerRadius: 14)).padding(.horizontal, 12).padding(.bottom, 8)
        // Pulled down, it goes.
        .offset(y: pulled).gesture(DragGesture(minimumDistance: 8).onChanged { pulled = max(0, $0.translation.height) }.onEnded { if $0.translation.height > 24 { close() } else { withAnimation(.snappy(duration: 0.2)) { pulled = 0 } } })
        .task(id: toast.id) { UIAccessibility.post(notification: .announcement, argument: toast.words); try? await Task.sleep(for: .seconds(toast.undo == nil ? 3.5 : UIAccessibility.isVoiceOverRunning ? 20 : 8)); if !Task.isCancelled { close() } }
    }
}

enum Tap {
    @MainActor static func light() { UIImpactFeedbackGenerator(style: .light).impactOccurred() }
    @MainActor static func done() { UIImpactFeedbackGenerator(style: .medium).impactOccurred() }
    @MainActor static func good() { UINotificationFeedbackGenerator().notificationOccurred(.success) }
}
