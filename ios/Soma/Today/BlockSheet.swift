import SomaKit
import SwiftUI

/// One thing on the plan: when it is, for how long, and everything you can do with it. Or a new one, at a time you pick.
struct BlockSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    @Environment(\.dismiss) private var dismiss
    let block: PlanBlock?
    var event = false
    var at: Date?

    @State private var title = ""
    @State private var courseId: String?
    @State private var start = Date()
    @State private var minutes = 60
    @State private var timed = true
    @State private var ready = false
    @State private var before: DayModel.Edit?
    @State private var busy = false
    @State private var problem: String?
    @State private var deleting = false
    @State private var details: WorkTask?
    @FocusState private var naming: Bool

    private var isEvent: Bool { block?.event ?? event }
    /// Read from their calendar: it's changed there.
    private var theirs: Bool { block.map { $0.event && $0.mine != true } ?? false }
    private var named: Bool { block == nil || (isEvent && !theirs) }
    private var live: PlanBlock? { block.map { b in model.plan?.day(b.day)?.blocks.first { $0.id == b.id } ?? b } }
    private var edit: DayModel.Edit {
        DayModel.Edit(id: block?.id, was: block?.day, title: named ? title.trimmingCharacters(in: .whitespacesAndNewlines) : block!.task, courseId: isEvent ? nil : courseId, event: isEvent, day: Moment.day(start), start: timed ? DayModel.hm(start) : nil, minutes: minutes)
    }

    private var name: String { block == nil ? (event ? "New event" : "New study block") : isEvent ? "Event" : "On your plan" }
    private var act: (name: String, on: Bool, busy: Bool, run: () -> Void)? {
        if theirs || (block != nil && edit == before) { return nil }
        return (block == nil ? "Add" : "Save", ready && !edit.title.isEmpty, busy, save)
    }

    var body: some View {
        SheetFrame(title: name, leave: block == nil ? "Cancel" : "Close", act: act) {
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    if let problem { Problem(words: problem) }
                    heading
                    if let b = live, !b.event { quick(b) }
                    if theirs { if let b = live { calendar(b) } } else { when }
                    if let b = live { foot(b) }
                }
                .padding(.horizontal, 20).padding(.vertical, 12)
            }
            .scrollDismissesKeyboard(.interactively)
        }
        .presentationDetents(theirs ? [.medium] : [.large]).onAppear(perform: fill)
        .sheet(item: $details) { TaskSheet(task: $0) }
    }

    private func fill() {
        guard !ready else { return }
        if let b = block {
            title = b.title; courseId = b.subjectId; timed = b.start != nil; minutes = max(5, b.minutes)
            start = b.start ?? Calendar.current.date(bySettingHour: 16, minute: 0, second: 0, of: Moment.noon(of: b.day) ?? Date()) ?? Date()
        } else { start = at ?? Date(); naming = true; courseId = event ? nil : model.plan?.courses.first?.id }
        before = edit; ready = true
    }

    @ViewBuilder private var heading: some View {
        VStack(alignment: .leading, spacing: 12) {
            if named {
                TextField(isEvent ? "What is it?" : "What will you work on?", text: $title, axis: .vertical).font(.dm(22, .semibold, relativeTo: .title2)).lineLimit(1...3).focused($naming).submitLabel(.done)
                    .onChange(of: title) { _, t in if t.contains("\n") { title = t.replacingOccurrences(of: "\n", with: ""); naming = false } }
            } else if let b = live {
                VStack(alignment: .leading, spacing: 4) {
                    Text(b.title).font(.dm(22, .semibold, relativeTo: .title2)).fixedSize(horizontal: false, vertical: true).strikethrough(b.done || b.skipped == true)
                    if !b.detail.isEmpty { HStack(spacing: 7) { Dot(color: b.color, size: 9); Text(b.detail).font(.dm(15)).foregroundStyle(Color(palette.secondary)) } }
                    if let note = b.note { Text(note).font(.dm(14)).foregroundStyle(Color(palette.secondary)).padding(.top, 2) }
                }
            }
            if block == nil, !isEvent {
                ScrollView(.horizontal) { HStack(spacing: 8) { ForEach(model.plan?.courses ?? []) { c in Chip(name: c.name, color: c.color, on: courseId == c.id) { courseId = c.id } }; Chip(name: "Personal", on: courseId == nil) { courseId = nil } } }.scrollIndicators(.hidden).scrollClipDisabled()
            }
        }
        .padding(.top, 8)
    }

    private func quick(_ b: PlanBlock) -> some View {
        HStack(spacing: 10) {
            if !b.done, b.subjectId != nil { Button { dismiss(); model.focus(on: b) } label: { Label("Focus", systemImage: "play.fill").frame(maxWidth: .infinity) }.buttonStyle(SolidButton()) }
            if b.canCheck { Button { dismiss(); Task { await model.check(b, done: !b.done) } } label: { Label(b.done ? "Not done yet" : "Done", systemImage: b.done ? "circle" : "checkmark") }.buttonStyle(SoftButton(wide: true)) }
        }
    }

    private var when: some View {
        VStack(alignment: .leading, spacing: 24) {
            Labeled(title: "When", note: block != nil && !isEvent && timed ? "Change it and it stays at that time. Soma plans around it." : nil) {
                VStack(alignment: .leading, spacing: 6) {
                    ScrollView(.horizontal) {
                        HStack(spacing: 8) { ForEach(0..<7, id: \.self) { n in let d = Calendar.current.date(byAdding: .day, value: n, to: Date())!; Chip(name: n == 0 ? "Today" : n == 1 ? "Tomorrow" : d.formatted(.dateTime.weekday(.wide)), on: Calendar.current.isDate(d, inSameDayAs: start)) { set(d) } } }
                    }
                    .scrollIndicators(.hidden).scrollClipDisabled()
                    // Side by side, or one under the other when the text is large.
                    Flow(space: 10) {
                        DatePicker("Day", selection: $start, displayedComponents: .date).labelsHidden()
                        if timed { DatePicker("Time", selection: $start, displayedComponents: .hourAndMinute).labelsHidden() }
                        if !isEvent { Button(timed ? "Any time" : "Set a time") { withAnimation(.snappy(duration: 0.2)) { timed.toggle() } }.buttonStyle(TextButton()) }
                    }
                    .frame(minHeight: 44)
                }
            }
            Labeled(title: "How long", note: timed ? "Ends at \(Say.clock(start.addingTimeInterval(Double(minutes) * 60)))." : nil) { LengthPick(minutes: $minutes, usual: isEvent ? [30, 50, 60, 80, 90, 120, 180] : [30, 45, 60, 90, 120]) }
        }
    }
    private func set(_ d: Date) { let c = Calendar.current, t = c.dateComponents([.hour, .minute], from: start); start = c.date(bySettingHour: t.hour!, minute: t.minute!, second: 0, of: d) ?? d }

    private func calendar(_ b: PlanBlock) -> some View {
        VStack(alignment: .leading, spacing: 16) {
            if let s = b.start, let e = b.end { Label("\(Say.capital(Say.day(s))), \(Say.clock(s)) to \(Say.clock(e))", systemImage: "clock").font(.dm(16)) }
            Text("From your calendar. Change it there and Soma follows.").font(.dm(14)).foregroundStyle(Color(palette.secondary))
            Button { run { await model.today2.skip(b, b.skipped != true) } } label: { Text(b.skipped == true ? "I’m going after all" : "Not going") }.buttonStyle(SoftButton(wide: true)).disabled(busy)
            if b.skipped != true { Text("Soma can plan study in that time instead.").font(.dm(13)).foregroundStyle(Color(palette.muted)) }
        }
    }

    @ViewBuilder private func foot(_ b: PlanBlock) -> some View {
        if !theirs {
            VStack(alignment: .leading, spacing: 0) {
                if !b.event {
                    VStack(spacing: 0) {
                        if b.start != nil, !b.done {
                            Toggle(isOn: Binding(get: { b.pinned == true }, set: { on in Task { problem = await model.today2.pin(b, on) } })) { VStack(alignment: .leading, spacing: 2) { Text("Keep it at this time").font(.dm(16)); Text("Soma moves everything else around it").font(.dm(13)).foregroundStyle(Color(palette.secondary)) } }
                                .tint(Color(palette.fill)).padding(.horizontal, 16).padding(.vertical, 10)
                            Line()
                        }
                        Button { open(b) } label: { Row(title: "Everything about this task", detail: "Due date, priority, steps") { EmptyView() } tail: { Chevron() } }.buttonStyle(RowPress())
                    }
                    .modifier(Surface()).padding(.bottom, 8)
                }
                Button(b.event ? "Remove it" : "Take it off the plan") { if b.event { deleting = true } else { run { await model.today2.remove(b, task: false) } } }.buttonStyle(TextButton(danger: b.event)).disabled(busy)
                    .confirmationDialog("Remove “\(b.title)”?", isPresented: $deleting, titleVisibility: .visible) { Button("Remove it", role: .destructive) { run { await model.today2.remove(b, task: false) } } }
            }
        }
    }
    private func open(_ b: PlanBlock) {
        Task {
            if model.work.tasks == nil { await model.work.loadTasks() }
            if let t = model.work.tasks?.all.first(where: { $0.id == b.taskId }) { details = t } else { problem = b.done ? "This one is finished, so it’s no longer in your tasks." : "That task couldn’t be opened. Try again in a moment." }
        }
    }
    private func run(_ act: @escaping () async -> String?) { busy = true; Task { problem = await act(); busy = false; if problem == nil { dismiss() } } }
    private func save() { naming = false; run { await model.today2.save(edit) } }
}
