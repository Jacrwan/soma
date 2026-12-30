import SwiftUI

/// The app opening, from the owner's design (SomaLoader.tsx and its CSS), number for number. The closed book breathes and blinks while Soma loads;
/// once it's ready its eyes shut, the cover swings open and the pages become the m in "soma".
struct SomaLoader: UIViewRepresentable {
    var ready: Bool
    var size: CGFloat = 96
    var dark: Bool
    /// From ready to the last letter in its place.
    static let opening = 1.45
    func makeUIView(context: Context) -> SomaLoaderView { SomaLoaderView(size: size, dark: dark) }
    func updateUIView(_ v: SomaLoaderView, context: Context) { if ready { v.open() } }
    func sizeThatFits(_ proposal: ProposedViewSize, uiView: SomaLoaderView, context: Context) -> CGSize? { CGSize(width: size * 3.2, height: size) }
}

final class SomaLoaderView: UIView {
    // The outlines of the pages, closed and open, and of the inside of the cover: percentages of the square they're drawn in.
    private static let closed = "72.1,16.5 69.78,16.5 67.47,16.5 65.15,16.5 62.83,16.5 60.52,16.5 58.2,16.5 55.88,16.5 53.57,16.5 51.25,16.5 48.93,16.5 46.62,16.5 44.3,16.5 41.98,16.5 39.67,16.5 37.35,16.5 35.03,16.5 32.72,16.5 30.4,16.5 28.08,16.5 25.77,16.5 23.45,16.5 21.13,16.5 18.82,16.5 16.5,16.5 16.5,83.5 18.82,83.5 21.13,83.5 23.45,83.5 25.77,83.5 28.08,83.5 30.4,83.5 32.72,83.5 35.03,83.5 37.35,83.5 39.67,83.5 41.98,83.5 44.3,83.5 46.62,83.5 48.93,83.5 51.25,83.5 53.57,83.5 55.88,83.5 58.2,83.5 60.52,83.5 62.83,83.5 65.15,83.5 67.47,83.5 69.78,83.5 72.1,83.5"
    private static let open = "60,17 58.06,16.19 56.04,15.59 53.98,15.16 51.89,14.87 49.8,14.71 47.69,14.66 45.59,14.72 43.49,14.88 41.4,15.14 39.33,15.51 37.27,15.98 35.25,16.56 33.26,17.26 31.32,18.07 29.43,19 27.61,20.06 25.88,21.25 24.24,22.57 22.72,24.02 21.33,25.61 20.1,27.31 19.02,29.12 18.12,31.02 17.4,33 17.4,80 17.57,81.96 18.15,83.83 19.3,85.41 20.98,86.41 22.91,86.78 24.83,86.4 26.74,85.93 28.66,85.51 30.59,85.13 32.53,84.79 34.48,84.5 36.43,84.24 38.39,84.02 40.35,83.83 42.31,83.67 44.27,83.55 46.24,83.47 48.21,83.42 50.18,83.41 52.15,83.44 54.12,83.51 56.08,83.62 58.04,83.78 60,84"
    private static let inside = "35.29,17 38.15,16.19 41.12,15.59 44.15,15.16 47.21,14.87 50.3,14.71 53.4,14.66 56.49,14.72 59.58,14.88 62.65,15.14 65.7,15.51 68.71,15.98 71.69,16.56 74.61,17.26 77.47,18.07 80.24,19 82.92,20.06 85.47,21.25 87.88,22.57 90.12,24.02 92.16,25.61 93.98,27.31 95.55,29.12 96.88,31.02 97.94,33 97.94,80 97.69,81.96 96.83,83.83 95.14,85.41 92.67,86.41 89.84,86.78 87.02,86.4 84.21,85.93 81.38,85.51 78.54,85.13 75.69,84.79 72.83,84.5 69.96,84.24 67.08,84.02 64.2,83.83 61.31,83.67 58.42,83.55 55.53,83.47 52.63,83.42 49.74,83.41 46.84,83.44 43.95,83.51 41.06,83.62 38.17,83.78 35.29,84"

    private let word = CALayer(), mark = CALayer(), rig = CALayer(), under = CAShapeLayer(), back = CAShapeLayer(), spine = CAShapeLayer(), front = CAShapeLayer(), eyes = CALayer()
    private let so = UILabel(), a = UILabel()
    /// The size of its letters in the design, and the side of the square the book is drawn in.
    private let em: CGFloat, side: CGFloat
    private var opened = false

    init(size: CGFloat, dark: Bool) {
        em = size; side = size * 0.8149
        super.init(frame: .zero)
        isUserInteractionEnabled = false
        layer.addSublayer(word)
        let ink = dark ? UIColor(red: 247 / 255, green: 244 / 255, blue: 238 / 255, alpha: 1) : UIColor(red: 23 / 255, green: 32 / 255, blue: 58 / 255, alpha: 1)
        // As tall as the closed book, so the m it opens into is a letter among letters.
        let tall = UIFont.systemFont(ofSize: 100, weight: .medium).xHeight / 100, font = UIFont.systemFont(ofSize: size * 0.5541 / tall, weight: .medium)
        for (l, t) in [(so, "so"), (a, "a")] { l.attributedText = NSAttributedString(string: t, attributes: [.font: font, .foregroundColor: ink, .kern: -0.01 * size]); l.sizeToFit(); l.layer.opacity = 0; word.addSublayer(l.layer) }

        mark.fit(side, around: at(50, 50)); word.addSublayer(mark)
        rig.fit(side, around: at(50, 50)); rig.setValue(side * 0.114, forKeyPath: "transform.translation.x"); mark.addSublayer(rig)
        under.fit(side, around: at(50, 50)); back.fit(side, around: at(16, 50)); spine.fit(side, around: at(16, 50)); front.fit(side, around: at(16, 50)); eyes.fit(side, around: at(50, 50))
        under.path = shape(Self.closed) { $0 }; under.fillColor = SomaBlue.page.cgColor
        // Square corners behind round ones: the pages aren't there until the cover moves.
        under.opacity = 0
        back.path = shape(Self.inside) { -52 + 0.68 * $0 }; back.fillColor = SomaBlue.front.cgColor; back.setValue(0, forKeyPath: "transform.scale.x")
        let u = side / 100
        spine.path = BuddyView.box(CGRect(x: 4.6 * u, y: 16 * u, width: 12 * u, height: 68 * u), left: 10.88 * u, right: 0); spine.fillColor = SomaBlue.spine.cgColor
        front.path = BuddyView.box(CGRect(x: 16 * u, y: 16 * u, width: 56.6 * u, height: 68 * u), left: 0, right: 10.88 * u); front.fillColor = SomaBlue.front.cgColor
        for l in [under, back, spine, front, eyes] { l.contentsScale = 3; rig.addSublayer(l) }
        for x in [0.355, 0.645] {
            let eye = CAShapeLayer(), c = at(16 + 56.6 * x, 16 + 68 * 0.47), w = 0.1418 * 56.6 * u, h = 0.25 * 68 * u
            eye.fit(side, around: c); eye.path = UIBezierPath(roundedRect: CGRect(x: c.x - w / 2, y: c.y - h / 2, width: w, height: h), cornerRadius: w / 2).cgPath
            eye.fillColor = UIColor.white.cgColor; eye.contentsScale = 3; eyes.addSublayer(eye)
            eye.forever("transform.scale.y", [1, 1, 0.1, 1], at: [0, 0.9, 0.94, 1], every: 3.3, .css)
        }
        mark.forever("transform.scale", [1, 1.035, 1], at: [0, 0.5, 1], every: 2.8, .inOut)
    }
    required init?(coder: NSCoder) { fatalError() }

    private func at(_ x: CGFloat, _ y: CGFloat) -> CGPoint { CGPoint(x: x * side / 100, y: y * side / 100) }
    private func shape(_ list: String, _ x: (CGFloat) -> CGFloat) -> CGPath {
        let p = CGMutablePath()
        p.addLines(between: list.split(separator: " ").map { let n = $0.split(separator: ",").map { CGFloat(Double($0) ?? 0) }; return at(x(n[0]), n[1]) }); p.closeSubpath()
        return p
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        CATransaction.begin(); CATransaction.setDisableActions(true); defer { CATransaction.commit() }
        // On one line: "so", the book, "a". The book stands on the line, in the middle from top to bottom.
        let line = bounds.midY + em * 0.5541 / 2, step = em * 0.7349, start = bounds.midX - (so.bounds.width + step + a.bounds.width) / 2
        word.bounds = bounds; word.position = CGPoint(x: bounds.midX, y: bounds.midY)
        func stand(_ l: UILabel, _ x: CGFloat) { l.layer.position = CGPoint(x: x + l.bounds.width / 2, y: line - l.font.ascender + l.bounds.height / 2) }
        stand(so, start); stand(a, start + so.bounds.width + step)
        mark.position = CGPoint(x: start + so.bounds.width - em * 0.04 + side / 2, y: line + em * 0.1304 - side / 2)
        guard !opened else { return }
        // Closed, the book alone is in the middle, and the letters wait behind it.
        word.setValue(-(so.bounds.width - a.bounds.width) / 2, forKeyPath: "transform.translation.x")
        so.layer.setValue(em * 0.32, forKeyPath: "transform.translation.x"); a.layer.setValue(-em * 0.32, forKeyPath: "transform.translation.x")
    }

    func open() {
        guard !opened else { return }
        layoutIfNeeded(); opened = true
        let soft = CAMediaTimingFunction(controlPoints: 0.65, 0, 0.35, 1), away = CAMediaTimingFunction(controlPoints: 0.12, 0, 0.39, 0), toward = CAMediaTimingFunction(controlPoints: 0.61, 1, 0.88, 1)
        mark.removeAnimation(forKey: "life")
        for e in eyes.sublayers ?? [] { e.removeAnimation(forKey: "life"); e.ease("transform.scale.y", to: 0.1, 0.15, .css) }
        eyes.ease("opacity", to: 0, 0.12, after: 0.06, .css)
        rig.ease("transform.translation.x", to: side * 0.34, 0.9, after: 0.2, soft)
        for l in [front, spine] { l.ease("transform.scale.x", to: 0, 0.45, after: 0.2, away) }
        under.ease("opacity", to: 1, 0.05, after: 0.2, .css)
        back.ease("transform.scale.x", to: 1, 0.45, after: 0.65, toward)
        let pages = shape(Self.open) { $0 }, turn = CABasicAnimation(keyPath: "path")
        turn.fromValue = under.path; turn.toValue = pages; turn.duration = 0.75; turn.beginTime = under.convertTime(CACurrentMediaTime(), from: nil) + 0.35; turn.fillMode = .backwards; turn.timingFunction = soft
        CATransaction.begin(); CATransaction.setDisableActions(true); under.path = pages; CATransaction.commit(); under.add(turn, forKey: "path")
        word.ease("transform.translation.x", to: 0, 0.6, after: 0.85, soft)
        for l in [so.layer, a.layer] { l.ease("opacity", to: 1, 0.45, after: 0.95, .css); l.ease("transform.translation.x", to: 0, 0.6, after: 0.85, soft) }
    }
}

/// What the phone's own launch picture turns into: the same background, then the book. It leaves once the plan is on the page behind it.
struct LaunchView: View {
    let ready: Bool, dark: Bool
    let opening: () -> Void, done: () -> Void
    /// Long enough to see that it's a book.
    @State private var seen = false
    /// No answer yet: the page behind says so better than a book can.
    @State private var late = false
    private var open: Bool { ready && seen || late }
    var body: some View {
        SomaLoader(ready: open, dark: dark)
            .frame(maxWidth: .infinity, maxHeight: .infinity).background(Color("LaunchBackground").ignoresSafeArea()).ignoresSafeArea()
            .environment(\.colorScheme, dark ? .dark : .light)
            .accessibilityElement().accessibilityLabel(open ? "Soma" : "Loading Soma").accessibilityIdentifier("launch")
            .task { try? await Task.sleep(for: .seconds(0.4)); seen = true; try? await Task.sleep(for: .seconds(9.6)); late = true }
            .task(id: open) { guard open else { return }; opening(); try? await Task.sleep(for: .seconds(SomaLoader.opening + 0.1)); done() }
    }
}
