import SwiftUI

/// Buddy, Soma's book, from the owner's design (SomaBuddyButton.tsx and its CSS), number for number: he breathes and blinks, his eyes smile when he's pressed,
/// and he unfolds into the open book of the "m" in soma, its pages moving, while he listens. No circle around him and nothing behind him.
struct Buddy: View {
    var size: CGFloat
    var open = false
    var happy = false
    /// Off screen, or behind something: he holds still.
    var awake = true
    /// On Soma's own blue timer: lighter, so he doesn't sink into it.
    var bright = false
    @Environment(\.accessibilityReduceMotion) private var still
    var body: some View {
        Book(open: open, happy: happy, moves: awake && !still, still: still, bright: bright).frame(width: size, height: size).accessibilityHidden(true)
    }
    private struct Book: UIViewRepresentable {
        let open: Bool, happy: Bool, moves: Bool, still: Bool, bright: Bool
        func makeUIView(context: Context) -> BuddyView { BuddyView() }
        func updateUIView(_ v: BuddyView, context: Context) { v.set(open: open, happy: happy, moves: moves, still: still, bright: bright) }
    }
}

enum SomaBlue {
    static let spine = UIColor(red: 44 / 255, green: 70 / 255, blue: 184 / 255, alpha: 1), front = UIColor(red: 59 / 255, green: 91 / 255, blue: 219 / 255, alpha: 1), page = UIColor(red: 106 / 255, green: 133 / 255, blue: 240 / 255, alpha: 1)
    /// The same three, for on top of blue.
    static let paleSpine = UIColor(red: 88 / 255, green: 116 / 255, blue: 236 / 255, alpha: 1), paleFront = UIColor(red: 116 / 255, green: 143 / 255, blue: 1, alpha: 1), palePage = UIColor(red: 163 / 255, green: 181 / 255, blue: 1, alpha: 1)
}

extension CALayer {
    /// The size of its parent's drawing, turning and growing around one point of it.
    func fit(_ side: CGFloat, around p: CGPoint) { bounds = CGRect(x: 0, y: 0, width: side, height: side); anchorPoint = CGPoint(x: p.x / side, y: p.y / side); position = p }
    /// A CSS transition: from wherever it is now, after a wait.
    func ease(_ key: String, to value: Double, _ time: Double, after wait: Double = 0, _ curve: CAMediaTimingFunction) {
        let a = CABasicAnimation(keyPath: key)
        a.fromValue = (presentation() ?? self).value(forKeyPath: key); a.toValue = value
        a.duration = time; a.beginTime = convertTime(CACurrentMediaTime(), from: nil) + wait; a.fillMode = .backwards; a.timingFunction = curve
        jump(key, to: value); add(a, forKey: key)
    }
    func jump(_ key: String, to value: Double) { CATransaction.begin(); CATransaction.setDisableActions(true); removeAnimation(forKey: key); setValue(value, forKeyPath: key); CATransaction.commit() }
    func forever(_ key: String, _ values: [Double], at times: [Double], every time: Double, after wait: Double = 0, back: Bool = false, _ curve: CAMediaTimingFunction) {
        guard animation(forKey: "life") == nil else { return }
        let a = CAKeyframeAnimation(keyPath: key)
        a.values = values; a.keyTimes = times.map { NSNumber(value: $0) }; a.timingFunctions = Array(repeating: curve, count: values.count - 1)
        a.duration = time; a.autoreverses = back; a.repeatCount = .infinity; a.isRemovedOnCompletion = false
        a.beginTime = wait == 0 ? 0 : convertTime(CACurrentMediaTime(), from: nil) + wait; a.preferredFrameRateRange = CAFrameRateRange(minimum: 20, maximum: 60, preferred: 30)
        add(a, forKey: "life")
    }
}
extension CAMediaTimingFunction {
    static var css: CAMediaTimingFunction { CAMediaTimingFunction(controlPoints: 0.25, 0.1, 0.25, 1) }
    static var inOut: CAMediaTimingFunction { CAMediaTimingFunction(name: .easeInEaseOut) }
}

/// Drawn with layers, which the phone keeps moving by itself: he costs the app nothing while he sits there.
final class BuddyView: UIView {
    private let stage = CALayer(), whole = CALayer(), closed = CALayer(), opened = CALayer(), eyes = CALayer()
    private let spine = CAShapeLayer(), front = CAShapeLayer(), smile = CAShapeLayer(), left = CAShapeLayer(), right = CAShapeLayer()
    private var isOpen = false

    init() {
        super.init(frame: .zero)
        isUserInteractionEnabled = false
        let middle = CGPoint(x: 50, y: 50)
        layer.addSublayer(stage); stage.bounds = CGRect(x: 0, y: 0, width: 100, height: 100)
        whole.fit(100, around: CGPoint(x: 50, y: 60)); stage.addSublayer(whole)
        for l in [closed, opened] { l.fit(100, around: middle); whole.addSublayer(l) }
        for l in [spine, front, smile] { l.fit(100, around: middle); closed.addSublayer(l) }
        eyes.fit(100, around: CGPoint(x: 58.4, y: 47)); closed.addSublayer(eyes)

        // The spine goes a little way under the cover, or a line of the page shows between them.
        spine.path = Self.box(CGRect(x: 0, y: 0, width: 17.6, height: 100), left: 16, right: 0)
        front.path = Self.box(CGRect(x: 16.8, y: 0, width: 83.2, height: 100), left: 0, right: 16)
        for x in [40.44, 64.57] {
            let eye = CAShapeLayer(); eye.fit(100, around: middle); eye.fillColor = UIColor.white.cgColor
            eye.path = UIBezierPath(roundedRect: CGRect(x: x, y: 34.5, width: 11.8, height: 25), cornerRadius: 5.9).cgPath
            eyes.addSublayer(eye)
        }
        let s = UIBezierPath()
        for x in [38.98, 63.11] { s.move(to: CGPoint(x: x, y: 52)); s.addQuadCurve(to: CGPoint(x: x + 14.72, y: 52), controlPoint: CGPoint(x: x + 7.36, y: 28.3)) }
        smile.path = s.cgPath; smile.fillColor = nil; smile.strokeColor = UIColor.white.cgColor; smile.lineWidth = 7.1; smile.lineCap = .round; smile.isHidden = true

        func page(_ l: CAShapeLayer, _ x: @escaping (Double) -> Double) {
            let p = UIBezierPath(), at = { (a: Double, b: Double) in CGPoint(x: x(a), y: b) }
            p.move(to: at(4, 24)); p.addCurve(to: at(48.6, 30), controlPoint1: at(18, 15), controlPoint2: at(37, 17)); p.addLine(to: at(48.6, 86))
            p.addCurve(to: at(4, 80), controlPoint1: at(37, 76), controlPoint2: at(18, 75)); p.close()
            l.path = p.cgPath; l.fit(100, around: CGPoint(x: x(26.3), y: 86)); opened.addSublayer(l)
        }
        page(left) { $0 }; page(right) { 100 - $0 }
        opened.jump("transform.scale.x", to: 0)
    }
    required init?(coder: NSCoder) { fatalError() }

    static func box(_ r: CGRect, left: CGFloat, right: CGFloat) -> CGPath { UnevenRoundedRectangle(topLeadingRadius: left, bottomLeadingRadius: left, bottomTrailingRadius: right, topTrailingRadius: right, style: .circular).path(in: r).cgPath }

    override func layoutSubviews() {
        super.layoutSubviews()
        CATransaction.begin(); CATransaction.setDisableActions(true)
        stage.position = CGPoint(x: bounds.midX, y: bounds.midY); stage.transform = CATransform3DMakeScale(bounds.width / 100, bounds.height / 100, 1)
        let sharp = max(1, traitCollection.displayScale) * max(1, bounds.width / 100)
        for l in [spine, front, smile, left, right] + (eyes.sublayers ?? []) { l.contentsScale = sharp }
        CATransaction.commit()
    }

    func set(open: Bool, happy: Bool, moves: Bool, still: Bool, bright: Bool) {
        CATransaction.begin(); CATransaction.setDisableActions(true)
        spine.fillColor = (bright ? SomaBlue.paleSpine : SomaBlue.spine).cgColor; front.fillColor = (bright ? SomaBlue.paleFront : SomaBlue.front).cgColor
        left.fillColor = front.fillColor; right.fillColor = (bright ? SomaBlue.palePage : SomaBlue.page).cgColor
        eyes.isHidden = happy; smile.isHidden = !happy
        CATransaction.commit()
        if open != isOpen {
            isOpen = open
            let flip = CAMediaTimingFunction(controlPoints: 0.6, 0, 0.4, 1)
            if still { closed.jump("transform.scale.x", to: open ? 0 : 1); opened.jump("transform.scale.x", to: open ? 1 : 0) }
            else { closed.ease("transform.scale.x", to: open ? 0 : 1, 0.2, flip); opened.ease("transform.scale.x", to: open ? 1 : 0, 0.2, after: open ? 0.18 : 0, flip) }
        }
        if moves { eyes.forever("transform.scale.y", [1, 1, 0.1, 1], at: [0, 0.91, 0.94, 1], every: 4.2, .css) } else { eyes.removeAnimation(forKey: "life") }
        if moves, !open { whole.forever("transform.scale", [1, 1.035, 1], at: [0, 0.5, 1], every: 3.2, .inOut) } else { whole.removeAnimation(forKey: "life") }
        for (l, wait) in [(left, 0.0), (right, 0.21)] {
            if moves, open { l.forever("transform.scale.y", [1, 0.86], at: [0, 1], every: 0.42, after: wait, back: true, .inOut) } else { l.removeAnimation(forKey: "life") }
        }
    }
}
