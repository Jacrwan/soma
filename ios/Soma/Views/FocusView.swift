import SomaKit
import SwiftUI

struct FocusView: View {
    @Environment(FocusTimer.self) private var timer
    @Environment(\.palette) private var palette
    var body: some View {
        ZStack {
            if let s = timer.session { Running(session: s).transition(.opacity) } else { Choose().transition(.opacity) }
        }
        .animation(.easeOut(duration: 0.25), value: timer.session == nil)
    }
}

/// The whole screen in the school's color, so it reads from across a desk.
private struct Running: View {
    @Environment(FocusTimer.self) private var timer
    @Environment(\.palette) private var palette
    @Environment(\.dynamicTypeSize) private var size
    let session: FocusSession

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 10) {
                Circle().fill(Color(hex: session.course.color)).frame(width: 11, height: 11).overlay(Circle().stroke(Color(palette.onFill).opacity(0.5), lineWidth: 1))
                Text(session.course.name).font(.dm(17, .medium)).foregroundStyle(Color(palette.focusSecondary))
            }
            if !session.task.isEmpty { Text(session.task).font(.dm(28, .semibold, relativeTo: .title)).tracking(-0.4).padding(.top, 8).lineLimit(4) }
            Spacer(minLength: 24)
            Clock(session: session).font(.dm(104, .semibold, relativeTo: .largeTitle)).tracking(-5).lineLimit(1).minimumScaleFactor(0.4).dynamicTypeSize(...DynamicTypeSize.xLarge)
                .frame(maxWidth: .infinity, alignment: .leading)
            Group {
                if let since = session.pausedSince { Text("Paused at \(since.formatted(date: .omitted, time: .shortened)). After 30 minutes, Soma saves it for you.") }
                else { Text("Started at \(session.startedAt.formatted(date: .omitted, time: .shortened))") }
            }
            .font(.dm(15)).foregroundStyle(Color(palette.focusSecondary)).fixedSize(horizontal: false, vertical: true)
            if let words = timer.problem { Label(words, systemImage: "wifi.slash").font(.dm(14)).foregroundStyle(Color(palette.focusSecondary)).padding(.top, 12) }
            Spacer(minLength: 24)
            (size.isAccessibilitySize ? AnyLayout(VStackLayout(spacing: 12)) : AnyLayout(HStackLayout(spacing: 12))) {
                Button { Task { await timer.toggle() } } label: { Label(session.isPaused ? "Resume" : "Pause", systemImage: session.isPaused ? "play.fill" : "pause.fill").frame(maxWidth: .infinity, minHeight: 58).background(Color(palette.onFill), in: .rect(cornerRadius: 14)).foregroundStyle(Color(OKLCH(22, 0.008, 265))) }
                Button { Task { await timer.finish() } } label: { Label("Finish", systemImage: "checkmark").frame(maxWidth: .infinity, minHeight: 58).background(Color(palette.onFill).opacity(0.16), in: .rect(cornerRadius: 14)) }
            }
            .font(.dm(17, .semibold)).buttonStyle(.plain)
        }
        .foregroundStyle(Color(palette.onFill))
        .padding(.horizontal, 24).padding(.top, 20).padding(.bottom, 24)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        .background(Color(palette.focus).ignoresSafeArea())
    }
}

private struct Choose: View {
    @Environment(AppModel.self) private var model
    @Environment(FocusTimer.self) private var timer
    @Environment(\.palette) private var palette

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 28) {
                if let done = timer.finished { Finished(done: done) }
                if let words = timer.problem { Problem(words: words) }
                let now = Date(), open = (model.today?.work ?? []).filter { !$0.done && $0.subjectId != nil }, next = model.today?.next(at: now)
                if !open.isEmpty { section("On today’s plan") { ForEach(open) { b in row(b.title, [b.start.map(model.clock), b.detail].compactMap { $0 }.joined(separator: " · "), b.color, isNext: b.id == next?.id) { start(b) } } } }
                if let courses = model.plan?.courses, !courses.isEmpty { section(open.isEmpty ? "Pick a course" : "Or just a course") { ForEach(courses) { c in row(c.name, "", c.color, isNext: false) { Task { await timer.start(c, task: "") } } } } }
                else if model.plan == nil { ProgressView().frame(maxWidth: .infinity) }
                else { Nothing(icon: "timer", title: "Time what you study", words: "Add a course and start the timer. Your hours go to Insights and to your school.", action: ("Add a course", { model.youPage = .courses; model.showYou = true })) }
            }
            .padding(.horizontal, 16).padding(.vertical, 18)
        }
        .background(Color(palette.background).ignoresSafeArea())
        .tabTop("Focus") { TopButton(name: "Insights", icon: "chart.bar") { model.youPage = .insights; model.showYou = true } }
    }

    private func start(_ b: PlanBlock) {
        let course = model.plan?.courses.first { $0.id == b.subjectId } ?? Course(id: b.subjectId ?? "", name: b.subject, color: b.color ?? "#42a5f5")
        Task { await timer.start(course, task: b.task) }
    }
    private func section(_ title: String, @ViewBuilder rows: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(title).font(.dm(16, .semibold)).accessibilityAddTraits(.isHeader)
            VStack(spacing: 0) { rows() }.background(Color(palette.card)).clipShape(.rect(cornerRadius: 16)).overlay(RoundedRectangle(cornerRadius: 16).stroke(Color(palette.border)))
        }
    }
    private func row(_ title: String, _ detail: String, _ color: String?, isNext: Bool, start: @escaping () -> Void) -> some View {
        Button(action: start) {
            HStack(spacing: 14) {
                Circle().fill(Color(hex: color)).frame(width: 10, height: 10)
                VStack(alignment: .leading, spacing: 2) {
                    Text(title).font(.dm(16, .medium)).multilineTextAlignment(.leading)
                    if !detail.isEmpty { Text(detail).font(.dm(13)).foregroundStyle(Color(palette.secondary)).lineLimit(1) }
                }
                Spacer(minLength: 8)
                Image(systemName: "play.fill").font(.system(size: 13, weight: .semibold)).foregroundStyle(Color(isNext ? palette.accent : palette.muted))
            }
            .padding(.horizontal, 16).padding(.vertical, 12).frame(minHeight: 52).background(Color(palette.now).opacity(isNext ? 1 : 0)).contentShape(.rect)
        }
        .buttonStyle(.plain).accessibilityLabel("Start focus: \(title)")
    }
}

/// What was just studied. Soma asks whether the work is done; it never assumes.
private struct Finished: View {
    @Environment(AppModel.self) private var model
    @Environment(FocusTimer.self) private var timer
    @Environment(\.palette) private var palette
    let done: FocusTimer.Finished

    var body: some View {
        let block = (model.today?.work ?? []).first { $0.task == done.task && $0.subjectId == done.course.id && !$0.done && $0.canCheck }
        VStack(alignment: .leading, spacing: 12) {
            VStack(alignment: .leading, spacing: 4) {
                Text(done.seconds < 60 ? "Less than a minute on \(done.course.name)." : "\(Length.short(minutes: done.seconds / 60)) on \(done.course.name).").font(.dm(20, .semibold, relativeTo: .title3))
                if let block { Text("Is “\(block.title)” done?").font(.dm(15)).foregroundStyle(Color(palette.secondary)) }
            }
            HStack(spacing: 10) {
                if let block {
                    Button { timer.finished = nil; Task { await model.check(block, done: true) } } label: { Text("Yes, it’s done").foregroundStyle(Color(palette.onFill)).modifier(Pill(fill: palette.fill)) }
                    Button { timer.finished = nil } label: { Text("Not yet").modifier(Pill(fill: palette.raised)) }
                } else { Button { timer.finished = nil } label: { Text("OK").modifier(Pill(fill: palette.raised)) } }
            }
            .buttonStyle(.plain).font(.dm(15, .semibold))
        }
        .padding(16).frame(maxWidth: .infinity, alignment: .leading)
        .background(Color(palette.now), in: .rect(cornerRadius: 16))
    }
    private struct Pill: ViewModifier {
        let fill: OKLCH
        func body(content: Content) -> some View { content.padding(.horizontal, 16).frame(minHeight: 44).background(Color(fill), in: .rect(cornerRadius: 12)) }
    }
}
