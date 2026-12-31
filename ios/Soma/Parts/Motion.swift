import SwiftUI

// The few movements Soma uses, the same as on the website (src/components/shared/Motion.tsx).
// Each follows something that already changed. With Reduce Motion, it just changes.

/// A check that draws itself when `on` becomes true. One that arrives already on is just there.
struct DrawnCheck: View {
    @Environment(\.accessibilityReduceMotion) private var still
    let on: Bool
    var size: CGFloat = 12, weight: CGFloat = 2.2
    var body: some View {
        Mark().trim(from: 0, to: on ? 1 : 0).stroke(style: StrokeStyle(lineWidth: weight, lineCap: .round, lineJoin: .round)).frame(width: size, height: size * 0.7)
            .animation(still ? nil : .easeOut(duration: on ? 0.32 : 0.12), value: on).accessibilityHidden(true)
    }
    private struct Mark: Shape {
        func path(in r: CGRect) -> Path { Path { p in p.move(to: CGPoint(x: r.minX, y: r.minY + r.height * 0.55)); p.addLine(to: CGPoint(x: r.minX + r.width * 0.32, y: r.maxY)); p.addLine(to: CGPoint(x: r.maxX, y: r.minY)) } }
    }
}

/// Play and pause, one turning into the other.
struct PlayPause: View {
    @Environment(\.accessibilityReduceMotion) private var still
    let playing: Bool
    var body: some View {
        Image(systemName: playing ? "pause.fill" : "play.fill").contentTransition(still ? .identity : .symbolEffect(.replace)).animation(still ? nil : .snappy(duration: 0.25), value: playing)
    }
}

/// Light passing over something that's being worked on right now.
struct Shimmer: ViewModifier {
    @Environment(\.accessibilityReduceMotion) private var still
    var low = 0.4
    @State private var at = -0.9
    func body(content: Content) -> some View {
        content.mask { LinearGradient(colors: [.black, .black.opacity(still ? 1 : low), .black], startPoint: UnitPoint(x: at, y: 0.45), endPoint: UnitPoint(x: at + 0.8, y: 0.55)) }
            .onAppear { if !still { withAnimation(.linear(duration: 1.7).repeatForever(autoreverses: false)) { at = 1.1 } } }
    }
}

extension AnyTransition {
    /// What a placeholder turns into comes into focus.
    @MainActor static var arrive: AnyTransition { UIAccessibility.isReduceMotionEnabled ? .opacity : AnyTransition(.blurReplace) }
}
