import SomaKit
import SwiftUI

/// Your school against its rival: who's ahead, by how much, what you added, week by week.
struct RacePage: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    @State private var whole = false
    @State private var counts = false
    let go: (TogetherView.Where) -> Void

    var body: some View {
        let together = model.together
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                ShelfView(shelf: together.race, loading: "Loading the race", closed: "The race hasn’t opened yet.", again: { await together.loadPage() }) { r in
                    board(r)
                    mapCard
                    if r.weeks.count > 0 { weeks(r) }
                    rules(r)
                }
            }
            .padding(.horizontal, 16).padding(.vertical, 18)
        }
        .refreshable { await together.loadPage() }
    }

    @ViewBuilder private func board(_ r: Race) -> some View {
        let p = whole ? r.whole : r.week ?? r.whole
        VStack(alignment: .leading, spacing: 18) {
            HStack(alignment: .firstTextBaseline) {
                VStack(alignment: .leading, spacing: 4) {
                    Text(p.heading).font(.dm(26, .semibold, relativeTo: .title)).tracking(-0.6).fixedSize(horizontal: false, vertical: true).accessibilityAddTraits(.isHeader)
                    Text(p.under).font(.dm(14)).foregroundStyle(Color(palette.secondary))
                }
                Spacer(minLength: 0)
                if r.week != nil {
                    // As wide as its longer word either way: iOS keeps the old width while the menu closes, and cut "Season" off.
                    Menu { Picker("Show", selection: $whole.animation(.snappy)) { Text("This week").tag(false); Text(r.season).tag(true) } } label: { HStack(spacing: 4) { Text("Season").hidden().overlay(alignment: .trailing) { Text(whole ? "Season" : "Week") }; Image(systemName: "chevron.up.chevron.down").font(.system(size: 10, weight: .semibold)) }.font(.dm(14, .semibold)).foregroundStyle(Color(palette.accent)).frame(minHeight: 44).contentShape(.rect) }
                        .accessibilityLabel("Showing \(whole ? "the season" : "this week")")
                }
            }
            Tug(schools: r.schools, score: p.score, share: p.leftShare)
            mine(r, p)
        }
        .padding(18).modifier(Surface())
    }

    @ViewBuilder private func mine(_ r: Race, _ p: Race.Part) -> some View {
        Color(palette.border).frame(height: 1).accessibilityHidden(true)
        switch r.mine {
        case .in:
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(p.minutes == 0 ? "You haven’t added time yet" : "You added \(Length.short(minutes: p.minutes))").font(.dm(16, .semibold)).monospacedDigit().contentTransition(.numericText()).animation(.snappy(duration: 0.6), value: p.minutes)
                    Text(p.minutes == 0 ? "Start the timer and it counts for \(r.schools[0].name)." : p.share >= 0.1 ? "\(p.share.formatted(.number.precision(.fractionLength(p.share < 10 ? 1 : 0))))% of \(r.schools[0].name)’s hours" : "It counts for \(r.schools[0].name).").font(.dm(13)).foregroundStyle(Color(palette.secondary))
                }
                Spacer(minLength: 0)
                if r.counts { Button("Study") { if model.timer.session != nil { model.openTimer() } else { model.tab = .today } }.buttonStyle(SolidButton(small: true)).accessibilityHint("Opens today’s plan") }
            }
        case .soon: Text("\(r.school ?? "Your school") isn’t in the race yet. The schools with the most people get added first.").font(.dm(15)).foregroundStyle(Color(palette.secondary))
        case .none:
            VStack(alignment: .leading, spacing: 10) {
                Text("Join with your school email, and the time you study counts for your school.").font(.dm(15)).foregroundStyle(Color(palette.secondary))
                Button("Join your school’s team") { go(.team) }.buttonStyle(SolidButton())
            }
        }
        if let note = r.waiting.first { Text(note).font(.dm(13)).foregroundStyle(Color(palette.muted)) }
    }

    private var mapCard: some View {
        Button { go(.map) } label: {
            HStack(spacing: 14) {
                Image(systemName: "map").font(.system(size: 20, weight: .medium)).foregroundStyle(Color(palette.accent)).frame(width: 28)
                VStack(alignment: .leading, spacing: 2) { Text("The map").font(.dm(16, .medium)); Text("Every hour takes a piece of land").font(.dm(13)).foregroundStyle(Color(palette.secondary)) }
                Spacer(minLength: 0); Chevron()
            }
            .padding(.horizontal, 16).frame(minHeight: 64).contentShape(.rect)
        }
        .buttonStyle(RowPress()).modifier(Surface())
    }

    private func weeks(_ r: Race) -> some View {
        let most = Double(max(1, r.weeks.compactMap { $0.gap.map(abs) }.max() ?? 1))
        return Group2(title: "Week by week", side: { Text("\(r.won[0]) to \(r.won[1]) in weeks won").font(.dm(13)).monospacedDigit().foregroundStyle(Color(palette.secondary)) }) {
            VStack(spacing: 2) {
                ForEach(Array(r.weeks.enumerated().reversed()), id: \.offset) { _, w in
                    HStack(spacing: 10) {
                        Text(w.name).font(.dm(14)).foregroundStyle(Color(palette.secondary)).frame(width: 62, alignment: .leading)
                        Lead(gap: w.gap.map { Double($0) / most }, schools: r.schools, faded: w.live)
                        Text(w.live ? "\(w.words)" : w.words).font(.dm(13, .medium)).monospacedDigit().frame(width: 112, alignment: .trailing).lineLimit(1).minimumScaleFactor(0.8)
                    }
                    .frame(minHeight: 36).accessibilityElement(children: .ignore).accessibilityLabel("\(w.name): \(w.words)\(w.live ? ", so far" : "")")
                }
            }
            .padding(.horizontal, 16).padding(.vertical, 10)
        }
    }

    private func rules(_ r: Race) -> some View {
        VStack(alignment: .leading, spacing: 24) {
            Group2 {
                Button { withAnimation(.snappy(duration: 0.25)) { counts.toggle() } } label: { Row(title: "What counts", lead: { EmptyView() }, tail: { Image(systemName: "chevron.down").font(.system(size: 13, weight: .semibold)).foregroundStyle(Color(palette.muted)).rotationEffect(.degrees(counts ? 180 : 0)) }) }.buttonStyle(RowPress()).accessibilityValue(counts ? "Open" : "Closed")
                if counts {
                    VStack(alignment: .leading, spacing: 12) {
                        Points(["Time on Soma’s timer, once you stop it. Time you type in yourself doesn’t count here.", "Up to 4 hours in one session and 10 hours in one day, so a timer left on can’t win a week.", "Days when both schools are in session, starting when you join your team.", "Other people see each school’s total, never your own time."])
                        Text("When each school is in session").font(.dm(14, .semibold)).padding(.top, 4)
                        ForEach(r.schools) { s in VStack(alignment: .leading, spacing: 2) { Text(s.name).font(.dm(14, .medium)); ForEach(s.terms, id: \.self) { Text($0).font(.dm(14)).foregroundStyle(Color(palette.secondary)) } } }
                        Text("Both at once: \(r.starts) to \(r.ends), without the breaks. A new week starts Monday at midnight, Pacific time.").font(.dm(14)).foregroundStyle(Color(palette.secondary))
                    }
                    .padding(.horizontal, 16).padding(.bottom, 16).frame(maxWidth: .infinity, alignment: .leading)
                }
            }
            if !r.others.isEmpty {
                Group2("Next to join", note: "The schools with the most people get added first.") {
                    ForEach(r.others, id: \.name) { o in if o.name != r.others.first?.name { Line() }; HStack { Text(o.name).font(.dm(16)); Spacer(); Text("\(o.people.formatted()) \(o.people == 1 ? "person" : "people")").font(.dm(14)).monospacedDigit().foregroundStyle(Color(palette.secondary)) }.padding(.horizontal, 16).frame(minHeight: 50) }
                }
            }
        }
    }
}

/// A few short points, one under the other.
struct Points: View {
    @Environment(\.palette) private var palette
    let points: [String]
    init(_ points: [String]) { self.points = points }
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            ForEach(points, id: \.self) { p in HStack(alignment: .firstTextBaseline, spacing: 10) { Circle().fill(Color(palette.accent)).frame(width: 5, height: 5).offset(y: -3).accessibilityHidden(true); Text(p).font(.dm(14)).foregroundStyle(Color(palette.secondary)).fixedSize(horizontal: false, vertical: true) } }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// Both schools pulling on one bar.
struct Tug: View {
    @Environment(\.palette) private var palette
    @Environment(\.colorScheme) private var scheme
    @Environment(\.accessibilityReduceMotion) private var still
    @State private var out = false
    let schools: [Race.School], score: [Int]?, share: Double
    var body: some View {
        let dark = scheme == .dark
        VStack(spacing: 8) {
            HStack(alignment: .firstTextBaseline) {
                ForEach(Array(schools.enumerated()), id: \.offset) { i, s in
                    VStack(alignment: i == 0 ? .leading : .trailing, spacing: 0) {
                        Text(score.map { $0[i].formatted() } ?? "–").font(.dm(34, .semibold, relativeTo: .largeTitle)).monospacedDigit().tracking(-1).contentTransition(still ? .identity : .numericText())
                        Text(s.name).font(.dm(14, .semibold)).foregroundStyle(Color(s.tint.ink(dark: dark)))
                    }
                    if i == 0 { Spacer() }
                }
            }
            GeometryReader { box in
                let at = out || still ? min(0.94, max(0.06, share)) : 0.5
                HStack(spacing: 3) {
                    UnevenRoundedRectangle(topLeadingRadius: 8, bottomLeadingRadius: 8, bottomTrailingRadius: 2, topTrailingRadius: 2).fill(Color(schools[0].tint.fill(dark: dark))).frame(width: (box.size.width - 3) * at)
                    UnevenRoundedRectangle(topLeadingRadius: 2, bottomLeadingRadius: 2, bottomTrailingRadius: 8, topTrailingRadius: 8).fill(Color(schools[1].tint.fill(dark: dark)))
                }
                .overlay { Rectangle().fill(Color(palette.text)).frame(width: 2, height: 30).position(x: box.size.width / 2, y: 11) }
            }
            .frame(height: 22).padding(.vertical, 4)
            Text("Hours studied. The line is even.").font(.dm(12)).foregroundStyle(Color(palette.muted)).frame(maxWidth: .infinity)
        }
        .accessibilityElement(children: .ignore).accessibilityLabel(score.map { "\(schools[0].name) \($0[0]) hours, \(schools[1].name) \($0[1]) hours" } ?? "No hours yet")
        .onAppear { withAnimation(.easeOut(duration: 0.7)) { out = true } }
        // From the total that was here to the new one, never up from zero.
        .animation(still ? nil : .snappy(duration: 0.6), value: score).animation(.easeOut(duration: 0.4), value: share)
    }
}

/// One week's lead, to the side of whoever had it.
private struct Lead: View {
    @Environment(\.palette) private var palette
    @Environment(\.colorScheme) private var scheme
    let gap: Double?, schools: [Race.School], faded: Bool
    var body: some View {
        GeometryReader { box in
            let half = box.size.width / 2
            ZStack(alignment: .leading) {
                Capsule().fill(Color(palette.raised)).frame(height: 4)
                if let gap, gap != 0 {
                    let w = max(5, half * abs(gap))
                    Capsule().fill(Color(schools[gap > 0 ? 0 : 1].tint.fill(dark: scheme == .dark))).opacity(faded ? 0.5 : 1).frame(width: w, height: 12).offset(x: gap > 0 ? half - w : half)
                }
                Rectangle().fill(Color(palette.secondary)).frame(width: 1.5, height: 18).offset(x: half - 0.75)
            }
            .frame(maxHeight: .infinity)
        }
        .frame(height: 24)
    }
}
