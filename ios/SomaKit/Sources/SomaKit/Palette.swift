import Foundation

/// A color as the website writes it, `oklch(41% .12 255)`, so both use the same numbers.
public struct OKLCH: Equatable, Sendable {
    public var l: Double, c: Double, h: Double, alpha: Double
    public init(_ l: Double, _ c: Double, _ h: Double, alpha: Double = 1) { self.l = l; self.c = c; self.h = h; self.alpha = alpha }

    /// Extended linear sRGB: a value outside 0...1 is a color wider screens can show.
    public var linear: (r: Double, g: Double, b: Double) {
        let L = l / 100, a = c * cos(h * .pi / 180), b = c * sin(h * .pi / 180)
        let x = pow(L + 0.3963377774 * a + 0.2158037573 * b, 3), y = pow(L - 0.1055613458 * a - 0.0638541728 * b, 3), z = pow(L - 0.0894841775 * a - 1.2914855480 * b, 3)
        return (4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z, -1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z, -0.0041960863 * x - 0.7034186147 * y + 1.7076147010 * z)
    }
    public var srgb: (r: Double, g: Double, b: Double) {
        let f = { (v: Double) -> Double in let v = min(1, max(0, v)); return v <= 0.0031308 ? 12.92 * v : 1.055 * pow(v, 1 / 2.4) - 0.055 }
        let p = linear
        return (f(p.r), f(p.g), f(p.b))
    }
    /// WCAG contrast between two solid colors.
    public static func contrast(_ a: OKLCH, _ b: OKLCH) -> Double {
        let lum = { (o: OKLCH) -> Double in let p = o.linear, k = { (v: Double) in min(1, max(0, v)) }; return 0.2126 * k(p.r) + 0.7152 * k(p.g) + 0.0722 * k(p.b) }
        let x = lum(a), y = lum(b)
        return (max(x, y) + 0.05) / (min(x, y) + 0.05)
    }
}

/// Whose colors to show. The same choices, stored the same way, as Settings → Appearance on the website (src/lib/schoolColors.ts).
public enum ColorSchool: String, CaseIterable, Codable, Sendable {
    case berkeley = "berkeley.edu", stanford = "stanford.edu"
    public var name: String { self == .berkeley ? "Berkeley" : "Stanford" }
    var university: String { self == .berkeley ? "University of California, Berkeley" : "Stanford University" }

    /// `picked` is the saved setting; missing or "school" follows the student's own university.
    public static func showing(picked: String?, university: String?) -> ColorSchool? {
        if picked == "soma" { return nil }
        return picked.flatMap(ColorSchool.init) ?? own(university)
    }
    public static func own(_ university: String?) -> ColorSchool? { allCases.first { $0.university == university } }
}

/// Every color a screen may use, for one school (or Soma's own) in light or dark. From src/index.css.
public struct Palette: Equatable, Sendable {
    public var background: OKLCH, card: OKLCH, raised: OKLCH, border: OKLCH
    public var text: OKLCH, secondary: OKLCH, muted: OKLCH
    /// Links and small marks on the page; what sits behind white words on a button; the row that's on now.
    public var accent: OKLCH, fill: OKLCH, onFill: OKLCH, now: OKLCH
    public var header: OKLCH, headerText: OKLCH, headerSecondary: OKLCH, headerPick: OKLCH
    /// Behind the running timer.
    public var focus: OKLCH, focusSecondary: OKLCH
    public var success: OKLCH, danger: OKLCH

    public var headerIsDark: Bool { header.l < 60 }

    public init(school: ColorSchool?, dark: Bool) {
        text = dark ? OKLCH(94, 0.004, 265) : OKLCH(22, 0.008, 265)
        secondary = dark ? OKLCH(76, 0.010, 265) : OKLCH(43, 0.008, 265)
        muted = dark ? OKLCH(70, 0.010, 265) : OKLCH(50, 0.006, 265)
        success = dark ? OKLCH(70, 0.17, 145) : OKLCH(50, 0.16, 145)
        danger = dark ? OKLCH(68, 0.19, 25) : OKLCH(52, 0.2, 25)
        onFill = OKLCH(99, 0.003, 265)
        guard let school else {
            background = dark ? OKLCH(23, 0.008, 265) : OKLCH(97.5, 0.004, 265); card = dark ? OKLCH(27, 0.008, 265) : OKLCH(99, 0.003, 265)
            raised = dark ? OKLCH(33, 0.010, 265) : OKLCH(93, 0.005, 265); border = dark ? OKLCH(38, 0.011, 265) : OKLCH(91, 0.006, 265)
            accent = dark ? OKLCH(72, 0.15, 266) : OKLCH(52, 0.22, 266); fill = dark ? OKLCH(52, 0.2, 266) : OKLCH(55, 0.22, 266)
            now = dark ? OKLCH(33, 0.010, 265) : OKLCH(95.5, 0.005, 265)
            header = background; headerText = text; headerSecondary = secondary; headerPick = raised
            focus = dark ? OKLCH(30, 0.09, 266) : OKLCH(42, 0.17, 266); focusSecondary = OKLCH(89, 0.03, 266)
            return
        }
        let h = school == .berkeley ? 255.0 : 22.0
        background = dark ? OKLCH(22.5, 0.016, h) : OKLCH(97.2, 0.009, h); card = dark ? OKLCH(27, 0.018, h) : OKLCH(99, 0.003, 265)
        raised = dark ? OKLCH(33, 0.024, h) : OKLCH(92.5, 0.014, h); border = dark ? OKLCH(39, 0.026, h) : OKLCH(89, 0.014, h)
        now = dark ? OKLCH(33, 0.055, h) : OKLCH(93.5, 0.026, h)
        let solid = school == .berkeley ? OKLCH(39, 0.115, 255) : OKLCH(44, 0.165, 22)
        switch school {
        case .berkeley: accent = dark ? OKLCH(76, 0.11, 250) : OKLCH(41, 0.12, 255); fill = dark ? OKLCH(54, 0.12, 255) : solid
        case .stanford: accent = dark ? OKLCH(75, 0.13, 20) : OKLCH(45, 0.165, 22); fill = dark ? OKLCH(56, 0.165, 22) : solid
        }
        header = dark ? OKLCH(30, 0.075, h) : solid
        headerText = OKLCH(99, 0.004, h); headerSecondary = OKLCH(89, 0.03, h); headerPick = OKLCH(100, 0, 0, alpha: 0.16)
        focus = header; focusSecondary = headerSecondary
    }
}
