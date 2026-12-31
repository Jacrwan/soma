import SomaKit
import SwiftUI

/// The running timer. It opens from the work it's for, and has no tab of its own.
struct FocusView: View {
    @Environment(AppModel.self) private var model
    @Environment(FocusTimer.self) private var timer
    @Environment(\.palette) private var palette
    var body: some View {
        Group { if let s = timer.showing { Running(session: s) } else { Color(palette.background).ignoresSafeArea() } }
            .onChange(of: timer.showing == nil, initial: true) { if timer.showing == nil { model.timerEnded() } }
            .onChange(of: model.tab) { if model.tab == .focus, timer.showing == nil { model.timerEnded() } }
    }
}

/// The whole screen in the school's color, so it reads from across a desk.
private struct Running: View {
    @Environment(AppModel.self) private var model
    @Environment(FocusTimer.self) private var timer
    @Environment(\.palette) private var palette
    @Environment(\.dynamicTypeSize) private var size
    let session: FocusSession

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 10) {
                Circle().fill(Color(hex: session.course.color)).frame(width: 11, height: 11).overlay(Circle().stroke(Color(palette.onFill).opacity(0.5), lineWidth: 1))
                Text(session.course.name).font(.dm(17, .medium)).foregroundStyle(Color(palette.focusSecondary))
                Spacer(minLength: 8)
                Button { model.closeTimer() } label: { Image(systemName: "chevron.down").font(.system(size: 18, weight: .semibold)).frame(width: 44, height: 44).contentShape(.rect) }
                    .buttonStyle(.plain).accessibilityLabel("Close the timer").accessibilityHint("It keeps running").padding(.trailing, -12)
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
        .padding(.horizontal, 24).padding(.top, 8).padding(.bottom, 24)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        .background(Color(palette.focus).ignoresSafeArea())
    }
}

/// What was just studied. Soma asks whether the work is done; it never assumes.
struct Finished: View {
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
