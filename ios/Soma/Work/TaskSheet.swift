import SomaKit
import SwiftUI

/// Add a task, or see and change everything about one: when it's due, how long it takes, how much it matters, and when Soma has it planned.
struct TaskSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    @Environment(\.dismiss) private var dismiss
    let task: WorkTask?
    var from: Deadlines.Item?
    var title = ""
    /// Only what a task needs, from the Soma button.
    var quick = false
    var saved: () -> Void = {}

    @State private var draft = TaskDraft()
    @State private var due = Date()
    @State private var more = false
    @State private var busy = false
    @State private var problem: String?
    @State private var guessed = true
    @State private var deleting = false
    @State private var moving: WorkTask.Sitting?
    @FocusState private var naming: Bool

    private var imported: Bool { task?.imported == true && task?.posted != nil || from != nil }
    private var live: WorkTask? { task.flatMap { t in model.work.tasks?.all.first { $0.id == t.id } } ?? task }
    private var courses: [Course] { model.work.tasks?.courses ?? model.plan?.courses ?? [] }

    var body: some View {
        SheetFrame(title: task == nil ? "New task" : "Task", act: (task == nil && !quick ? "Add" : "Save", !draft.title.trimmingCharacters(in: .whitespaces).isEmpty, busy, save)) {
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    if let problem { Problem(words: problem) }
                    what
                    when
                    if draft.steps.isEmpty { Labeled(title: quick ? "Estimated time" : "How long, in all", note: guessed && draft.courseId != nil ? "Soma’s guess from your past work." : nil) { LengthPick(minutes: Binding(get: { draft.minutes }, set: { draft.minutes = $0; guessed = false })) } }
                    if let t = live, !t.sittings.isEmpty || t.due != nil { planned(t) }
                    if !quick { advanced }
                    if let t = live { foot(t) }
                }
                .padding(.horizontal, 20).padding(.top, 8).padding(.bottom, 40)
            }
            .scrollDismissesKeyboard(.interactively)
        }
        .presentationDetents(quick ? [.height(500), .large] : [.large])
        .interactiveDismissDisabled(busy)
        .onAppear(perform: fill)
        .task(id: "\(draft.title)|\(draft.courseId ?? "")") {
            guard task == nil, guessed, draft.title.count > 3, draft.courseId != nil else { return }
            try? await Task.sleep(for: .milliseconds(500))
            if !Task.isCancelled, let m = await model.work.guess(draft.title, draft.courseId), guessed { withAnimation { draft.minutes = m } }
        }
        .sheet(item: $moving) { s in if let t = live { MoveSheet(sitting: s, task: t) } }
    }

    private func fill() {
        guard draft == TaskDraft() else { return }
        if let t = task {
            draft.id = t.id; draft.title = t.title; draft.courseId = t.courseId; draft.minutes = max(5, t.total); draft.count = t.count; draft.from = t.from; draft.until = t.until
            draft.steps = t.steps; draft.priority = t.priority; due = t.due ?? evening(1); guessed = t.guess
            more = !t.steps.isEmpty || t.from != nil || t.until != nil || t.count != nil
        } else if let d = from {
            draft.title = d.title; draft.courseId = d.courseId; draft.assignmentId = d.assignmentId; due = d.due ?? evening(7); draft.posted = d.due.map { TaskDraft.local($0) }
            if draft.courseId != nil { Task { if let m = await model.work.guess(draft.title, draft.courseId), guessed { draft.minutes = m } } }
        } else {
            draft.title = title; due = evening(1); naming = title.isEmpty
        }
    }
    private func evening(_ days: Int) -> Date { let c = Calendar.current; return c.date(bySettingHour: 23, minute: 59, second: 0, of: c.date(byAdding: .day, value: days, to: Date())!)! }

    // MARK: What it is

    @ViewBuilder private var what: some View {
        if imported {
            VStack(alignment: .leading, spacing: 4) {
                Text(draft.title).font(.dm(22, .semibold, relativeTo: .title2)).fixedSize(horizontal: false, vertical: true)
                Text(task?.course ?? from?.course ?? "").font(.dm(15)).foregroundStyle(Color(palette.secondary))
            }
            .padding(.top, 8)
        } else {
            VStack(alignment: .leading, spacing: 12) {
                TextField("What do you have to do?", text: $draft.title, axis: .vertical).font(.dm(22, .semibold, relativeTo: .title2)).lineLimit(1...4).focused($naming).submitLabel(.done)
                    .onChange(of: draft.title) { _, t in if t.contains("\n") { draft.title = t.replacingOccurrences(of: "\n", with: ""); naming = false } }.padding(.top, 8)
                ScrollView(.horizontal) {
                    HStack(spacing: 8) {
                        ForEach(courses) { c in Chip(name: c.name, color: c.color, on: draft.courseId == c.id) { draft.courseId = c.id } }
                        Chip(name: "Personal", on: draft.courseId == nil) { draft.courseId = nil }
                    }
                }
                .scrollIndicators(.hidden).scrollClipDisabled()
            }
        }
    }

    // MARK: When it's due

    private var when: some View {
        Labeled(title: imported ? "Your deadline" : "Due", note: dueNote) {
            VStack(alignment: .leading, spacing: 6) {
                if !imported {
                    ScrollView(.horizontal) { HStack(spacing: 8) { ForEach(0..<7, id: \.self) { n in let d = day(n); Chip(name: n == 0 ? "Today" : n == 1 ? "Tomorrow" : d.formatted(.dateTime.weekday(.wide)), on: Calendar.current.isDate(d, inSameDayAs: due)) { setDay(d) } } } }.scrollIndicators(.hidden).scrollClipDisabled()
                }
                HStack(spacing: 10) {
                    DatePicker("Day", selection: $due, displayedComponents: .date).labelsHidden()
                    DatePicker("Time", selection: $due, displayedComponents: .hourAndMinute).labelsHidden()
                    Spacer(minLength: 0)
                    if imported, let posted = task?.posted ?? from?.due, abs(posted.timeIntervalSince(due)) >= 60 { Button("Use the posted one") { due = posted }.buttonStyle(TextButton()) }
                }
                .frame(minHeight: 44)
            }
        }
    }
    private var dueNote: String? {
        guard imported, let posted = task?.posted ?? from?.due else { return nil }
        let day = posted.formatted(.dateTime.weekday(.abbreviated).month(.abbreviated).day())
        return abs(posted.timeIntervalSince(due)) >= 60 ? "Posted as due \(day). Soma works to yours." : "As posted: \(day). Make it sooner if you want to finish early."
    }
    private func day(_ n: Int) -> Date { Calendar.current.date(byAdding: .day, value: n, to: Date())! }
    private func setDay(_ d: Date) { let c = Calendar.current, t = c.dateComponents([.hour, .minute], from: due); due = c.date(bySettingHour: t.hour!, minute: t.minute!, second: 0, of: d) ?? d }

    // MARK: When Soma has it planned

    private func planned(_ t: WorkTask) -> some View {
        Group2(title: "On your plan", note: t.short > 0 ? "\(Length.short(minutes: t.short)) of it doesn’t fit before it’s due. Make it shorter, or free up some time." : nil) { EmptyView() } rows: {
            if t.sittings.isEmpty {
                HStack(spacing: 12) {
                    Text(t.left == 0 ? "All its time is in." : t.managed ? "Waiting for open time." : "Soma isn’t scheduling this one.").font(.dm(15)).foregroundStyle(Color(palette.secondary)); Spacer(minLength: 0)
                    if !t.managed { Button("Find time") { Task { await model.work.schedule(t) } }.buttonStyle(TextButton()) }
                }
                .padding(.horizontal, 16).frame(minHeight: 54)
            }
            ForEach(t.sittings) { s in
                if s.id != t.sittings.first?.id { Line() }
                HStack(spacing: 4) {
                    Button { moving = s } label: {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("\(Say.capital(Say.day(s.start))), \(Say.clock(s.start)) to \(Say.clock(s.end))").font(.dm(16, .medium)).multilineTextAlignment(.leading)
                            Text([s.step, Length.short(minutes: Int(s.end.timeIntervalSince(s.start) / 60)), s.started ? "started" : nil].compactMap { $0 }.joined(separator: " · ")).font(.dm(13)).foregroundStyle(Color(palette.secondary))
                        }
                        .frame(maxWidth: .infinity, alignment: .leading).padding(.leading, 16).padding(.vertical, 10).contentShape(.rect)
                    }
                    .accessibilityHint("Change when")
                    Button { Task { await model.work.pin(s, !s.pinned, of: t) } } label: { Image(systemName: s.pinned ? "pin.fill" : "pin").font(.system(size: 16, weight: .semibold)).foregroundStyle(Color(s.pinned ? palette.accent : palette.muted)).frame(width: 48, height: 48).contentShape(.rect) }
                        .accessibilityLabel(s.pinned ? "Pinned. Let Soma move it" : "Pin it to this time")
                }
                .buttonStyle(.plain)
            }
        }
    }

    // MARK: The rest

    @ViewBuilder private var advanced: some View {
        VStack(alignment: .leading, spacing: 20) {
            Button { withAnimation(.snappy(duration: 0.25)) { more.toggle() } } label: { HStack(spacing: 8) { Image(systemName: "chevron.right").font(.system(size: 13, weight: .semibold)).rotationEffect(.degrees(more ? 90 : 0)); Text("Priority, days and steps") } }.buttonStyle(TextButton()).accessibilityValue(more ? "Open" : "Closed")
            if more {
                Labeled(title: "Priority", note: draft.priority == nil ? live.map { "Soma goes by \($0.why)." } ?? "Soma goes by the due date, what it’s worth and your grade." : draft.priority == .high ? "Goes as early as it can, unless something else would be late." : nil) {
                    HStack(spacing: 6) {
                        Chip(name: "Automatic", on: draft.priority == nil) { draft.priority = nil }
                        ForEach(Priority.allCases, id: \.self) { p in Chip(name: p.name, on: draft.priority == p) { draft.priority = p } }
                    }
                    .minimumScaleFactor(0.8)
                }
                Labeled(title: "Days to work on it", note: draft.from == nil && draft.until == nil ? "Soma picks the days, finishing a day early if it can." : "Study blocks stay between these days.") {
                    HStack(spacing: 10) { dayPick("From", $draft.from); dayPick("Until", $draft.until); Spacer(minLength: 0) }
                }
                StepsEditor(steps: $draft.steps, parts: live?.parts ?? [])
                if draft.steps.isEmpty {
                    Labeled(title: "Sittings", note: draft.count.map { "\($0) of \(Length.short(minutes: max(5, Int((Double(draft.minutes) / Double($0) / 5).rounded()) * 5)))." } ?? "Soma splits it for you.") {
                        ScrollView(.horizontal) { HStack(spacing: 8) { Chip(name: "Automatic", on: draft.count == nil) { draft.count = nil }; ForEach(1...8, id: \.self) { n in Chip(name: "\(n)", on: draft.count == n) { draft.count = n } } } }.scrollIndicators(.hidden).scrollClipDisabled()
                    }
                }
            }
        }
    }
    private func dayPick(_ name: String, _ value: Binding<String?>) -> some View {
        Group {
            if let v = value.wrappedValue, let d = Moment.noon(of: v) {
                HStack(spacing: 2) {
                    DatePicker(name, selection: Binding(get: { d }, set: { value.wrappedValue = Moment.day($0) }), in: Calendar.current.startOfDay(for: Date())..., displayedComponents: .date).labelsHidden()
                    Button { value.wrappedValue = nil } label: { Image(systemName: "xmark.circle.fill").foregroundStyle(Color(palette.muted)).frame(width: 32, height: 44) }.buttonStyle(.plain).accessibilityLabel("Clear \(name.lowercased())")
                }
            } else { Button { value.wrappedValue = Moment.day(name == "From" ? Date() : due) } label: { Text("\(name) any day") }.buttonStyle(SoftButton(small: true)) }
        }
    }

    private func foot(_ t: WorkTask) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            if model.canFocus(t) { Button { dismiss(); model.focus(on: t) } label: { Label("Focus on it now", systemImage: "play.fill") }.buttonStyle(SoftButton(wide: true)).padding(.bottom, 6) }
            if t.managed { Button("Stop scheduling it") { Task { await model.work.schedule(t, false) } }.buttonStyle(TextButton()) }
            Button("Delete task") { deleting = true }.buttonStyle(TextButton(danger: true))
                .confirmationDialog("Delete “\(t.title)” for good?", isPresented: $deleting, titleVisibility: .visible) { Button("Delete task", role: .destructive) { dismiss(); Task { await model.work.delete(t) } } } message: { Text("It comes off your plan and your list. Time you already studied stays in Insights.") }
        }
    }

    private func save() {
        naming = false; busy = true; problem = nil
        draft.due = TaskDraft.local(due)
        Task {
            problem = await model.work.save(draft)
            busy = false
            if problem == nil { saved(); dismiss() }
        }
    }
}

/// The parts of a task, in order, each with its own length.
private struct StepsEditor: View {
    @Environment(\.palette) private var palette
    @Binding var steps: [WorkTask.Step]
    let parts: [WorkTask.Step]
    @FocusState private var field: String?
    var body: some View {
        Labeled(title: "Steps", note: steps.isEmpty ? (parts.isEmpty ? "Name the parts and each gets its own time." : "Soma split this into \(parts.count) sittings. Name them and they become steps.") : "Each gets its own time, in this order. \(Length.short(minutes: steps.reduce(0) { $0 + $1.minutes })) in all.") {
            VStack(alignment: .leading, spacing: 4) {
                if !steps.isEmpty {
                    VStack(spacing: 0) {
                        ForEach(steps.indices, id: \.self) { i in
                            if i > 0 { Line() }
                            HStack(spacing: 6) {
                                Button { steps[i].done.toggle() } label: { Image(systemName: steps[i].done ? "checkmark.circle.fill" : "circle").font(.system(size: 21)).foregroundStyle(Color(steps[i].done ? palette.accent : palette.muted)).frame(width: 36, height: 44) }.accessibilityLabel(steps[i].done ? "Step \(i + 1) is done" : "Mark step \(i + 1) done")
                                TextField("Step \(i + 1)", text: $steps[i].title).font(.dm(16)).focused($field, equals: steps[i].id).submitLabel(.next).onSubmit { if i == steps.count - 1 { add() } else { field = steps[i + 1].id } }
                                Menu { ForEach([10, 15, 20, 30, 45, 60, 90, 120, 180], id: \.self) { m in Button(Length.short(minutes: m)) { steps[i].minutes = m } } } label: { Text(Length.short(minutes: steps[i].minutes)).font(.dm(14, .semibold)).foregroundStyle(Color(palette.accent)).frame(minWidth: 44, minHeight: 44) }.accessibilityLabel("Length of step \(i + 1), \(Length.spoken(minutes: steps[i].minutes))")
                                Menu {
                                    if i > 0 { Button { steps.swapAt(i, i - 1) } label: { Label("Move up", systemImage: "arrow.up") } }
                                    if i < steps.count - 1 { Button { steps.swapAt(i, i + 1) } label: { Label("Move down", systemImage: "arrow.down") } }
                                    Button(role: .destructive) { steps.remove(at: i) } label: { Label("Remove", systemImage: "trash") }
                                } label: { Image(systemName: "ellipsis").foregroundStyle(Color(palette.muted)).frame(width: 36, height: 44) }.accessibilityLabel("More for step \(i + 1)")
                            }
                            .padding(.leading, 8).padding(.trailing, 4).buttonStyle(.plain)
                        }
                    }
                    .modifier(Surface(radius: 12))
                }
                Button { if steps.isEmpty, !parts.isEmpty { steps = parts } else { add() } } label: { Label(steps.isEmpty && !parts.isEmpty ? "Name its \(parts.count) sittings" : "Add a step", systemImage: "plus") }.buttonStyle(TextButton())
            }
        }
    }
    private func add() { let s = WorkTask.Step(id: String(UUID().uuidString.lowercased().prefix(8)), title: "", minutes: steps.last?.minutes ?? 30); steps.append(s); field = s.id }
}

/// Another time for one sitting. It stays there: Soma places everything else around it.
struct MoveSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let sitting: WorkTask.Sitting, task: WorkTask
    @State private var start = Date()
    @State private var minutes = 30
    var body: some View {
        SheetFrame(title: "When", act: ("Save", start > Date(), false, { dismiss(); Task { await model.work.move(sitting, to: start, minutes: minutes, of: task) } })) {
            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    Labeled(title: "Starts", note: start <= Date() ? "Pick a time that hasn’t passed." : nil) { DatePicker("Starts", selection: $start, in: Date()..., displayedComponents: [.date, .hourAndMinute]).datePickerStyle(.compact).labelsHidden() }
                    Labeled(title: "How long", note: "It stays at this time, and Soma plans around it.") { LengthPick(minutes: $minutes, usual: [30, 45, 60, 90, 120]) }
                }
                .padding(20)
            }
        }
        .presentationDetents([.medium, .large])
        .onAppear { start = sitting.start; minutes = max(5, Int(sitting.end.timeIntervalSince(sitting.start) / 60)) }
    }
}
