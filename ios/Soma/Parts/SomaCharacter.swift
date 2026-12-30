import SomaKit
import SwiftUI

/// Soma itself: the book from its icon, alive. It blinks, looks around and lifts its cover by itself; its cover moves like a mouth while it listens to you.
struct SomaCharacter: View {
    enum Mood: Equatable { case resting, listening, thinking }
    var size: CGFloat
    var mood = Mood.resting
    /// How loud they're talking, 0 to 1.
    var level = 0.0
    var pressed = false
    /// Off screen, or behind something: it holds still.
    var awake = true
    /// On a blue screen: lighter, so it doesn't sink into it.
    var bright = false
    /// Each change makes it jump, or celebrate.
    var pokes = 0, cheers = 0
    /// Something happened over there: -1 is left, 1 is right.
    var toward: CGFloat = 0

    @Environment(\.accessibilityReduceMotion) private var still
    @State private var pose = Pose()
    @State private var busy = false

    private struct Pose: Equatable {
        /// Where it looks, how open its eyes are, how far its cover is open in degrees.
        var x = 0.0, y = 0.0, lids = 1.0, cover = 0.0
        /// How high it jumps, how tall it stands, which way it leans.
        var lift = 0.0, tall = 1.0, lean = 0.0
        var happy = false
    }

    /// The icon's own measurements, in its 600 by 600 square.
    private var k: CGFloat { size / 600 }
    private var spine: Color { bright ? Color(red: 88 / 255, green: 116 / 255, blue: 236 / 255) : Color(red: 44 / 255, green: 70 / 255, blue: 184 / 255) }
    private var front: Color { bright ? Color(red: 116 / 255, green: 143 / 255, blue: 1) : Color(red: 59 / 255, green: 91 / 255, blue: 219 / 255) }
    private static let paper = Color(red: 247 / 255, green: 244 / 255, blue: 238 / 255)

    var body: some View {
        let talking = mood == .listening && !still ? 10 + level * 42 : 0, cover = max(pose.cover, talking)
        ZStack(alignment: .topLeading) {
            Group {
                spine.frame(width: 494 * k, height: 594 * k).offset(x: 102 * k, y: 3 * k)
                Self.paper.frame(width: 470 * k, height: 556 * k).overlay { lines }.offset(x: 102 * k, y: 22 * k)
            }
            .opacity(cover > 0.4 ? 1 : 0)
            Spine().fill(spine).frame(width: 101.5 * k, height: size)
            front.overlay { Color.black.opacity(cover / 260) }.overlay(alignment: .topLeading) { eyes }
                .frame(width: 499.4 * k, height: size)
                .rotation3DEffect(.degrees(-cover), axis: (0, 1, 0), anchor: .leading, perspective: 0.22)
                .offset(x: 100.6 * k)
                .animation(.easeOut(duration: 0.1), value: talking)
        }
        .frame(width: size, height: size, alignment: .topLeading)
        .compositingGroup()
        .scaleEffect(x: 1 + (1 - tall) * 0.7, y: tall, anchor: .bottom)
        .rotationEffect(.degrees(pose.lean), anchor: .bottom)
        .offset(y: -pose.lift * size)
        .animation(.spring(duration: 0.22, bounce: 0.3), value: pressed)
        .task(id: Life(mood: mood, awake: awake)) { await live() }
        .onChange(of: pokes) { act { await jump() } }
        .onChange(of: cheers) { act { await cheer() } }
        .onChange(of: toward) { if mood == .resting { act { await look(toward, 0.5, for: 0.7) } } }
        .accessibilityHidden(true)
    }
    private struct Life: Equatable { var mood: Mood, awake: Bool }
    private var tall: Double { pose.tall * (pressed && !still ? 0.88 : 1) }

    private var lines: some View {
        VStack(spacing: 62 * k) { ForEach(0..<6, id: \.self) { _ in Color(red: 0.80, green: 0.82, blue: 0.90).frame(height: max(0.7, 12 * k)) } }.padding(.leading, 60 * k).padding(.trailing, 50 * k)
    }

    private var eyes: some View {
        let wide = mood == .listening ? 1.14 : 1.0
        return ZStack(alignment: .topLeading) {
            ForEach([141.9, 286.7], id: \.self) { x in
                ZStack {
                    Capsule().fill(.white).frame(width: 70.8 * k, height: 150 * k).scaleEffect(x: wide, y: max(0.07, pose.lids * wide)).opacity(pose.happy ? 0 : 1)
                    Smile().stroke(.white, style: StrokeStyle(lineWidth: 34 * k, lineCap: .round)).frame(width: 84 * k, height: 48 * k).opacity(pose.happy ? 1 : 0)
                }
                .frame(width: 70.8 * k, height: 150 * k)
                .offset(x: (x + pose.x * 74) * k, y: (207 + pose.y * 74) * k)
            }
        }
    }

    // MARK: What it does

    /// One thing at a time: what they did comes before what it was up to.
    private func act(_ move: @escaping () async -> Void) {
        guard awake else { return }
        Task { busy = true; await move(); busy = false }
    }
    private func to(_ how: Animation, _ change: (inout Pose) -> Void) { var p = pose; change(&p); withAnimation(how) { pose = p } }
    private func wait(_ s: Double) async { try? await Task.sleep(for: .seconds(s)) }

    private func live() async {
        to(.easeOut(duration: 0.2)) { $0 = Pose() }
        guard awake else { return }
        switch mood {
        case .resting:
            await wait(0.4)
            while !Task.isCancelled {
                if !busy { await something() }
                // It breathes in between, so it's never frozen.
                let calm = still || ProcessInfo.processInfo.isLowPowerModeEnabled
                for tall in [1.045, 1.0] { if !busy, !calm { to(.easeInOut(duration: 0.8)) { $0.tall = tall } }; await wait(.random(in: 0.8...1)) }
            }
        case .listening:
            to(.spring(duration: 0.3, bounce: 0.4)) { $0.y = -0.75; $0.tall = still ? 1 : 1.05 }
            while !Task.isCancelled { await wait(.random(in: 1.6...2.8)); if Task.isCancelled { break }; await blink() }
        case .thinking:
            var side = 1.0
            while !Task.isCancelled {
                to(.easeInOut(duration: 0.45)) { $0.x = side; $0.y = -0.45; if !still { $0.lean = side * 5; $0.cover = side > 0 ? 16 : 4 } }
                await wait(0.75); if Task.isCancelled { break }
                if side < 0 { await blink() }
                side = -side
            }
        }
    }

    /// What it gets up to when nobody's asking anything of it.
    private func something() async {
        if still { await blink(); return }
        switch Int.random(in: 0..<14) {
        case 0..<4: await blink()
        case 4: await blink(); await wait(0.08); await blink()
        case 5, 6: await look(-1, 0.15, for: .random(in: 0.5...1)); await blink()
        case 7, 8: await look(1, 0.15, for: .random(in: 0.5...1)); await blink()
        case 9: await look(0.3, -1, for: 0.9)
        case 10, 11:   // A peek inside itself.
            to(.spring(duration: 0.45, bounce: 0.35)) { $0.cover = 32; $0.x = 0.7 }
            await wait(0.75); to(.spring(duration: 0.4, bounce: 0.25)) { $0.cover = 0; $0.x = 0 }
        case 12:
            for s in [7.0, -6, 4, 0] { to(.easeInOut(duration: 0.14)) { $0.lean = s }; await wait(0.14) }
        default: await hop(0.16)
        }
    }

    private func blink() async {
        to(.easeIn(duration: 0.07)) { $0.lids = 0.07 }; await wait(0.09)
        to(.easeOut(duration: 0.13)) { $0.lids = 1 }; await wait(0.13)
    }
    private func look(_ x: Double, _ y: Double, for time: Double) async {
        to(.spring(duration: 0.28, bounce: 0.2)) { $0.x = x; $0.y = y; if !still { $0.lean = x * 3 } }
        await wait(time); to(.spring(duration: 0.3)) { $0.x = 0; $0.y = 0; $0.lean = 0 }; await wait(0.2)
    }
    private func hop(_ high: Double) async {
        to(.easeOut(duration: 0.1)) { $0.tall = 0.86 }; await wait(0.1)
        to(.easeOut(duration: 0.17)) { $0.tall = 1.08; $0.lift = high }; await wait(0.17)
        to(.easeIn(duration: 0.15)) { $0.tall = 1; $0.lift = 0 }; await wait(0.15)
        to(.easeOut(duration: 0.07)) { $0.tall = 0.9 }; await wait(0.07)
        to(.spring(duration: 0.35, bounce: 0.5)) { $0.tall = 1 }
    }
    /// Pressed: up it goes, cover open.
    private func jump() async {
        guard !still else { await blink(); return }
        to(.spring(duration: 0.4, bounce: 0.45)) { $0.cover = 44; $0.y = -0.5 }
        await hop(0.2)
        to(.spring(duration: 0.4, bounce: 0.3)) { $0.cover = 0; $0.y = 0 }
    }
    /// Something got done.
    private func cheer() async {
        to(.easeOut(duration: 0.1)) { $0.happy = true }
        if still { await wait(1.2) } else { await hop(0.26); await wait(0.1); await hop(0.18); await wait(0.45) }
        to(.easeOut(duration: 0.15)) { $0.happy = false }
    }

    private struct Spine: Shape {
        func path(in r: CGRect) -> Path {
            let w = r.width / 101.5, h = r.height / 600
            var p = Path()
            p.move(to: CGPoint(x: r.maxX, y: 0)); p.addLine(to: CGPoint(x: r.maxX, y: r.maxY)); p.addLine(to: CGPoint(x: 75.4 * w, y: r.maxY))
            p.addCurve(to: CGPoint(x: 0, y: 492 * h), control1: CGPoint(x: 33.8 * w, y: r.maxY), control2: CGPoint(x: 0, y: 551.6 * h))
            p.addLine(to: CGPoint(x: 0, y: 72 * h))
            p.addCurve(to: CGPoint(x: 60.4 * w, y: 0), control1: CGPoint(x: 0, y: 32.2 * h), control2: CGPoint(x: 27 * w, y: 0))
            p.closeSubpath()
            return p
        }
    }
    private struct Smile: Shape {
        func path(in r: CGRect) -> Path { var p = Path(); p.move(to: CGPoint(x: r.minX, y: r.maxY)); p.addQuadCurve(to: CGPoint(x: r.maxX, y: r.maxY), control: CGPoint(x: r.midX, y: r.minY - r.height * 0.7)); return p }
    }
}
