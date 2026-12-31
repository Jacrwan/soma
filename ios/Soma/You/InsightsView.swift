import Charts
import SomaKit
import SwiftUI

/// Where the hours went: the week, the courses, the month, the time of day, and how close their own estimates are.
struct InsightsView: View {
    @Environment(AppModel.self) private var model
    @Environment(FocusTimer.self) private var timer
    @Environment(\.palette) private var palette
    @State private var data: Insights?
    @State private var week = 0
    @State private var month = 0
    @State private var problem: String?
    @State private var picked: String?
    @State private var pickedDay: Int?
    @State private var read = Date.distantPast

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 28) {
                if let problem { Problem(words: problem, action: ("Try again", { Task { await load(fresh: true) } })) }
                if let d = data {
                    Group { if d.any { weekPart(d); if !d.courses.isEmpty { coursePart(d) }; monthPart(d); if d.hours.contains(where: { $0 > 0 }) { hourPart(d) }; if !d.guesses.isEmpty { guessPart(d) } }
                    else { Nothing(icon: "chart.bar", title: "Nothing to show yet", words: "Start the timer on something you planned. Your hours, your best times and your courses show up here.", action: ("Open today", { model.tab = .today })) } }.transition(.arrive)
                } else if problem == nil { WaitingRows(words: "Loading your insights", rows: 6).transition(.opacity) }
            }
            .padding(.horizontal, 16).padding(.vertical, 18)
        }
        .background(Color(palette.background).ignoresSafeArea())
        .tabTop("Insights")
        .refreshable { await load(fresh: true) }
        // Read again after a session ends, and when they come back to it a while later.
        .task(id: "\(week) \(month) \(timer.saving) \(model.tab == .insights)") { if model.tab == .insights { await load(fresh: data == nil || stale) } }
        .onChange(of: timer.saving) { read = .distantPast }
    }
    private var stale: Bool { Date().timeIntervalSince(read) > 120 }
    private func load(fresh: Bool) async {
        do { let next: Insights = try await model.core.ask("insights", week, month, fresh); withAnimation(.snappy(duration: 0.3)) { data = next }; problem = nil; if fresh { read = Date() } }
        catch is CancellationError {} catch { problem = DayModel.words(error) }
    }

    // MARK: The week

    private func weekPart(_ d: Insights) -> some View {
        // Seven days up to today, then the seven before those: the website's week.
        let shown = d.week.first { $0.day == picked }, ends = [d.week.first, d.week.last].compactMap { $0.flatMap { Moment.noon(of: $0.day) } }
        return VStack(alignment: .leading, spacing: 14) {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(week == 0 || ends.count < 2 ? "Last 7 days" : "\(ends[0].formatted(.dateTime.month(.abbreviated).day())) to \(ends[1].formatted(.dateTime.month(.abbreviated).day()))").font(.dm(14, .medium)).foregroundStyle(Color(palette.secondary))
                    Text(Length.short(minutes: shown?.minutes ?? d.total)).font(.dm(34, .semibold, relativeTo: .largeTitle)).tracking(-0.8).monospacedDigit().contentTransition(.numericText())
                    Text(shown.map { "on \(full($0.day))" } ?? "\(Length.short(minutes: d.total / 7)) a day").font(.dm(15)).foregroundStyle(Color(palette.secondary))
                }
                .accessibilityElement(children: .combine)
                Spacer()
                step(back: { week -= 1; picked = nil }, on: week < 0) { week += 1; picked = nil }
            }
            Chart(d.week, id: \.day) { x in
                BarMark(x: .value("Day", x.day), y: .value("Hours", Double(x.minutes) / 60), width: .ratio(0.62)).cornerRadius(5)
                    .foregroundStyle(Color(palette.fill).opacity(picked == nil || picked == x.day ? 1 : 0.35))
                    .accessibilityLabel(full(x.day)).accessibilityValue(Length.spoken(minutes: x.minutes))
            }
            .chartXSelection(value: $picked)
            .chartXAxis { AxisMarks { v in AxisValueLabel { if let s = v.as(String.self) { Text((Moment.noon(of: s) ?? Date()).formatted(.dateTime.weekday(.abbreviated))).font(.dm(12)).foregroundStyle(Color(palette.secondary)) } } } }
            .chartYAxis { AxisMarks(position: .trailing, values: .automatic(desiredCount: 3)) { v in AxisGridLine().foregroundStyle(Color(palette.border)); AxisValueLabel { if let h = v.as(Double.self) { Text("\(h.formatted(.number.precision(.fractionLength(0...1))))h").font(.dm(12)).foregroundStyle(Color(palette.muted)) } } } }
            .frame(height: 170)
            if d.streak > 0 {
                HStack(spacing: 8) {
                    Image(systemName: "flame.fill").foregroundStyle(Color(palette.accent)).accessibilityHidden(true)
                    Text("\(d.streak) day\(d.streak == 1 ? "" : "s") in a row").font(.dm(15, .semibold))
                    if d.atRisk { Text("Study today to keep it").font(.dm(14)).foregroundStyle(Color(palette.secondary)) }
                }
                .accessibilityElement(children: .combine)
            }
        }
        .padding(.horizontal, 4)
    }
    private func full(_ day: String) -> String { (Moment.noon(of: day) ?? Date()).formatted(.dateTime.weekday(.wide).month(.abbreviated).day()) }
    private func step(back: @escaping () -> Void, on: Bool, ahead: @escaping () -> Void) -> some View {
        HStack(spacing: 0) {
            Button(action: back) { Image(systemName: "chevron.left").frame(width: 44, height: 44).contentShape(.rect) }.accessibilityLabel("Earlier")
            Button(action: ahead) { Image(systemName: "chevron.right").frame(width: 44, height: 44).contentShape(.rect) }.disabled(!on).opacity(on ? 1 : 0.3).accessibilityLabel("Later")
        }
        .font(.system(size: 15, weight: .semibold)).foregroundStyle(Color(palette.accent)).buttonStyle(.plain)
    }

    // MARK: Courses

    private func coursePart(_ d: Insights) -> some View {
        let most = Double(d.courses.map(\.minutes).max() ?? 1), total = max(1, d.courses.reduce(0) { $0 + $1.minutes })
        return Group2("By course") {
            VStack(spacing: 16) {
                ForEach(d.courses, id: \.name) { c in
                    VStack(spacing: 7) {
                        HStack(alignment: .firstTextBaseline) { Text(c.name).font(.dm(15)).lineLimit(1); Spacer(minLength: 10); Text(Length.short(minutes: c.minutes)).font(.dm(15, .semibold)).monospacedDigit() }
                        Meter(share: Double(c.minutes) / most, color: Color(hex: c.color))
                    }
                    .accessibilityElement(children: .ignore).accessibilityLabel("\(c.name), \(Length.spoken(minutes: c.minutes)), \(c.minutes * 100 / total) percent")
                }
            }
            .padding(16)
        }
    }

    // MARK: The month

    private struct Square: Identifiable { let at: Int; var id: String { "day\(at)" } }

    private func monthPart(_ d: Insights) -> some View {
        let first = Moment.noon(of: d.month) ?? Date(), lead = (Calendar.current.component(.weekday, from: first) + 5) % 7, today = Moment.day(Date()), total = Int(d.days.reduce(0, +))
        return VStack(alignment: .leading, spacing: 10) {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text(first.formatted(.dateTime.month(.wide).year())).font(.dm(16, .semibold)).accessibilityAddTraits(.isHeader)
                    Text(pickedDay.map { "\(first.formatted(.dateTime.month(.abbreviated))) \($0): \(Length.short(minutes: Int(d.days[$0 - 1])))" } ?? "\(Length.short(minutes: total)) in all").font(.dm(14)).monospacedDigit().foregroundStyle(Color(palette.secondary))
                }
                Spacer()
                step(back: { month -= 1; pickedDay = nil }, on: month < 0) { month += 1; pickedDay = nil }
            }
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 5), count: 7), spacing: 5) {
                ForEach(["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"], id: \.self) { n in Text(n).font(.system(size: 11, weight: .medium)).foregroundStyle(Color(palette.muted)).accessibilityHidden(true) }
                ForEach(Array(repeating: 0, count: lead).indices.map { "lead\($0)" }, id: \.self) { _ in Color.clear.frame(height: 40).accessibilityHidden(true) }
                ForEach(d.days.indices.map { Square(at: $0) }) { square in
                    let i = square.at
                    let level = Insights.level(d.days[i]), isToday = d.month.prefix(8) + String(format: "%02d", i + 1) == today
                    Button { withAnimation(.snappy(duration: 0.15)) { pickedDay = pickedDay == i + 1 ? nil : i + 1 } } label: {
                        Text("\(i + 1)").font(.system(size: 13, weight: pickedDay == i + 1 ? .bold : .medium)).foregroundStyle(level >= 3 ? Color(palette.onFill) : Color(level == 0 ? palette.muted : palette.text))
                            .frame(maxWidth: .infinity, minHeight: 40)
                            .background { RoundedRectangle(cornerRadius: 9).fill(level == 0 ? Color(palette.raised).opacity(0.6) : Color(palette.fill).opacity([0, 0.2, 0.42, 0.68, 0.86, 1][level])) }
                            .overlay { if pickedDay == i + 1 { RoundedRectangle(cornerRadius: 9).stroke(Color(palette.text), lineWidth: 2) } else if isToday { RoundedRectangle(cornerRadius: 9).stroke(Color(palette.accent), lineWidth: 1.5) } }
                            .contentShape(.rect)
                    }
                    .buttonStyle(.plain).accessibilityLabel("\(first.formatted(.dateTime.month(.wide))) \(i + 1), \(Length.spoken(minutes: Int(d.days[i])))")
                }
            }
        }
        .padding(.horizontal, 4)
    }

    // MARK: Time of day

    private func hourPart(_ d: Insights) -> some View {
        // The three hours in a row they do most in, wrapping past midnight.
        let run = { (a: Int) -> Double in d.hours[a] + d.hours[(a + 1) % 24] + d.hours[(a + 2) % 24] }
        let best = (0..<24).max { run($0) < run($1) } ?? 0
        let inside: Set<Int> = [best, (best + 1) % 24, (best + 2) % 24], day = Date()
        let name = { (h: Int) -> String in Say.clock(Calendar.current.date(bySettingHour: h % 24, minute: 0, second: 0, of: day) ?? day).replacingOccurrences(of: Say.clock24 ? " " : ":00", with: "") }
        return VStack(alignment: .leading, spacing: 10) {
            VStack(alignment: .leading, spacing: 2) {
                Text("When you study").font(.dm(16, .semibold)).accessibilityAddTraits(.isHeader)
                Text("Most often between \(name(best)) and \(name(best + 3)).").font(.dm(14)).foregroundStyle(Color(palette.secondary))
            }
            Chart(0..<24, id: \.self) { h in
                BarMark(x: .value("Hour", h), y: .value("Minutes", d.hours[h]), width: .fixed(9)).cornerRadius(3).foregroundStyle(Color(palette.fill).opacity(inside.contains(h) ? 1 : 0.35))
                    .accessibilityLabel(name(h)).accessibilityValue(Length.spoken(minutes: Int(d.hours[h])))
            }
            .chartXScale(domain: -0.5...23.5).chartYAxis(.hidden)
            .chartXAxis { AxisMarks(values: [6, 12, 18]) { v in AxisValueLabel(anchor: .top) { if let h = v.as(Int.self) { Text(Say.clock24 ? "\(h):00" : ["6 AM", "Noon", "6 PM"][h / 6 - 1]).font(.dm(12)).foregroundStyle(Color(palette.muted)) } } } }
            .frame(height: 110)
        }
        .padding(.horizontal, 4)
    }

    // MARK: Estimates

    private func guessPart(_ d: Insights) -> some View {
        Group2("Plan against real time", note: "Soma uses this to plan how long your work really takes.") {
            ForEach(d.guesses.prefix(6), id: \.name) { g in
                if g.name != d.guesses.first?.name { Line(inset: 38) }
                let off = Int(g.off.rounded())
                Row(title: g.name, detail: "\(g.tasks) finished task\(g.tasks == 1 ? "" : "s")\(g.sitting >= 1 ? ", \(Length.short(minutes: Int(g.sitting))) a sitting" : "")") { Dot(color: g.color) } tail: {
                    Text(abs(off) < 3 ? "On time" : "\(Length.short(minutes: abs(off))) \(off > 0 ? "over" : "under")").font(.dm(14, .semibold)).foregroundStyle(Color(abs(off) < 3 ? palette.success : palette.text))
                }
                .accessibilityElement(children: .combine)
            }
        }
    }
}
