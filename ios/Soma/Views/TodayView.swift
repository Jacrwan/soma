import SomaKit
import SwiftUI

struct TodayView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    @State private var showEarlier = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                DayHeader()
                VStack(alignment: .leading, spacing: 20) {
                    if let words = model.problem { Problem(words: words, action: ("Try again", { Task { await model.load() } })) }
                    if let plan = model.plan, let day = plan.day(model.day) { content(day, isToday: day.date == plan.today, plan: plan) }
                    else if model.problem == nil { Waiting() }
                }
                .padding(.horizontal, 16).padding(.vertical, 20)
            }
        }
        .background(Color(palette.background).ignoresSafeArea())
        // The clock and battery always sit on the header's color, scrolled or not.
        .safeAreaInset(edge: .top, spacing: 0) { Color(palette.header).frame(height: 0).background(Color(palette.header), ignoresSafeAreaEdges: .top) }
        .refreshable { await model.load() }
        .scrollIndicators(.hidden)
    }

    @ViewBuilder private func content(_ day: PlanDay, isToday: Bool, plan: Plan) -> some View {
        TimelineView(.everyMinute) { context in
            let now = context.date, next = isToday ? day.next(at: now) : nil
            // As on the website: what's behind you folds away, whether or not it got done.
            let earlier = isToday ? day.blocks.filter { $0.id != next?.id && ($0.done || ($0.end ?? .distantFuture) <= now) } : []
            let rest = day.blocks.filter { b in !earlier.contains { $0.id == b.id } }
            VStack(alignment: .leading, spacing: 20) {
                if !day.work.isEmpty { DayBar(day: day, ahead: !isToday) }
                if plan.calendarFailed { Problem(words: "Your calendar couldn’t be read, so classes may be missing.") }
                VStack(alignment: .leading, spacing: 0) {
                    if !earlier.isEmpty {
                        Earlier(blocks: earlier, open: $showEarlier)
                        if showEarlier { ForEach(earlier) { PlanRow(block: $0, isNext: false, now: now) }; Divider().overlay(Color(palette.border)) }
                    }
                    ForEach(rest) { PlanRow(block: $0, isNext: $0.id == next?.id, now: now) }
                    if day.blocks.isEmpty || (rest.isEmpty && isToday) { Empty(day: day, isToday: isToday) }
                }
                .background(Color(palette.card), in: .rect(cornerRadius: 16))
                .clipShape(.rect(cornerRadius: 16))
                .overlay(RoundedRectangle(cornerRadius: 16).stroke(Color(palette.border)))
            }
        }
    }
}

private struct DayHeader: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("soma").font(.dm(20, .semibold)).tracking(-0.8).accessibilityHidden(true)
            Text(title).font(.dm(28, .semibold, relativeTo: .largeTitle)).tracking(-0.5).accessibilityAddTraits(.isHeader)
            HStack(spacing: 4) { ForEach(model.plan?.days ?? []) { DayButton(day: $0, isToday: $0.date == model.plan?.today) } }.padding(.horizontal, -4)
        }
        .foregroundStyle(Color(palette.headerText))
        .padding(.horizontal, 20).padding(.top, 6).padding(.bottom, 16)
        .frame(maxWidth: .infinity, alignment: .leading)
        // Taller than it needs to be, upwards, so its color carries on when the page is pulled down.
        .background(alignment: .bottom) { Color(palette.header).frame(height: 1200) }
    }
    private var title: String {
        let date = Moment.noon(of: model.day) ?? Date()
        return date.formatted(.dateTime.weekday(.wide).month(.wide).day())
    }
}

private struct DayButton: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    let day: PlanDay, isToday: Bool

    var body: some View {
        let date = Moment.noon(of: day.date) ?? Date(), picked = model.day == day.date, left = day.work.filter { !$0.done }.count
        Button { withAnimation(.snappy(duration: 0.2)) { model.day = day.date } } label: {
            VStack(spacing: 3) {
                Text(isToday ? "Today" : date.formatted(.dateTime.weekday(.abbreviated))).font(.dm(11, .medium)).foregroundStyle(Color(picked ? palette.headerText : palette.headerSecondary)).lineLimit(1).minimumScaleFactor(0.8)
                Text(date.formatted(.dateTime.day())).font(.dm(18, .semibold))
                Circle().fill(Color(left > 0 ? palette.headerSecondary : palette.header).opacity(left > 0 ? 1 : 0)).frame(width: 4, height: 4)
            }
            .frame(maxWidth: .infinity).padding(.vertical, 8)
            .background(Color(palette.headerPick).opacity(picked ? 1 : 0), in: .rect(cornerRadius: 10)).contentShape(.rect)
        }
        .buttonStyle(.plain).dynamicTypeSize(...DynamicTypeSize.xxLarge)
        .accessibilityLabel("\(isToday ? "Today, " : "")\(date.formatted(.dateTime.weekday(.wide).month(.wide).day())), \(left) to do")
        .accessibilityAddTraits(picked ? [.isSelected] : [])
    }
}

/// How much of the day is studied, by course: a line, not a chart.
private struct DayBar: View {
    @Environment(\.palette) private var palette
    let day: PlanDay, ahead: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            let words = ahead ? (Length.short(minutes: day.plannedMinutes), " planned") : (Length.short(minutes: day.studiedSeconds / 60), " studied of \(Length.short(minutes: day.plannedMinutes)) planned")
            (Text(words.0).fontWeight(.semibold) + Text(words.1).foregroundStyle(Color(palette.secondary))).font(.dm(15))
            GeometryReader { box in
                HStack(spacing: 3) {
                    let width = box.size.width - 3 * CGFloat(max(0, day.bars.count - 1))
                    ForEach(day.bars, id: \.subject) { bar in
                        let w = max(4, width * bar.share)
                        Capsule().fill(Color(hex: bar.color).opacity(0.22)).frame(width: w)
                            .overlay(alignment: .leading) { Capsule().fill(Color(hex: bar.color)).frame(width: w * bar.fill) }
                    }
                }
            }
            .frame(height: 6).accessibilityHidden(true)
        }
        .padding(.horizontal, 4)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(ahead ? "\(Length.spoken(minutes: day.plannedMinutes)) planned" : "\(Length.spoken(minutes: day.studiedSeconds / 60)) studied of \(Length.spoken(minutes: day.plannedMinutes)) planned")
    }
}

private struct Earlier: View {
    @Environment(\.palette) private var palette
    let blocks: [PlanBlock]
    @Binding var open: Bool

    var body: some View {
        let work = blocks.filter { !$0.event }, done = work.filter(\.done).count, left = work.count - done
        let words = work.isEmpty ? "\(blocks.count) class\(blocks.count == 1 ? "" : "es") or events" : [done > 0 ? "\(done) done" : nil, left > 0 ? "\(left) not finished" : nil].compactMap { $0 }.joined(separator: ", ")
        Button { withAnimation(.snappy(duration: 0.25)) { open.toggle() } } label: {
            HStack(spacing: 8) {
                Image(systemName: "chevron.right").font(.system(size: 12, weight: .semibold)).rotationEffect(.degrees(open ? 90 : 0))
                Text("Earlier: \(words)").font(.dm(14)); Spacer(minLength: 0)
            }
            .foregroundStyle(Color(palette.secondary)).padding(.horizontal, 16).frame(minHeight: 48).contentShape(.rect)
        }
        .buttonStyle(.plain).accessibilityValue(open ? "Open" : "Closed")
        Divider().overlay(Color(palette.border))
    }
}

struct PlanRow: View {
    @Environment(AppModel.self) private var model
    @Environment(FocusTimer.self) private var timer
    @Environment(\.palette) private var palette
    @Environment(\.dynamicTypeSize) private var size
    let block: PlanBlock, isNext: Bool, now: Date

    private var running: Bool { timer.session.map { $0.task == block.task && $0.course.id == block.subjectId } ?? false }

    var body: some View {
        HStack(alignment: .top, spacing: 4) {
            if block.event { Capsule().fill(Color(palette.border)).frame(width: 3).padding(.vertical, 14).frame(width: 44) } else { mark }
            VStack(alignment: .leading, spacing: 2) {
                Text(when).font(.dm(12, isNext ? .semibold : .regular)).foregroundStyle(Color(isNext ? palette.accent : palette.muted))
                Text(block.title).font(.dm(16, block.event ? .regular : .medium)).foregroundStyle(Color(block.event || block.done ? palette.secondary : palette.text))
                    .strikethrough(block.done, color: Color(palette.muted)).fixedSize(horizontal: false, vertical: true)
                if !detail.isEmpty { Text(detail).font(.dm(13)).foregroundStyle(Color(palette.secondary)).lineLimit(size.isAccessibilitySize ? nil : 1) }
            }
            .padding(.vertical, 12).frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityElement(children: .combine)
            if canFocus { focus }
        }
        .padding(.leading, 4).padding(.trailing, 8)
        .background(Color(palette.now).opacity(isNext ? 1 : 0))
    }

    private var mark: some View {
        Button { Task { await model.check(block, done: !block.done) } } label: {
            ZStack {
                Circle().strokeBorder(Color(hex: block.color), lineWidth: 2)
                if block.done { Circle().fill(Color(hex: block.color)); Image(systemName: "checkmark").font(.system(size: 11, weight: .bold)).foregroundStyle(.white) }
            }
            .frame(width: 22, height: 22).frame(width: 44, height: 48).contentShape(.rect)
        }
        .buttonStyle(.plain).disabled(!block.canCheck)
        .accessibilityLabel(block.done ? "Done: \(block.title)" : "Mark \(block.title) done").accessibilityAddTraits(block.done ? [.isSelected] : [])
    }

    private var canFocus: Bool { !block.event && !block.done && block.subjectId != nil && (Moment.day(now) == block.day) }
    private var focus: some View {
        Button {
            if running { model.tab = .focus; return }
            guard timer.session == nil, let id = block.subjectId else { model.tab = .focus; return }
            let course = model.plan?.courses.first { $0.id == id } ?? Course(id: id, name: block.subject, color: block.color ?? "#42a5f5")
            model.tab = .focus
            Task { await timer.start(course, task: block.task) }
        } label: {
            Image(systemName: running ? "timer" : "play.fill").font(.system(size: 14, weight: .semibold))
                .foregroundStyle(Color(isNext || running ? palette.onFill : palette.text))
                .frame(width: 36, height: 36)
                .background { if isNext || running { Circle().fill(Color(palette.fill)) } else { Circle().strokeBorder(Color(palette.border)) } }
                .frame(width: 44, height: 44).contentShape(.rect)
        }
        .buttonStyle(.plain).padding(.top, 10)
        .accessibilityLabel(running ? "Open the timer for \(block.title)" : "Start focus: \(block.title)")
    }

    private var when: String {
        guard let start = block.start else { return isNext ? "Next, any time" : "Any time" }
        if isNext { return start <= now ? "Now, until \(block.end.map(model.clock) ?? "")" : "Next, \(model.clock(start))" }
        return model.clock(start)
    }
    private var detail: String {
        [block.detail.isEmpty ? nil : block.detail, block.minutes > 0 ? Length.short(minutes: block.minutes) : nil,
         !block.done && block.studiedSeconds >= 60 ? "\(Length.short(minutes: block.studiedSeconds / 60)) studied" : nil].compactMap { $0 }.joined(separator: " · ")
    }
}

private struct Empty: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    let day: PlanDay, isToday: Bool
    var body: some View {
        let finished = isToday && !day.work.isEmpty && day.work.allSatisfy(\.done)
        VStack(alignment: .leading, spacing: 4) {
            Text(finished ? "That’s everything for today." : day.blocks.isEmpty ? "Nothing planned." : "Nothing left on today’s plan.").font(.dm(16, .medium))
            Text(finished ? "\(Length.short(minutes: day.studiedSeconds / 60)) studied. Enjoy the rest of it." : "Add work on somastudy.app and it shows up here.").font(.dm(14)).foregroundStyle(Color(palette.secondary))
        }
        .padding(16).frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// The shape of the plan while it loads, held still.
private struct Waiting: View {
    @Environment(\.palette) private var palette
    var body: some View {
        VStack(alignment: .leading, spacing: 22) {
            ForEach([0.62, 0.48, 0.7, 0.4], id: \.self) { w in
                HStack(spacing: 14) {
                    Circle().fill(Color(palette.raised)).frame(width: 22, height: 22)
                    VStack(alignment: .leading, spacing: 8) {
                        RoundedRectangle(cornerRadius: 4).fill(Color(palette.raised)).frame(width: 240 * w, height: 13)
                        RoundedRectangle(cornerRadius: 4).fill(Color(palette.raised)).frame(width: 110, height: 10)
                    }
                }
            }
        }
        .padding(16).frame(maxWidth: .infinity, alignment: .leading).background(Color(palette.card), in: .rect(cornerRadius: 16))
        .accessibilityElement(children: .ignore).accessibilityLabel("Loading your plan")
    }
}
