import ActivityKit
import SomaKit
import SwiftUI
import WidgetKit

/// A study block whose time has come: start it, push it back a quarter of an hour, or let Soma find it another time.
struct StudyLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: StudyAttributes.self) { context in
            let a = context.attributes, p = Palette(school: a.school.flatMap(ColorSchool.init), dark: false)
            VStack(alignment: .leading, spacing: 12) {
                words(a, context.state, late: context.isStale, quiet: Color(p.focusSecondary))
                buttons(a, context.state, fill: Color(p.onFill), ink: Color(p.focus))
            }
            .foregroundStyle(Color(p.onFill)).padding(16)
            .activityBackgroundTint(Color(p.focus)).activitySystemActionForegroundColor(Color(p.onFill))
        } dynamicIsland: { context in
            let a = context.attributes
            return DynamicIsland {
                DynamicIslandExpandedRegion(.bottom) {
                    VStack(alignment: .leading, spacing: 12) {
                        words(a, context.state, late: context.isStale, quiet: .white.opacity(0.7))
                        buttons(a, context.state, fill: .white, ink: .black)
                    }
                    .padding(.horizontal, 4)
                }
            } compactLeading: {
                Icon("calendar-clock").foregroundStyle(Color(hex: a.study.color))
            } compactTrailing: {
                Text(a.clock).font(.dm(14, .semibold)).monospacedDigit()
            } minimal: {
                Icon("calendar-clock").foregroundStyle(Color(hex: a.study.color))
            }
        }
    }

    private func words(_ a: StudyAttributes, _ s: StudyAttributes.ContentState, late: Bool, quiet: Color) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            HStack(spacing: 7) { Circle().fill(Color(hex: a.study.color)).frame(width: 8, height: 8); Text(a.study.course).font(.dm(14, .medium)).lineLimit(1) }.foregroundStyle(quiet)
            Text(a.study.title).font(.dm(19, .semibold)).tracking(-0.3).lineLimit(1)
            Text(s.note ?? (late ? "Was at \(a.clock). Still up for it?" : "\(a.clock), \(Length.short(minutes: a.study.minutes))")).font(.dm(14)).foregroundStyle(quiet).lineLimit(2).contentTransition(.opacity)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
    private func buttons(_ a: StudyAttributes, _ s: StudyAttributes.ContentState, fill: Color, ink: Color) -> some View {
        HStack(spacing: 8) {
            Button(intent: StudyIntent(.start, a.study.id)) {
                HStack(spacing: 6) { Icon("play").font(.system(size: 13, weight: .semibold)); Text("Start focus").lineLimit(1) }.frame(maxWidth: .infinity, minHeight: 44).foregroundStyle(ink).background(fill, in: .capsule)
            }
            Button(intent: StudyIntent(.push, a.study.id)) { Text("+15 min").lineLimit(1).padding(.horizontal, 14).frame(minHeight: 44).background(fill.opacity(0.18), in: .capsule) }.accessibilityLabel("Push back 15 minutes")
            Button(intent: StudyIntent(.later, a.study.id)) { Text("Reschedule").lineLimit(1).padding(.horizontal, 14).frame(minHeight: 44).background(fill.opacity(0.18), in: .capsule) }
        }
        .font(.dm(14, .semibold)).buttonStyle(.plain).dynamicTypeSize(...DynamicTypeSize.large).disabled(s.busy).opacity(s.busy ? 0.55 : 1)
    }
}
