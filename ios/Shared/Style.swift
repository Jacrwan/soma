import SomaKit
import SwiftUI

extension Color {
    init(_ c: OKLCH) { let p = c.srgb; self.init(.sRGB, red: p.r, green: p.g, blue: p.b, opacity: c.alpha) }
    /// A course color as the website stores it, "#42a5f5".
    init(hex: String?) {
        let v = UInt32((hex ?? "").dropFirst(), radix: 16) ?? 0x8E8E93
        self.init(.sRGB, red: Double(v >> 16 & 255) / 255, green: Double(v >> 8 & 255) / 255, blue: Double(v & 255) / 255)
    }
}

extension Font {
    /// DM Sans, growing with the student's text size.
    static func dm(_ size: CGFloat, _ weight: Font.Weight = .regular, relativeTo style: Font.TextStyle = .body) -> Font {
        .custom("DM Sans", size: size, relativeTo: style).weight(weight)
    }
}

/// One of the website's icons, by its name there (ios/design/icons). Sized and weighted by the font around it, like text; its button or row says what it means.
func Icon(_ name: String) -> Image { assert(UIImage(named: name) != nil, "No icon called \(name)"); return Image(decorative: name) }

/// The palette a screen draws with, handed down through the environment.
extension EnvironmentValues { @Entry var palette = Palette(school: nil, dark: false) }
