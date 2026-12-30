import SomaKit
import SwiftUI

/// The day by the hour. Tap a block to open it, tap an open hour to put something there, hold a block to move it.
struct DayTimeline: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    @ScaledMetric(relativeTo: .caption) private var gutter = 50.0
    let day: PlanDay, now: Date, isToday: Bool
    let open: (PlanBlock) -> Void, add: (Date) -> Void
    @State private var held: (id: String, minutes: Double)?
    private let hour = 60.0

    private struct Placed: Identifiable { var block: PlanBlock, start: Double, end: Double, column: Int, of: Int; var id: String { block.id } }
    /// Minutes past midnight of this day; what runs over midnight is cut there.
    private func minute(_ d: Date) -> Double {
        let date = Moment.day(d)
        if date != day.date { return date < day.date ? 0 : 1440 }
        let c = Calendar.current.dateComponents([.hour, .minute], from: d)
        return Double(c.hour! * 60 + c.minute!)
    }
    private func date(_ minutes: Double) -> Date {
        let noon = Moment.noon(of: day.date) ?? now, m = Int(minutes)
        return Calendar.current.date(bySettingHour: min(23, m / 60), minute: m >= 1440 ? 59 : m % 60, second: 0, of: noon) ?? noon
    }

    var body: some View {
        let timed = day.blocks.compactMap { b in b.start.map { (b, minute($0), max(minute($0) + 15, b.end.map(minute) ?? 0)) } }
        let columns = Columns.place(timed.map { (start: $0.1, end: $0.2) })
        let placed = timed.indices.map { Placed(block: timed[$0].0, start: timed[$0].1, end: min(1440, timed[$0].2), column: columns[$0].column, of: columns[$0].of) }
        let clock = minute(now)
        let first = floor(min(placed.map(\.start).min() ?? 480, isToday ? max(0, clock - 60) : 1440, 540) / 60), last = ceil(max(placed.map(\.end).max() ?? 0, isToday ? min(1440, clock + 120) : 0, 1320) / 60)
        let loose = day.blocks.filter { $0.start == nil }
        VStack(alignment: .leading, spacing: 12) {
            if !loose.isEmpty {
                VStack(spacing: 0) { ForEach(loose) { b in if b.id != loose.first?.id { Line(inset: 52) }; PlanRow(block: b, isNext: false, now: now) { open(b) } } }.modifier(Surface())
            }
            ZStack(alignment: .topLeading) {
                VStack(spacing: 0) {
                    ForEach(Int(first)..<Int(last), id: \.self) { h in
                        HStack(alignment: .top, spacing: 8) {
                            Text(name(h)).font(.dm(12)).foregroundStyle(Color(palette.muted)).lineLimit(1).minimumScaleFactor(0.7).frame(width: gutter, alignment: .trailing).offset(y: -8)
                            Color(palette.border).frame(height: 1)
                        }
                        .frame(height: hour, alignment: .top)
                    }
                }
                .contentShape(.rect)
                .onTapGesture { p in add(date(floor((first * 60 + p.y / hour * 60) / 30) * 30)) }
                .accessibilityHidden(true)
                GeometryReader { box in
                    let wide = box.size.width - gutter - 8
                    ForEach(placed) { p in
                        let w = (wide - 4 * CGFloat(p.of - 1)) / CGFloat(p.of), lift = held?.id == p.id
                        Slot(block: p.block, height: max(24, (p.end - p.start) / 60 * hour - 3), lifted: lift, at: lift ? date(p.start + held!.minutes) : nil) { open(p.block) }
                            .frame(width: w, height: max(24, (p.end - p.start) / 60 * hour - 3))
                            .modifier(HoldToMove(on: !p.block.done && (!p.block.event || p.block.mine == true)) { y, ended in
                                let to = min(1440 - (p.end - p.start), max(0, ((p.start + y / hour * 60) / 15).rounded() * 15))
                                if held == nil { UIImpactFeedbackGenerator(style: .medium).impactOccurred() } else if held?.minutes != to - p.start { UISelectionFeedbackGenerator().selectionChanged() }
                                held = (p.id, to - p.start)
                                if ended { Task { if to != p.start { await model.today2.move(p.block, to: date(to)) }; held = nil } }
                            })
                            .offset(x: gutter + 8 + CGFloat(p.column) * (w + 4), y: (p.start - first * 60 + (lift ? held!.minutes : 0)) / 60 * hour + 1)
                            .zIndex(lift ? 1 : 0)
                    }
                    if isToday, clock >= first * 60, clock <= last * 60 {
                        HStack(spacing: 0) { Circle().fill(Color(palette.danger)).frame(width: 9, height: 9); Color(palette.danger).frame(height: 1.5) }
                            .padding(.leading, gutter + 3).offset(y: (clock - first * 60) / 60 * hour - 4.5).allowsHitTesting(false).accessibilityHidden(true)
                    }
                }
                if isToday { Color.clear.frame(width: 1, height: 1).padding(.top, max(0, (clock - first * 60) / 60 * hour)).id("now") }
            }
            .padding(.top, 8)
        }
    }
    private func name(_ h: Int) -> String { Say.clock24 ? String(format: "%02d:00", h) : h == 0 ? "12 AM" : h == 12 ? "Noon" : "\(h % 12) \(h < 12 ? "AM" : "PM")" }

    private struct Slot: View {
        @Environment(AppModel.self) private var model
        @Environment(\.palette) private var palette
        let block: PlanBlock, height: Double, lifted: Bool, at: Date?
        let open: () -> Void
        var body: some View {
            let color = Color(hex: block.color), quiet = block.done || block.skipped == true
            Button(action: open) {
                VStack(alignment: .leading, spacing: 1) {
                    HStack(spacing: 5) {
                        if block.done { Image(systemName: "checkmark").font(.system(size: 10, weight: .bold)).foregroundStyle(color) }
                        Text(block.title).font(.dm(height < 30 ? 12 : 14, .semibold)).lineLimit(height < 62 ? 1 : 2).strikethrough(quiet)
                        if block.pinned == true { Image(systemName: "pin.fill").font(.system(size: 9)).foregroundStyle(Color(palette.secondary)) }
                    }
                    if height >= 44 { Text(at.map(model.clock) ?? "\(block.start.map(model.clock) ?? "") to \(block.end.map(model.clock) ?? "")").font(.dm(12)).foregroundStyle(Color(palette.secondary)).lineLimit(1) }
                }
                .dynamicTypeSize(...DynamicTypeSize.xLarge)
                .padding(.horizontal, 9).padding(.vertical, height < 30 ? 3 : 7).frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                .background { RoundedRectangle(cornerRadius: 9).fill(Color(palette.card)); RoundedRectangle(cornerRadius: 9).fill(block.event ? Color(palette.raised) : color.opacity(0.2)) }
                .overlay { RoundedRectangle(cornerRadius: 9).stroke(block.event ? Color(palette.border) : color.opacity(0.55)) }
                .clipShape(.rect(cornerRadius: 9)).opacity(quiet ? 0.6 : 1)
                .shadow(color: .black.opacity(lifted ? 0.22 : 0), radius: 10, y: 4).scaleEffect(lifted ? 1.02 : 1).contentShape(.rect)
            }
            .buttonStyle(.plain)
            .accessibilityLabel("\(block.title), \(block.start.map(model.clock) ?? "") to \(block.end.map(model.clock) ?? "")\(block.done ? ", done" : "")\(block.skipped == true ? ", not going" : "")\(block.pinned == true ? ", pinned" : "")")
        }
    }
}

/// Hold, then drag. A touch that moves right away still scrolls the page, which needs the system's own recognizer (iOS 18).
/// Before that, the time is changed by opening the block.
private struct HoldToMove: ViewModifier {
    let on: Bool
    let moved: (_ y: Double, _ ended: Bool) -> Void
    func body(content: Content) -> some View {
        if #available(iOS 18, *), on { content.gesture(Hold(moved: moved)) } else { content }
    }
    @available(iOS 18, *) private struct Hold: UIGestureRecognizerRepresentable {
        let moved: (Double, Bool) -> Void
        final class Start { var y = 0.0 }
        func makeCoordinator(converter: CoordinateSpaceConverter) -> Start { Start() }
        func makeUIGestureRecognizer(context: Context) -> UILongPressGestureRecognizer { let g = UILongPressGestureRecognizer(); g.minimumPressDuration = 0.35; return g }
        func handleUIGestureRecognizerAction(_ g: UILongPressGestureRecognizer, context: Context) {
            // Measured on the window: the block itself moves under the finger.
            let y = g.location(in: nil).y
            switch g.state {
            case .began: context.coordinator.y = y; moved(0, false)
            case .changed: moved(y - context.coordinator.y, false)
            case .ended, .cancelled, .failed: moved(g.state == .ended ? y - context.coordinator.y : 0, true)
            default: break
            }
        }
    }
}
