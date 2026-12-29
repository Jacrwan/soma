import ActivityKit
import SomaKit
import SwiftUI
import WidgetKit

@main struct SomaWidgets: WidgetBundle { var body: some Widget { FocusLiveActivity() } }

/// The focus timer on the Lock Screen and in the Dynamic Island.
struct FocusLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: FocusAttributes.self) { context in
            let p = palette(context.attributes)
            HStack(spacing: 16) {
                VStack(alignment: .leading, spacing: 3) {
                    label(context.attributes).foregroundStyle(Color(p.focusSecondary))
                    if !context.attributes.task.isEmpty { Text(context.attributes.task).font(.dm(16, .semibold)).lineLimit(1) }
                    time(context.state).font(.dm(38, .semibold)).tracking(-1)
                }
                Spacer(minLength: 0)
                toggle(context.state, size: 52).foregroundStyle(Color(p.focus)).background(Color(p.onFill), in: .circle)
            }
            .foregroundStyle(Color(p.onFill)).padding(16)
            .activityBackgroundTint(Color(p.focus)).activitySystemActionForegroundColor(Color(p.onFill))
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) { label(context.attributes).padding(.leading, 4) }
                DynamicIslandExpandedRegion(.trailing) { toggle(context.state, size: 40).background(.white.opacity(0.18), in: .circle) }
                DynamicIslandExpandedRegion(.bottom) {
                    VStack(alignment: .leading, spacing: 0) {
                        if !context.attributes.task.isEmpty { Text(context.attributes.task).font(.dm(15, .medium)).lineLimit(1) }
                        time(context.state).font(.dm(34, .semibold)).tracking(-1)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 4)
                }
            } compactLeading: {
                Image(systemName: context.state.pausedAt == nil ? "timer" : "pause.fill").foregroundStyle(Color(hex: context.attributes.courseColor))
            } compactTrailing: {
                time(context.state).font(.dm(14, .semibold)).frame(maxWidth: 52)
            } minimal: {
                Image(systemName: context.state.pausedAt == nil ? "timer" : "pause.fill").foregroundStyle(Color(hex: context.attributes.courseColor))
            }
        }
    }

    private func palette(_ a: FocusAttributes) -> Palette { Palette(school: a.school.flatMap(ColorSchool.init), dark: false) }
    private func label(_ a: FocusAttributes) -> some View {
        HStack(spacing: 7) { Circle().fill(Color(hex: a.courseColor)).frame(width: 8, height: 8); Text(a.course).font(.dm(14, .medium)).lineLimit(1) }
    }
    /// The system counts the seconds itself, so this stays right with the app closed.
    @ViewBuilder private func time(_ s: FocusAttributes.ContentState) -> some View {
        if let held = s.pausedAt { Text(Length.clock(held)).monospacedDigit() }
        else { Text(timerInterval: s.clockStart...s.clockStart.addingTimeInterval(24 * 3600), countsDown: false).monospacedDigit() }
    }
    private func toggle(_ s: FocusAttributes.ContentState, size: CGFloat) -> some View {
        Button(intent: ToggleFocusIntent()) { Image(systemName: s.pausedAt == nil ? "pause.fill" : "play.fill").font(.system(size: size * 0.38, weight: .semibold)).frame(width: size, height: size) }
            .buttonStyle(.plain).accessibilityLabel(s.pausedAt == nil ? "Pause" : "Resume")
    }
}
