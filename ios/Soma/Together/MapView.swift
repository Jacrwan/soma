import SomaKit
import SwiftUI

/// The season as land. The website works out every move (src/lib/schoolMap.ts); this draws them and lets you look around.
struct MapPage: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    @Environment(\.colorScheme) private var scheme
    @Environment(\.accessibilityReduceMotion) private var still
    let team: () -> Void
    @State private var map: RaceMap?
    @State private var problem: String?
    @State private var closed = false
    @State private var week = 0.0
    @State private var view = "Follow"
    @State private var playing = false
    @State private var rules = false

    var body: some View {
        ZStack(alignment: .bottom) {
            if let map {
                MapCanvas(map: map, week: week, dark: scheme == .dark, view: view, moved: { if view != "" { view = "" } })
                    .ignoresSafeArea(edges: .bottom)
                    .accessibilityElement().accessibilityLabel("Map of the US. \(map.news(at: week))")
                controls(map)
            } else if let problem { Problem(words: problem, action: ("Try again", { self.problem = nil; Task { await load() } })).padding(16).frame(maxHeight: .infinity, alignment: .top) }
            else if closed { Nothing(icon: "map", title: "No land yet", words: "The map opens with the race.").frame(maxHeight: .infinity) }
            else { ProgressView("Drawing the map").font(.dm(15)).frame(maxHeight: .infinity) }
        }
        .background(Color(palette.background).ignoresSafeArea()).innerBar("The map")
        .toolbar { ToolbarItem(placement: .topBarTrailing) { Button { rules = true } label: { Image(systemName: "questionmark.circle") }.accessibilityLabel("How land is won") } }
        .sheet(isPresented: $rules) {
            SheetFrame(title: "How land is won", leave: "Done") { ScrollView { VStack(alignment: .leading, spacing: 18) {
                Points(["Every hour a school studies claims one tile, spreading out from campus. A tile is 5 miles across.", "Each school grows around the other, so it also spreads away from its rival.", "When a week ends, the school with more hours in it takes tiles along the border. A bigger win takes more.", "A boxed-in school wins border tiles back when its rival holds more land than its hours earned.", "The tiles around a campus can never be taken."])
                Text("About 280 tiles cover the Bay Area, 6,400 California, and 122,000 the lower 48 states. Alaska and Hawaii aren’t on the map yet.").font(.dm(14)).foregroundStyle(Color(palette.secondary))
            }.padding(20) } }.presentationDetents([.medium, .large])
        }
        .task { await load() }
        .task(id: playing) { await play() }
    }

    private func load() async {
        do { let m: RaceMap? = try await model.core.ask("map"); if let m { map = m; week = Double(m.weeks) } else { closed = true } } catch { problem = TogetherModel.words(error) }
    }
    /// About two seconds a week. With less motion, one week at a time.
    private func play() async {
        guard playing, let map else { return }
        if week >= Double(map.weeks) { week = 0 }
        var last = Date()
        while playing, week < Double(map.weeks), !Task.isCancelled {
            try? await Task.sleep(for: .milliseconds(still ? 1200 : 33))
            if still { week = min(Double(map.weeks), week.rounded(.down) + 1) } else { let now = Date(); week = min(Double(map.weeks), week + min(0.1, now.timeIntervalSince(last)) / 2.1); last = now }
        }
        if !Task.isCancelled { playing = false }
    }

    private func controls(_ m: RaceMap) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            ScrollView(.horizontal) { HStack(spacing: 8) { ForEach(["Follow"] + m.regions.filter { r in r.name == "US" || m.schools.allSatisfy { abs($0.at[0] - r.box[0]) < r.box[2] / 2 && abs($0.at[1] - r.box[1]) < r.box[3] / 2 } }.map(\.name), id: \.self) { n in Chip(name: n, on: view == n) { view = n } } } }.scrollIndicators(.hidden)
            HStack(alignment: .top) {
                ForEach(m.order, id: \.self) { i in
                    VStack(alignment: i == m.order.first ? .leading : .trailing, spacing: 0) {
                        Text(m.hours(at: week, i).formatted()).font(.dm(24, .semibold, relativeTo: .title2)).monospacedDigit().tracking(-0.5)
                        Text(m.schools[i].name).font(.dm(13, .semibold)).foregroundStyle(Color(m.schools[i].tint.ink(dark: scheme == .dark)))
                    }
                    .accessibilityElement(children: .ignore).accessibilityLabel("\(m.schools[i].name), \(m.hours(at: week, i)) hours")
                    if i == m.order.first { Spacer(); Text(m.title(at: week)).font(.dm(14, .semibold)).monospacedDigit().padding(.top, 6); Spacer() }
                }
            }
            if m.weeks > 0 {
                HStack(spacing: 4) {
                    Button { playing.toggle() } label: { Image(systemName: playing ? "pause.fill" : "play.fill").font(.system(size: 18, weight: .semibold)).foregroundStyle(Color(palette.accent)).frame(width: 44, height: 44).contentShape(.rect) }.buttonStyle(.plain).accessibilityLabel(playing ? "Pause" : "Play the season")
                    Slider(value: Binding(get: { week }, set: { playing = false; week = $0 }), in: 0...Double(m.weeks)).tint(Color(palette.fill)).accessibilityLabel("Week").accessibilityValue(m.title(at: week))
                }
            }
            Text(m.news(at: week)).font(.dm(14)).foregroundStyle(Color(palette.secondary)).frame(maxWidth: .infinity, minHeight: 36, alignment: .topLeading)
            if let mine = m.mine { if mine > 0 { Text("\(mine) of those tiles \(mine == 1 ? "is" : "are") your hours.").font(.dm(14, .medium)) } }
            else if m.school == nil { Button("Join your school’s team") { team() }.buttonStyle(TextButton()) }
        }
        .padding(16).modifier(Surface(radius: 20)).padding(.horizontal, 12).padding(.bottom, 8)
        .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
    }
}

/// The tiles, painted one point of color each and scaled up, with state lines and names on top.
private struct MapCanvas: UIViewRepresentable {
    let map: RaceMap, week: Double, dark: Bool, view: String, moved: () -> Void
    func makeUIView(context: Context) -> Tiles { let v = Tiles(map); v.moved = moved; return v }
    func updateUIView(_ v: Tiles, context: Context) { v.moved = moved; v.show(week: week, dark: dark, view: view) }

    struct Camera { var x: Double, y: Double, w: Double, h: Double }
    final class Tiles: UIView {
        private let map: RaceMap, W: Int, H: Int, land: [UInt8], grain: [UInt8], cells: [Int], owners: [UInt8]
        private var own: [UInt8], when: [Int32], drawn = 0, pixels: [UInt32], picture: CGImage?
        private var week = -1.0, dark: Bool?, view = "", reach: [Camera] = [], free: Camera?, shown: Camera?
        private var paper = UIColor.white, open: [UInt32] = [], shades: [[[UInt32]]] = [], edge: [UInt32] = [], lines = CGMutablePath()
        var moved: () -> Void = {}

        init(_ m: RaceMap) {
            map = m; W = m.width; H = m.height; land = [UInt8](m.land); grain = [UInt8](m.grain); cells = m.moves; owners = [UInt8](m.owners)
            own = .init(repeating: 0, count: W * H); when = .init(repeating: 0, count: W * H); pixels = own.map { _ in 0 }
            super.init(frame: .zero)
            isOpaque = true; contentMode = .redraw
            for y in 0..<H { for x in 0..<W {
                let i = y * W + x, a = land[i]; if a == 0 { continue }
                if x < W - 1, land[i + 1] != 0, land[i + 1] != a { lines.move(to: CGPoint(x: x + 1, y: y)); lines.addLine(to: CGPoint(x: x + 1, y: y + 1)) }
                if y < H - 1, land[i + W] != 0, land[i + W] != a { lines.move(to: CGPoint(x: x, y: y + 1)); lines.addLine(to: CGPoint(x: x + 1, y: y + 1)) }
            } }
            measure()
            let pan = UIPanGestureRecognizer(target: self, action: #selector(pan)), pinch = UIPinchGestureRecognizer(target: self, action: #selector(pinch)), twice = UITapGestureRecognizer(target: self, action: #selector(twice))
            twice.numberOfTapsRequired = 2; [pan, pinch, twice].forEach(addGestureRecognizer)
        }
        required init?(coder: NSCoder) { nil }

        /// How far the land reaches at the start and after each week, for the camera that follows.
        private func measure() {
            let home = map.schools.map(\.at), us = map.regions.last!.box
            var x1 = home.map { $0[0] }.min()!, x2 = home.map { $0[0] }.max()!, y1 = home.map { $0[1] }.min()!, y2 = home.map { $0[1] }.max()!
            let around = { () -> Camera in let pad = max(9, (x2 - x1) * 0.12); return Camera(x: (x1 + x2) / 2, y: (y1 + y2) / 2, w: min(us[2], x2 - x1 + pad * 2), h: min(us[3], y2 - y1 + pad * 2)) }
            let bay = map.regions[0].box, near = home.allSatisfy { abs($0[0] - bay[0]) < bay[2] / 2 && abs($0[1] - bay[1]) < bay[3] / 2 }
            let first = near ? Camera(x: bay[0], y: bay[1], w: bay[2], h: bay[3]) : around()
            reach = [first]; var i = 0
            for end in map.fought {
                while i < end { let x = Double(cells[i] % W), y = Double(cells[i] / W); x1 = min(x1, x); x2 = max(x2, x); y1 = min(y1, y); y2 = max(y2, y); i += 1 }
                let c = around(); reach.append(c.w < first.w && c.h < first.h ? first : c)
            }
        }

        private static func rgb(_ c: OKLCH) -> [Double] { let s = c.srgb; return [s.r * 255, s.g * 255, s.b * 255] }
        private static func mix(_ a: [Double], _ b: [Double], _ k: Double) -> [Double] { zip(a, b).map { $0 + ($1 - $0) * k } }
        private static func pack(_ c: [Double]) -> UInt32 { 255 << 24 | UInt32(c[2].rounded()) << 16 | UInt32(c[1].rounded()) << 8 | UInt32(c[0].rounded()) }
        private func paint(_ dark: Bool) {
            let ground = Self.rgb(dark ? OKLCH(36, 0.008, 250) : OKLCH(89, 0.008, 250)), page = Self.rgb(dark ? OKLCH(24, 0.012, 250) : OKLCH(96.5, 0.008, 235)), hot = Self.rgb(OKLCH(97, 0.06, 95)), white = [255.0, 255, 255]
            paper = UIColor(red: page[0] / 255, green: page[1] / 255, blue: page[2] / 255, alpha: 1)
            open = (0..<4).map { Self.pack(Self.mix(ground, page, Double($0) * 0.1)) }
            let team = map.schools.map { Self.rgb($0.tint.fill(dark: dark)) }
            shades = team.map { c in (0..<4).map { k in (0..<13).map { a in Self.pack(Self.mix(Self.mix(c, white, Double(k) * 0.035), hot, Double(a) / 12 * 0.8)) } } }
            edge = team.map { Self.pack(Self.mix($0, hot, 0.42)) }
        }

        func show(week: Double, dark: Bool, view: String) {
            if view != self.view { self.view = view; if !view.isEmpty { free = nil } }
            if dark != self.dark { self.dark = dark; paint(dark); self.week = -1 }
            if week != self.week { self.week = week; tile() }
            setNeedsDisplay()
        }
        private func tile() {
            let n = min(cells.count, map.moves(at: week))
            if n < drawn { own = .init(repeating: 0, count: W * H); when = .init(repeating: 0, count: W * H); drawn = 0 }
            while drawn < n { own[cells[drawn]] = owners[drawn]; when[cells[drawn]] = Int32(drawn); drawn += 1 }
            let w = max(0, min(map.fought.count - 1, Int(week))), moving = week.truncatingRemainder(dividingBy: 1) > 0
            let fresh = map.fought.isEmpty ? 14 : max(14, Double(map.fought[w] - (w > 0 ? map.fought[w - 1] : map.start)) * 0.09), W = W
            own.withUnsafeBufferPointer { own in land.withUnsafeBufferPointer { land in grain.withUnsafeBufferPointer { grain in when.withUnsafeBufferPointer { when in pixels.withUnsafeMutableBufferPointer { px in
                let last = px.count
                for i in 0..<last {
                    if land[i] == 0 { px[i] = 0; continue }
                    let o = own[i], k = Int(grain[i])
                    if o == 0 { px[i] = open[k]; continue }
                    let l = i > 0 ? own[i - 1] : 0, r = i + 1 < last ? own[i + 1] : 0, u = i >= W ? own[i - W] : 0, d = i + W < last ? own[i + W] : 0
                    if (l != 0 && l != o) || (r != 0 && r != o) || (u != 0 && u != o) || (d != 0 && d != o) { px[i] = edge[Int(o) - 1]; continue }
                    let age = moving ? 1 - Double(n - Int(when[i])) / fresh : 0
                    px[i] = shades[Int(o) - 1][k][age > 0 ? Int((age * 12).rounded()) : 0]
                }
            } } } } }
            let bytes = pixels.withUnsafeBytes { Data($0) }
            picture = CGImage(width: W, height: H, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: W * 4, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue), provider: CGDataProvider(data: bytes as CFData)!, decode: nil, shouldInterpolate: false, intent: .defaultIntent)
        }

        /// The controls cover the bottom, so the land sits above them.
        private var room: CGRect { CGRect(x: 0, y: 0, width: bounds.width, height: max(120, bounds.height - 300)) }
        private func scale(_ c: Camera) -> Double { min(room.width / c.w, room.height / c.h) }
        private func camera() -> Camera {
            if let free { return free }
            if let r = map.regions.first(where: { $0.name == view })?.box { return Camera(x: r[0], y: r[1], w: r[2], h: r[3]) }
            let w = min(max(0, reach.count - 2), Int(max(0, week))), a = reach[w], b = reach.indices.contains(w + 1) ? reach[w + 1] : a, f = min(1, week - Double(w)), k = f * f * (3 - 2 * f)
            return Camera(x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, w: a.w * pow(b.w / a.w, k), h: a.h * pow(b.h / a.h, k))
        }

        override func draw(_ rect: CGRect) {
            guard let g = UIGraphicsGetCurrentContext(), let picture, let dark else { return }
            let c = camera(), z = scale(c), ox = room.midX - c.x * z, oy = room.midY - c.y * z; shown = c
            g.setFillColor(paper.cgColor); g.fill(bounds)
            g.saveGState(); g.translateBy(x: ox, y: oy); g.scaleBy(x: z, y: z)
            g.interpolationQuality = z < 1 ? .medium : .none
            g.saveGState(); g.translateBy(x: 0, y: CGFloat(H)); g.scaleBy(x: 1, y: -1); g.draw(picture, in: CGRect(x: 0, y: 0, width: W, height: H)); g.restoreGState()
            g.restoreGState()
            // Gaps between tiles once they're big enough to see.
            if z > 4 {
                g.setStrokeColor(paper.withAlphaComponent(min(0.8, (z - 4) / 6)).cgColor); g.setLineWidth(min(2, z * 0.09))
                var x = max(0, (-ox / z).rounded(.down)); while x <= min(Double(W), (bounds.width - ox) / z) { g.move(to: CGPoint(x: ox + x * z, y: 0)); g.addLine(to: CGPoint(x: ox + x * z, y: bounds.height)); x += 1 }
                var y = max(0, (-oy / z).rounded(.down)); while y <= min(Double(H), (bounds.height - oy) / z) { g.move(to: CGPoint(x: 0, y: oy + y * z)); g.addLine(to: CGPoint(x: bounds.width, y: oy + y * z)); y += 1 }
                g.strokePath()
            }
            g.saveGState(); g.translateBy(x: ox, y: oy); g.scaleBy(x: z, y: z); g.addPath(lines); g.setStrokeColor(UIColor(white: 1, alpha: dark ? 0.34 : 0.75).cgColor); g.setLineWidth(min(1, 1.1 / z)); g.strokePath(); g.restoreGState()
            for p in map.places where z >= p.zoom && z < p.zoom * 9 { pin(g, p.name, ox + p.at[0] * z, oy + p.at[1] * z, big: false, left: p.left, dark) }
            if z > 2.2 { for s in map.schools { pin(g, s.name, ox + s.at[0] * z, oy + s.at[1] * z, big: true, left: false, dark) } }
        }
        private func pin(_ g: CGContext, _ name: String, _ x: Double, _ y: Double, big: Bool, left: Bool, _ dark: Bool) {
            guard bounds.insetBy(dx: -40, dy: -20).contains(CGPoint(x: x, y: y)) else { return }
            let ink = dark ? UIColor(white: 0.95, alpha: 1) : UIColor(white: 0.13, alpha: 1), halo = dark ? UIColor(white: 0.09, alpha: 0.85) : UIColor(white: 1, alpha: 0.9), r = big ? 5.0 : 2.5
            g.addEllipse(in: CGRect(x: x - r, y: y - r, width: r * 2, height: r * 2)); g.setFillColor(ink.cgColor); g.setStrokeColor(halo.cgColor); g.setLineWidth(2); g.drawPath(using: .fillStroke)
            let font = UIFont(name: big ? "DMSans-SemiBold" : "DMSans-Medium", size: big ? 14 : 12) ?? .systemFont(ofSize: big ? 14 : 12, weight: big ? .semibold : .medium), words = name as NSString, size = words.size(withAttributes: [.font: font])
            let at = CGPoint(x: left || x + size.width + 14 > bounds.width ? x - size.width - 10 : x + 10, y: y - size.height / 2)
            // The halo first, so its inner half is under the letters.
            g.setLineJoin(.round); words.draw(at: at, withAttributes: [.font: font, .strokeColor: halo, .strokeWidth: 26]); words.draw(at: at, withAttributes: [.font: font, .foregroundColor: ink])
        }

        // MARK: Looking around

        private func go(_ c: Camera) { free = Camera(x: max(0, min(Double(W), c.x)), y: max(0, min(Double(H), c.y)), w: c.w, h: c.h); setNeedsDisplay(); moved() }
        private func zoom(_ k: Double, at p: CGPoint) {
            guard let c = free ?? shown else { return }
            let z = scale(c), wide = room.width / z, next = max(16, min(Double(W) * 1.3, wide * k)), q = next / wide, dx = (p.x - room.midX) / z, dy = (p.y - room.midY) / z
            go(Camera(x: c.x + dx * (1 - q), y: c.y + dy * (1 - q), w: next, h: room.height / z * q))
        }
        @objc private func pan(_ g: UIPanGestureRecognizer) { let d = g.translation(in: self); g.setTranslation(.zero, in: self); if let c = free ?? shown { let z = scale(c); go(Camera(x: c.x - d.x / z, y: c.y - d.y / z, w: c.w, h: c.h)) } }
        @objc private func pinch(_ g: UIPinchGestureRecognizer) { zoom(1 / max(0.2, g.scale), at: g.location(in: self)); g.scale = 1 }
        @objc private func twice(_ g: UITapGestureRecognizer) { zoom(0.6, at: g.location(in: self)) }
    }
}
