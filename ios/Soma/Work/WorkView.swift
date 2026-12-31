import SomaKit
import SwiftUI

/// Everything there is to do: tasks in the order Soma takes them, what's due by day, and how each course is going.
struct WorkView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    @State private var adding = false
    @State private var path: [String] = []

    var body: some View {
        @Bindable var work = model.work
        NavigationStack(path: $path) {
            Group {
                switch work.page {
                case .tasks: TasksPage(add: { adding = true })
                case .deadlines: DeadlinesPage()
                case .grades: GradesPage(open: { path = [$0] })
                }
            }
            .background(Color(palette.background).ignoresSafeArea())
            .tabTop("Work") { TopButton(name: "Add a task", icon: "plus") { adding = true } }
                under: { Segments(pages: [(WorkModel.Page.tasks, "Tasks", 0), (.deadlines, "Deadlines", 0), (.grades, "Grades", 0)], pick: $work.page) }
            .navigationDestination(for: String.self) { CourseGradesView(key: $0) }
        }
        .sheet(isPresented: $adding) { TaskSheet(task: nil) }
        .task(id: work.page) { await work.load() }
    }
}

// MARK: - Tasks

private struct TasksPage: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    let add: () -> Void
    @State private var open: WorkTask?
    @State private var course: String?
    @State private var show = "all"
    @State private var ordering = false

    private func fits(_ t: WorkTask) -> Bool { (course == nil || t.courseId == course) && (show == "all" || t.status.rawValue == show) }

    var body: some View {
        let work = model.work
        List {
            if let words = work.problem { Problem(words: words, action: ("Try again", { Task { await work.loadTasks() } })).plainRow() }
            if let tasks = work.tasks {
                let dated = tasks.dated.filter(fits), undated = tasks.undated.filter(fits)
                if tasks.all.isEmpty { Nothing(icon: "checklist", title: "Nothing to do", words: "Add something you have to do and Soma finds time for it before it’s due.", action: ("Add a task", add)).plainRow() }
                else {
                    filters(tasks).plainRow()
                    if dated.isEmpty && undated.isEmpty { Text("Nothing here with this filter.").font(.dm(15)).foregroundStyle(Color(palette.secondary)).padding(.vertical, 12).plainRow() }
                    if !dated.isEmpty { section("With a due date", dated, note: ordering ? "Drag to say what goes first." : nil, canMove: true) }
                    if !undated.isEmpty { section("No due date", undated, note: nil, canMove: false) }
                }
            } else if work.problem == nil { WaitingRows(words: "Loading your tasks", rows: 7).plainRow() }
        }
        .listStyle(.insetGrouped).listSectionSpacing(20).scrollContentBackground(.hidden).contentMargins(.top, 12, for: .scrollContent).environment(\.defaultMinListRowHeight, 0)
        .environment(\.editMode, .constant(ordering ? .active : .inactive))
        .refreshable { await work.loadTasks() }
        .sheet(item: $open) { TaskSheet(task: $0) }
    }

    private func filters(_ tasks: Work) -> some View {
        ScrollView(.horizontal) {
            HStack(spacing: 8) {
                Menu {
                    Picker("Show", selection: $show) { Text("Everything").tag("all"); Text("Has a time").tag("scheduled"); Text("No time yet").tag("none"); Text("Missed").tag("missed") }
                } label: { label(["all": "Everything", "scheduled": "Has a time", "none": "No time yet", "missed": "Missed"][show]!, "line.3.horizontal.decrease", on: show != "all") }
                Menu {
                    Picker("Course", selection: $course) { Text("All courses").tag(String?.none); ForEach(tasks.courses) { Text($0.name).tag(String?.some($0.id)) } }
                } label: { label(tasks.courses.first { $0.id == course }?.name ?? "All courses", "book", on: course != nil) }
                if tasks.dated.count > 1 {
                    Button { withAnimation(.snappy) { ordering.toggle(); if ordering { course = nil; show = "all" } } } label: { label(ordering ? "Done ordering" : "Change order", ordering ? "checkmark" : "arrow.up.arrow.down", on: ordering) }
                }
            }
        }
        .scrollIndicators(.hidden).scrollClipDisabled().buttonStyle(.plain)
    }
    private func label(_ name: String, _ icon: String, on: Bool) -> some View {
        HStack(spacing: 6) { Image(systemName: icon).font(.system(size: 12, weight: .semibold)); Text(name).font(.dm(14, .medium)).lineLimit(1) }
            .foregroundStyle(Color(on ? palette.onFill : palette.text)).padding(.horizontal, 13).frame(minHeight: 36).background(Color(on ? palette.fill : palette.raised), in: .capsule).frame(minHeight: 44).contentShape(.rect)
    }

    private func section(_ title: String, _ rows: [WorkTask], note: String?, canMove: Bool) -> some View {
        Section {
            ForEach(rows) { t in
                TaskRow(task: t, ordering: ordering) { open = t }
                    .listRowInsets(EdgeInsets()).listRowBackground(Color(palette.card)).listRowSeparatorTint(Color(palette.border)).alignmentGuide(.listRowSeparatorLeading) { _ in 48 }
                    .moveDisabled(!canMove || !ordering).deleteDisabled(true)
            }
            .onMove { from, to in
                guard let i = from.first else { return }
                let task = rows[i], place = to > i ? to - 1 : to
                if place != i { Task { await model.work.move(task, to: place) } }
            }
        } header: {
            HStack(alignment: .firstTextBaseline) {
                Text(title).font(.dm(16, .semibold)).foregroundStyle(Color(palette.text)).textCase(nil)
                Text("\(rows.count)").font(.dm(14)).monospacedDigit().foregroundStyle(Color(palette.muted)).accessibilityHidden(true)
                Spacer()
                if let note { Text(note).font(.dm(13)).foregroundStyle(Color(palette.muted)).textCase(nil) }
            }
            .padding(.bottom, 6).listRowInsets(EdgeInsets(top: 0, leading: 4, bottom: 0, trailing: 4))
        }
    }
}
extension View {
    /// A list row that is just what's in it.
    func plainRow() -> some View { listRowInsets(EdgeInsets()).listRowBackground(Color.clear).listRowSeparator(.hidden) }
}

struct TaskRow: View {
    @Environment(AppModel.self) private var model
    @Environment(FocusTimer.self) private var timer
    @Environment(\.palette) private var palette
    let task: WorkTask
    var ordering = false
    let open: () -> Void

    var body: some View {
        HStack(alignment: .top, spacing: 4) {
            CheckMark(done: model.work.finishing.contains(task.id), color: task.color, name: task.title) { Task { await model.work.done(task) } }.disabled(ordering)
            Button(action: open) {
                HStack(alignment: .top, spacing: 8) {
                    VStack(alignment: .leading, spacing: 3) {
                        Text(task.title).font(.dm(16, .medium)).multilineTextAlignment(.leading).lineLimit(3)
                        Text(about).font(.dm(13)).foregroundStyle(Color(palette.secondary)).lineLimit(2).multilineTextAlignment(.leading)
                        if let p = plan { Label(p.words, systemImage: p.icon).font(.dm(13, .medium)).foregroundStyle(Color(p.bad ? palette.danger : palette.secondary)).labelStyle(TightLabel()).lineLimit(1) }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    Bars(level: task.level, set: task.priority != nil).padding(.top, 4)
                }
                .padding(.vertical, 11).contentShape(.rect)
            }
            .buttonStyle(.plain).disabled(ordering).accessibilityHint("Opens its details")
        }
        .padding(.leading, 4).padding(.trailing, 16).frame(minHeight: 60)
        .swipeActions(edge: .leading) { Button { Task { await model.work.done(task) } } label: { Label("Done", systemImage: "checkmark") }.tint(Color(palette.success)) }
        .swipeActions(edge: .trailing, allowsFullSwipe: false) { if model.canFocus(task) { Button { model.focus(on: task) } label: { Label("Focus", systemImage: "play.fill") }.tint(Color(palette.fill)) } }
        .contextMenu {
            if model.canFocus(task) { Button { model.focus(on: task) } label: { Label("Focus on it", systemImage: "play") } }
            Button { Task { await model.work.done(task) } } label: { Label("Mark done", systemImage: "checkmark.circle") }
            Menu { PriorityPick(task: task) } label: { Label("Priority", systemImage: "chart.bar") }
            if !task.managed && task.sittings.isEmpty { Button { Task { await model.work.schedule(task) } } label: { Label("Find time for it", systemImage: "calendar.badge.plus") } }
        }
    }

    private var about: String {
        var parts = [task.course]
        if let due = task.due { parts.append((task.isOverdue(at: Date()) ? "Was due " : "Due ") + Say.day(due) + (task.dueHasTime && !(Calendar.current.component(.hour, from: due) == 23 && Calendar.current.component(.minute, from: due) == 59) ? ", \(Say.clock(due))" : "")) }
        if task.left > 0 { parts.append("\(Length.short(minutes: task.left)) left") }
        if !task.steps.isEmpty { parts.append("\(task.steps.filter(\.done).count) of \(task.steps.count) steps") }
        return parts.joined(separator: " · ")
    }
    private var plan: (words: String, icon: String, bad: Bool)? {
        if task.short > 0 { return ("\(Length.short(minutes: task.short)) doesn’t fit\(task.finishBy.map { " by \(Say.day($0))" } ?? "")", "exclamationmark.triangle", true) }
        if let next = task.sittings.first { return ("\(Say.capital(Say.day(next.start))), \(Say.clock(next.start))\(task.sittings.count > 1 ? " and \(task.sittings.count - 1) more" : "")", next.pinned ? "pin" : "clock", false) }
        switch task.status {
        case .missed: return ("Missed\(task.statusAt.map { " \(Say.day($0))" } ?? "")", "arrow.uturn.forward", true)
        case .none where task.due == nil: return nil
        case .none: return (task.left == 0 ? "Its time is all in" : task.managed ? "Waiting for open time" : "Not scheduled", "clock.badge.questionmark", false)
        case .scheduled: return nil
        }
    }
}
struct TightLabel: LabelStyle {
    func makeBody(configuration: Configuration) -> some View { HStack(spacing: 5) { configuration.icon.font(.system(size: 11, weight: .semibold)); configuration.title } }
}
/// Three bars, like a signal: how much it matters. Lighter while Soma decides.
struct Bars: View {
    @Environment(\.palette) private var palette
    let level: Priority, set: Bool
    var body: some View {
        let on = level == .high ? 3 : level == .medium ? 2 : 1
        HStack(alignment: .bottom, spacing: 2) {
            ForEach(1...3, id: \.self) { i in RoundedRectangle(cornerRadius: 1).fill(Color(i <= on ? (level == .high ? palette.danger : palette.secondary) : palette.border).opacity(set || i > on ? 1 : 0.6)).frame(width: 3.5, height: 4 + CGFloat(i) * 3) }
        }
        .accessibilityElement().accessibilityLabel("\(level.name) priority\(set ? ", set by you" : "")")
    }
}
struct PriorityPick: View {
    @Environment(AppModel.self) private var model
    let task: WorkTask
    var body: some View {
        Picker("Priority", selection: Binding(get: { task.priority }, set: { p in Task { await model.work.set(p, for: task) } })) {
            Text("Automatic (\(task.autoPriority.name))").tag(Priority?.none)
            ForEach(Priority.allCases, id: \.self) { Text($0.name).tag(Priority?.some($0)) }
        }
    }
}

// MARK: - Deadlines

private struct DeadlinesPage: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    @State private var done = false
    @State private var course: String?
    @State private var news = false
    @State private var making: Deadlines.Item?
    @State private var linking = false

    var body: some View {
        let work = model.work
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 22) {
                if let words = work.problem { Problem(words: words, action: ("Try again", { Task { await work.loadDeadlines() } })) }
                if let d = work.deadlines {
                    if d.items.isEmpty { empty(d) } else { content(d) }
                } else if work.problem == nil { WaitingRows(words: "Loading your deadlines", rows: 7) }
            }
            .padding(.horizontal, 16).padding(.vertical, 14)
        }
        .refreshable { if work.deadlines?.linked == true { await work.readCanvas() } else { await work.loadDeadlines() } }
        .sheet(item: $making) { TaskSheet(task: nil, from: $0) }
        .sheet(isPresented: $linking) { CanvasLinkSheet() }
    }

    @ViewBuilder private func empty(_ d: Deadlines) -> some View {
        Nothing(icon: "calendar.badge.clock", title: "Nothing due", words: d.canvas ? "Canvas has nothing coming up. Work you add with a due date shows here too." : "Connect Canvas and every due date shows up here, or add your own.", action: d.canvas ? nil : ("Connect Canvas", { linking = true }))
    }

    @ViewBuilder private func content(_ d: Deadlines) -> some View {
        let courses = d.items.reduce(into: [(id: String, name: String, color: String?)]()) { list, i in if let id = i.courseId, !list.contains(where: { $0.id == id }) { list.append((id, i.course, i.color)) } }.sorted { $0.name < $1.name }
        ScrollView(.horizontal) {
            HStack(spacing: 8) {
                Chip(name: "To do", on: !done) { done = false }
                Chip(name: "Done", on: done) { done = true }
                if courses.count > 1 {
                    Color(palette.border).frame(width: 1, height: 22).padding(.horizontal, 2)
                    ForEach(courses, id: \.id) { c in Chip(name: c.name, color: c.color, on: course == c.id) { course = course == c.id ? nil : c.id } }
                }
            }
        }
        .scrollIndicators(.hidden).scrollClipDisabled()
        if !done, !d.changes.isEmpty { changes(d.changes) }
        if !d.canvas { Button { linking = true } label: { Row(title: "Connect Canvas", detail: "Your due dates come in by themselves") { Image(systemName: "link").foregroundStyle(Color(palette.accent)) } tail: { Chevron() } }.buttonStyle(RowPress()).modifier(Surface()) }
        let days = d.days(course: course, done: done)
        if days.isEmpty { Nothing(icon: done ? "tray" : "checkmark.circle", title: done ? "Nothing finished yet" : "All done", words: done ? "What you check off shows here." : "There’s nothing left to hand in.") }
        ForEach(days) { day in
            VStack(alignment: .leading, spacing: 8) {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Text(day.title).font(.dm(16, .semibold)).foregroundStyle(Color(day.late ? palette.danger : palette.text)).accessibilityAddTraits(.isHeader)
                    Text("\(day.items.count)").font(.dm(14)).monospacedDigit().foregroundStyle(Color(palette.muted))
                }
                .padding(.horizontal, 4)
                VStack(spacing: 0) { ForEach(day.items) { i in if i.id != day.items.first?.id { Line(inset: 48) }; row(i, late: day.late) } }.modifier(Surface())
            }
        }
        if !done, !d.unsorted.isEmpty {
            Group2("Do you hand these in?", note: "Soma can’t tell from the name. Work you hand in stays on this list.") {
                ForEach(d.unsorted) { i in
                    if i.id != d.unsorted.first?.id { Line() }
                    VStack(alignment: .leading, spacing: 6) {
                        Text(i.title).font(.dm(16, .medium)); Text([i.course, i.due.map { Say.capital(Say.day($0)) }].compactMap { $0 }.joined(separator: " · ")).font(.dm(13)).foregroundStyle(Color(palette.secondary))
                        HStack(spacing: 8) { Button("Yes") { Task { await work.sort(i, handIn: true) } }.buttonStyle(SoftButton(small: true)); Button("No, just work") { Task { await work.sort(i, handIn: false) } }.buttonStyle(SoftButton(small: true)) }
                    }
                    .padding(.horizontal, 16).padding(.vertical, 12).frame(maxWidth: .infinity, alignment: .leading)
                }
            }
        }
        if let at = d.readAt { Text("Canvas read \(at.formatted(.relative(presentation: .named))). Pull down to read it again.").font(.dm(13)).foregroundStyle(Color(palette.muted)).padding(.horizontal, 4) }
        if let words = d.problem { Problem(words: words) }
    }
    private var work: WorkModel { model.work }

    private func changes(_ list: [Deadlines.Change]) -> some View {
        VStack(spacing: 0) {
            Button { withAnimation(.snappy(duration: 0.25)) { news.toggle() } } label: {
                Row(title: "\(list.count) change\(list.count == 1 ? "" : "s") on Canvas this week") { Image(systemName: "bell").foregroundStyle(Color(palette.accent)) } tail: { Image(systemName: "chevron.down").font(.system(size: 13, weight: .semibold)).foregroundStyle(Color(palette.muted)).rotationEffect(.degrees(news ? 180 : 0)) }
            }
            .buttonStyle(RowPress()).accessibilityValue(news ? "Open" : "Closed")
            if news {
                ForEach(list) { c in
                    Line()
                    Row(title: c.title, detail: [c.course, c.what, c.detail].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " · ")) { Dot(color: c.color) } tail: { EmptyView() }
                }
            }
        }
        .modifier(Surface())
    }

    private func row(_ i: Deadlines.Item, late: Bool) -> some View {
        HStack(alignment: .top, spacing: 4) {
            CheckMark(done: i.status == .done, color: i.color, name: i.title) { Task { await work.set(i.status == .done ? .notStarted : .done, for: i) } }.padding(.top, 2)
            VStack(alignment: .leading, spacing: 3) {
                Text(i.title).font(.dm(16, .medium)).foregroundStyle(Color(i.status == .done ? palette.secondary : palette.text)).strikethrough(i.status == .done, color: Color(palette.muted)).lineLimit(3)
                Text([i.course, i.progress ?? (i.status == .inProgress ? "In progress" : nil), i.from == "Canvas" ? nil : i.from].compactMap { $0 }.joined(separator: " · ")).font(.dm(13)).foregroundStyle(Color(palette.secondary)).lineLimit(1)
            }
            .padding(.vertical, 11).frame(maxWidth: .infinity, alignment: .leading)
            if let due = i.due { Text(late ? due.formatted(.dateTime.month(.abbreviated).day()) : i.allDay ? "" : Say.clock(due)).font(.dm(13)).monospacedDigit().foregroundStyle(Color(late ? palette.danger : palette.secondary)).padding(.top, 13) }
            Menu {
                if i.taskId == nil, i.status != .done { Button { making = i } label: { Label("Find time for it", systemImage: "calendar.badge.plus") } }
                if i.exam, i.status != .done { Button { model.ask("Plan my review for “\(i.title)” in \(i.course)\(i.due.map { ", on \($0.formatted(.dateTime.weekday(.wide).month(.wide).day()))" } ?? "").") } label: { Label("Plan my review", systemImage: "sparkles") } }
                Picker("Where it stands", selection: Binding(get: { i.status }, set: { s in Task { await work.set(s, for: i) } })) { ForEach(Deadlines.Item.Status.allCases, id: \.self) { Text($0.name).tag($0) } }
                if let url = i.url { Link(destination: url) { Label("Open in \(i.from ?? "the browser")", systemImage: "arrow.up.right.square") } }
            } label: { Image(systemName: "ellipsis").font(.system(size: 15, weight: .semibold)).foregroundStyle(Color(palette.muted)).frame(width: 40, height: 44).contentShape(.rect) }
                .accessibilityLabel("More for \(i.title)")
        }
        .padding(.leading, 4).padding(.trailing, 4)
    }
}

// MARK: - Grades

private struct GradesPage: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    let open: (String) -> Void
    @State private var others = false

    var body: some View {
        let work = model.work
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                if let words = work.problem { Problem(words: words, action: ("Try again", { Task { await work.loadGrades() } })) }
                if let all = work.grades {
                    let starred = all.filter(\.starred), shown = starred.isEmpty ? all : starred, rest = starred.isEmpty ? [] : all.filter { !$0.starred }
                    if all.isEmpty { Nothing(icon: "graduationcap", title: "No courses yet", words: "Add your courses in You, and each one’s grade shows here.") }
                    else {
                        Group2(nil, note: starred.isEmpty && all.count > 1 ? "Hold a course to star it. Only starred ones stay at the top." : nil) { ForEach(shown) { c in if c.id != shown.first?.id { Line() }; row(c) } }
                        if !rest.isEmpty {
                            Button { withAnimation(.snappy(duration: 0.25)) { others.toggle() } } label: { HStack(spacing: 8) { Text(others ? "Hide the others" : "\(rest.count) other course\(rest.count == 1 ? "" : "s")"); Image(systemName: "chevron.down").font(.system(size: 12, weight: .semibold)).rotationEffect(.degrees(others ? 180 : 0)) } }.buttonStyle(TextButton())
                            if others { Group2 { ForEach(rest) { c in if c.id != rest.first?.id { Line() }; row(c) } } }
                        }
                    }
                } else if work.problem == nil { WaitingRows(words: "Loading your grades") }
            }
            .padding(.horizontal, 16).padding(.vertical, 18)
        }
        .refreshable { await work.loadGrades() }
    }

    private func row(_ c: CourseGrade) -> some View {
        Button { open(c.key) } label: {
            HStack(spacing: 14) {
                VStack(alignment: .leading, spacing: 3) {
                    if !c.code.isEmpty { Text(c.code).font(.dm(16, .semibold)) }
                    Text(c.title).font(.dm(c.code.isEmpty ? 16 : 13, c.code.isEmpty ? .semibold : .regular)).foregroundStyle(Color(c.code.isEmpty ? palette.text : palette.secondary)).lineLimit(2).multilineTextAlignment(.leading)
                    if c.big != nil { Meter(share: (c.percent ?? 0) / 100, color: Color(hex: c.color)).padding(.top, 5).padding(.trailing, 20) }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                VStack(alignment: .trailing, spacing: 1) {
                    if let big = c.big { Text(big).font(.dm(22, .semibold, relativeTo: .title2)).monospacedDigit(); if let small = c.small { Text(small).font(.dm(13)).monospacedDigit().foregroundStyle(Color(palette.secondary)) } }
                    else { Text("No scores yet").font(.dm(13)).foregroundStyle(Color(palette.muted)) }
                }
                Chevron()
            }
            .padding(.horizontal, 16).padding(.vertical, 14).contentShape(.rect)
        }
        .buttonStyle(RowPress())
        .contextMenu { Button { Task { await model.work.star(c) } } label: { Label(c.starred ? "Unstar" : "Star", systemImage: c.starred ? "star.slash" : "star") } }
        .accessibilityLabel("\(c.name), \(c.big.map { "\($0) \(c.small ?? "")" } ?? "no scores yet")")
    }
}
