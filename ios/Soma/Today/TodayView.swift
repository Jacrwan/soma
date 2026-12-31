import SomaKit
import SwiftUI

/// The day: what's next, what's left, what Soma moved, and everything small that belongs to today.
struct TodayView: View {
    @Environment(AppModel.self) private var model
    @Environment(FocusTimer.self) private var timer
    @Environment(\.palette) private var palette
    @AppStorage("todayTimeline") private var timeline = false
    @State private var showEarlier = false
    @State private var sheet: Sheet?

    enum Sheet: Identifiable {
        case block(PlanBlock), new(event: Bool, at: Date?), task(String), moves, habits
        var id: String { switch self { case .block(let b): "b\(b.id)\(b.day)"; case .new(let e, _): "n\(e)"; case .task(let t): "t\(t)"; case .moves: "m"; case .habits: "h" } }
    }

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    if let done = timer.finished { Finished(done: done).id("finished").transition(.opacity) }
                    if let words = timer.problem, timer.session == nil { Problem(words: words) }
                    if let words = model.problem { Problem(words: words, action: ("Try again", { Task { await model.load() } })) }
                    if let words = model.today2.problem { Problem(words: words, action: ("Close", { model.today2.problem = nil })) }
                    if let plan = model.plan, let day = plan.day(model.day) { content(day, plan) }
                    else if model.problem == nil { WaitingRows(words: "Loading your plan") }
                }
                .padding(.horizontal, 16).padding(.vertical, 18)
            }
            .animation(.easeOut(duration: 0.25), value: timer.finished)
            .onChange(of: timer.finished) { if timer.finished != nil { proxy.scrollTo("finished", anchor: .bottom) } }
            .onChange(of: timeline) { if timeline, model.day == model.plan?.today { Task { try? await Task.sleep(for: .milliseconds(60)); withAnimation(.snappy) { proxy.scrollTo("now", anchor: .center) } } } }
        }
        .background(Color(palette.background).ignoresSafeArea())
        .tabTop(title) {
            TopButton(name: timeline ? "Show as a list" : "Show by the hour", icon: timeline ? "list.bullet" : "calendar.day.timeline.left") { withAnimation(.snappy(duration: 0.25)) { timeline.toggle() } }
            Menu {
                Button { sheet = .task("") } label: { Label("Task", systemImage: "checkmark.circle"); Text("Soma finds time for it") }
                Button { sheet = .new(event: false, at: nil) } label: { Label("Study block", systemImage: "book"); Text("At a time you pick") }
                Button { sheet = .new(event: true, at: nil) } label: { Label("Event", systemImage: "calendar"); Text("A class, shift or appointment") }
            } label: { Image(systemName: "plus").font(.system(size: 19, weight: .semibold)).frame(width: 44, height: 44).contentShape(.rect) }
                .accessibilityLabel("Add to your plan")
        } under: { DayStrip() }
        .refreshable { await model.load(); await model.today2.load() }
        .scrollIndicators(.hidden)
        .sheet(item: $sheet) { s in
            switch s {
            case .block(let b): BlockSheet(block: b)
            case .new(let event, let at): BlockSheet(block: nil, event: event, at: at ?? firstOpen())
            case .task(let words): TaskSheet(task: nil, title: words)
            case .moves: MovesSheet()
            case .habits: HabitsSheet()
            }
        }
        #if DEBUG
        .onAppear {
            guard model.tab == .today, let place = model.place2 else { return }
            model.place2 = nil
            Task {
                while model.plan == nil { try? await Task.sleep(for: .milliseconds(200)) }
                try? await Task.sleep(for: .seconds(1))
                switch place {
                case "hours": timeline = true
                case "list": timeline = false
                case "event": sheet = .new(event: true, at: firstOpen())
                case "moves": sheet = .moves
                case "habits": sheet = .habits
                case "block": sheet = model.today?.work.first { !$0.done && $0.start != nil }.map(Sheet.block)
                case "class": sheet = model.today?.blocks.first { $0.event }.map(Sheet.block)
                default: if let d = model.plan?.days.first(where: { $0.date == place }) { model.day = d.date }
                }
            }
        }
        #endif
    }

    private var title: String {
        guard let plan = model.plan, let i = plan.days.firstIndex(where: { $0.date == model.day }), let date = Moment.noon(of: model.day) else { return "Today" }
        return i == 0 ? "Today" : i == 1 ? "Tomorrow" : i < 7 ? date.formatted(.dateTime.weekday(.wide)) : date.formatted(.dateTime.weekday(.wide).month(.abbreviated).day())
    }
    /// The next half hour, on the day being looked at.
    private func firstOpen() -> Date {
        let c = Calendar.current, now = Date()
        guard let day = Moment.noon(of: model.day), !c.isDateInToday(day) else { return Date(timeIntervalSince1970: (now.timeIntervalSince1970 / 1800).rounded(.up) * 1800) }
        return c.date(bySettingHour: 10, minute: 0, second: 0, of: day) ?? day
    }

    @ViewBuilder private func content(_ day: PlanDay, _ plan: Plan) -> some View {
        let isToday = day.date == plan.today
        TimelineView(.everyMinute) { context in
            VStack(alignment: .leading, spacing: 24) {
                VStack(alignment: .leading, spacing: 16) {
                    if !day.work.isEmpty { DayBar(day: day, ahead: !isToday) }
                    if plan.calendarFailed { Problem(words: "Your calendar couldn’t be read, so classes may be missing.") }
                    if isToday { NeedsYou(open: { sheet = $0 }) }
                    if timeline { DayTimeline(day: day, now: context.date, isToday: isToday, open: { sheet = .block($0) }, add: { sheet = .new(event: false, at: $0) }) }
                    else { list(day, isToday: isToday, now: context.date).geometryGroup() }
                    if isToday { Changed(open: { sheet = .moves }) }
                }
                // The list moves up as a loose end goes, instead of jumping over it.
                .animation(UIAccessibility.isReduceMotionEnabled ? nil : .snappy(duration: 0.3), value: model.today2.changes?.loose.first?.id)
                if isToday { JustAdded(); People(); DueSoon(); HabitsCard(edit: { sheet = .habits }); BrainDump(task: { sheet = .task($0.text) }) }
                else { DueThatDay(day: day.date) }
            }
        }
    }

    private func list(_ day: PlanDay, isToday: Bool, now: Date) -> some View {
        let next = isToday ? day.next(at: now) : nil
        // As on the website: what's behind you folds away, whether or not it got done.
        let earlier = isToday ? day.blocks.filter { $0.id != next?.id && (($0.done && !model.settling.contains($0.id)) || ($0.end ?? .distantFuture) <= now) } : []
        let rest = day.blocks.filter { b in !earlier.contains { $0.id == b.id } }
        return VStack(alignment: .leading, spacing: 0) {
            if !earlier.isEmpty {
                Earlier(blocks: earlier, open: $showEarlier)
                if showEarlier { rows(earlier, nil, now); if !rest.isEmpty { Line(inset: 0) } }
            }
            rows(rest, next?.id, now)
            if day.blocks.isEmpty || (rest.isEmpty && isToday) { Empty(day: day, isToday: isToday) { sheet = .task("") } }
        }
        .modifier(Surface())
    }
    private func rows(_ blocks: [PlanBlock], _ next: String?, _ now: Date) -> some View {
        ForEach(blocks) { b in
            if b.id != blocks.first?.id { Line(inset: 52) }
            PlanRow(block: b, isNext: b.id == next, now: now) { sheet = .block(b) }
        }
    }
}

/// Two weeks, one at a time.
private struct DayStrip: View {
    @Environment(AppModel.self) private var model
    @State private var week: Int? = 0
    var body: some View {
        let days = model.plan?.days ?? [], today = model.plan?.today
        ScrollView(.horizontal) {
            HStack(spacing: 0) {
                ForEach(0..<max(1, days.count / 7), id: \.self) { w in
                    HStack(spacing: 2) { ForEach(days.dropFirst(w * 7).prefix(7)) { DayButton(day: $0, isToday: $0.date == today) } }.containerRelativeFrame(.horizontal).id(w)
                }
            }
            .scrollTargetLayout()
        }
        .scrollTargetBehavior(.paging).scrollPosition(id: $week).scrollIndicators(.hidden).padding(.leading, -8).frame(minHeight: 66)
        .onChange(of: model.day) { if let i = days.firstIndex(where: { $0.date == model.day }), i / 7 != week { withAnimation { week = i / 7 } } }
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
                Circle().fill(Color(palette.headerSecondary)).opacity(left > 0 ? 1 : 0).frame(width: 4, height: 4)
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
        Line(inset: 0)
    }
}

struct PlanRow: View {
    @Environment(AppModel.self) private var model
    @Environment(FocusTimer.self) private var timer
    @Environment(\.palette) private var palette
    @Environment(\.dynamicTypeSize) private var size
    let block: PlanBlock, isNext: Bool, now: Date
    let open: () -> Void

    private var running: Bool { timer.session.map { $0.task == block.task && $0.course.id == block.subjectId } ?? false }
    private var skipped: Bool { block.skipped == true }

    var body: some View {
        HStack(alignment: .top, spacing: 4) {
            if block.event { Image(systemName: "calendar").font(.system(size: 15)).foregroundStyle(Color(palette.muted)).frame(width: 44, height: 48).accessibilityHidden(true) }
            else { CheckMark(done: block.done, color: block.color, name: block.title) { Task { await model.check(block, done: !block.done) } }.frame(height: 48).disabled(!block.canCheck) }
            Button(action: open) {
                VStack(alignment: .leading, spacing: 2) {
                    HStack(spacing: 5) {
                        Text(when).font(.dm(12, isNext ? .semibold : .regular)).foregroundStyle(Color(isNext ? palette.accent : palette.muted))
                        if block.pinned == true { Image(systemName: "pin.fill").font(.system(size: 9)).foregroundStyle(Color(palette.muted)).accessibilityLabel("Pinned") }
                    }
                    Text(block.title).font(.dm(16, block.event ? .regular : .medium)).foregroundStyle(Color(block.event || block.done ? palette.secondary : palette.text)).multilineTextAlignment(.leading)
                        .strikethrough(block.done || skipped, color: Color(palette.muted)).fixedSize(horizontal: false, vertical: true)
                    if !detail.isEmpty { Text(detail).font(.dm(13)).foregroundStyle(Color(palette.secondary)).lineLimit(size.isAccessibilitySize ? nil : 1) }
                    if let note = block.note, !block.done { Text(note).font(.dm(13)).foregroundStyle(Color(palette.muted)).multilineTextAlignment(.leading).padding(.top, 1) }
                }
                .padding(.vertical, 12).frame(maxWidth: .infinity, alignment: .leading).contentShape(.rect)
            }
            .buttonStyle(.plain).accessibilityElement(children: .combine).accessibilityHint(block.event ? "Opens this event" : "Change its time and more")
            if canFocus { focus }
        }
        .padding(.leading, 4).padding(.trailing, 8)
        .background(Color(palette.now).opacity(isNext ? 1 : 0))
        .contextMenu {
            if canFocus { Button { model.focus(on: block) } label: { Label("Start focus", systemImage: "play.fill") } }
            if block.canCheck { Button { Task { await model.check(block, done: !block.done) } } label: { Label(block.done ? "Not done yet" : "Done", systemImage: block.done ? "circle" : "checkmark.circle") } }
            Button(action: open) { Label(block.event ? "Open" : "Change time", systemImage: "clock") }
            if !block.event, block.start != nil, !block.done { Button { run { await model.today2.pin(block, block.pinned != true) } } label: { Label(block.pinned == true ? "Let Soma move it" : "Pin to this time", systemImage: block.pinned == true ? "pin.slash" : "pin") } }
            if block.event, block.mine != true || skipped { Button { run { await model.today2.skip(block, !skipped) } } label: { Label(skipped ? "I’m going after all" : "Not going", systemImage: skipped ? "arrow.uturn.backward" : "calendar.badge.minus") } }
            if !block.event { Button(role: .destructive) { run { await model.today2.remove(block, task: false) } } label: { Label("Take off the plan", systemImage: "minus.circle") } }
        }
    }
    private func run(_ act: @escaping () async -> String?) { Task { model.today2.problem = await act() } }

    private var canFocus: Bool { !block.event && !block.done && block.subjectId != nil && (Moment.day(now) == block.day) }
    private var focus: some View {
        Button { if running { model.openTimer() } else { model.focus(on: block) } } label: {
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
        if skipped { return "\(model.clock(start)), not going" }
        if isNext { return start <= now ? "Now, until \(block.end.map(model.clock) ?? "")" : "Next, \(model.clock(start))" }
        return model.clock(start)
    }
    private var detail: String {
        [block.detail.isEmpty ? nil : block.detail, block.minutes > 0 ? Length.short(minutes: block.minutes) : nil,
         !block.done && block.studiedSeconds >= 60 ? "\(Length.short(minutes: block.studiedSeconds / 60)) studied" : nil].compactMap { $0 }.joined(separator: " · ")
    }
}

private struct Empty: View {
    @Environment(\.palette) private var palette
    let day: PlanDay, isToday: Bool, add: () -> Void
    var body: some View {
        let finished = isToday && !day.work.isEmpty && day.work.allSatisfy(\.done)
        VStack(alignment: .leading, spacing: 4) {
            Text(finished ? "That’s everything for today." : day.blocks.isEmpty ? "Nothing planned." : "Nothing left on today’s plan.").font(.dm(16, .medium))
            Text(finished ? "\(Length.short(minutes: day.studiedSeconds / 60)) studied. Enjoy the rest of it." : "Add what you have to do and Soma finds time for it.").font(.dm(14)).foregroundStyle(Color(palette.secondary))
            if !finished { Button("Add a task", action: add).buttonStyle(SoftButton(small: true)).padding(.top, 8) }
        }
        .padding(16).frame(maxWidth: .infinity, alignment: .leading)
    }
}
