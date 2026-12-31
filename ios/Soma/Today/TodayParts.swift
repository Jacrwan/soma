import SomaKit
import SwiftUI

/// Work Soma couldn't settle by itself, one thing at a time, with what to do about it right there.
struct NeedsYou: View {
    @Environment(\.accessibilityReduceMotion) private var still
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    let open: (TodayView.Sheet) -> Void
    var body: some View {
        let today = model.today2, c = today.changes
        // One goes out as the next one comes in from the side.
        ZStack(alignment: .top) {
            if let l = c?.loose.first {
                card(more: (c?.loose.count ?? 1) - 1) {
                    Text(l.title).font(.dm(16, .semibold)).fixedSize(horizontal: false, vertical: true)
                    Text(l.words).font(.dm(14)).foregroundStyle(Color(palette.secondary)).fixedSize(horizontal: false, vertical: true)
                } buttons: {
                    if let m = l.shorten { Button("Shorten to \(Length.short(minutes: m))") { Task { await today.shorten(l) } }.buttonStyle(SolidButton(small: true)) }
                    if let b = block(l) { Button("Change time") { open(.block(b)) }.buttonStyle(SoftButton(small: true)) } else { Button("Open tasks") { model.work.page = .tasks; model.tab = .work }.buttonStyle(SoftButton(small: true)) }
                    Button("Leave it") { Task { await today.leave(l) } }.buttonStyle(SoftButton(small: true))
                }
                .id(l.id).transition(slide)
            } else if let a = c?.ahead {
                card(more: 0) {
                    Text("\(Length.short(minutes: a.opened)) opened up today").font(.dm(16, .semibold))
                    Text(a.from.map { "Get ahead on \(a.title)? Its \(Say.day($0)) block would move to \(model.clock(a.start))." } ?? "\(a.title) doesn’t fit before it’s due. Put \(Length.short(minutes: Int(a.end.timeIntervalSince(a.start) / 60))) on it at \(model.clock(a.start))?").font(.dm(14)).foregroundStyle(Color(palette.secondary)).fixedSize(horizontal: false, vertical: true)
                } buttons: {
                    Button(a.from == nil ? "Add it today" : "Move it to today") { Task { await today.ahead(true) } }.buttonStyle(SolidButton(small: true))
                    Button("Not today") { Task { await today.ahead(false) } }.buttonStyle(SoftButton(small: true))
                }
                .transition(slide)
            }
        }
        .animation(.snappy(duration: 0.3), value: c?.loose.first?.id).animation(.snappy(duration: 0.3), value: c?.ahead == nil)
        .disabled(today.busy)
    }
    private var slide: AnyTransition { still ? .opacity : .asymmetric(insertion: .offset(x: 40).combined(with: .opacity), removal: .offset(x: -40).combined(with: .opacity)) }
    private func block(_ l: Changes.Loose) -> PlanBlock? { l.day.flatMap { model.plan?.day($0) }?.blocks.first { $0.id == l.blockId } }
    private func card(more: Int, @ViewBuilder words: () -> some View, @ViewBuilder buttons: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 3) { words() }.frame(maxWidth: .infinity, alignment: .leading)
                if more > 0 { Text("\(more) more").font(.dm(13)).foregroundStyle(Color(palette.muted)) }
            }
            Flow { buttons() }
        }
        .padding(.horizontal, 16).padding(.top, 14).padding(.bottom, 10).frame(maxWidth: .infinity, alignment: .leading).background(Color(palette.now), in: .rect(cornerRadius: 16))
        .accessibilityElement(children: .contain)
    }
}

/// Notifications, offered once, where the work they're about is. Not beside something that needs an answer, and not without a block to be nudged for.
struct NudgeOffer: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    let now: Date
    @State private var busy = false
    var body: some View {
        let c = model.today2.changes
        if model.reminders.offers, let c, c.loose.isEmpty, c.ahead == nil, model.plan?.days.prefix(2).contains(where: { $0.work.contains { !$0.done && ($0.start ?? .distantPast) > now } }) == true {
            VStack(alignment: .leading, spacing: 10) {
                VStack(alignment: .leading, spacing: 3) {
                    Text("Want a nudge when it’s time to study?").font(.dm(16, .semibold)).fixedSize(horizontal: false, vertical: true)
                    Text("On your Lock Screen, with buttons to start or move it. In the evening, a look at tomorrow, and a word before a streak ends.").font(.dm(14)).foregroundStyle(Color(palette.secondary)).fixedSize(horizontal: false, vertical: true)
                }
                Flow {
                    Button("Turn on") { busy = true; Task { let ok = await model.reminders.accept(); busy = false; model.nudged(ok) } }.buttonStyle(SolidButton(small: true))
                    Button("No thanks") { withAnimation(.snappy(duration: 0.3)) { model.reminders.decide() } }.buttonStyle(SoftButton(small: true))
                }
            }
            .padding(.horizontal, 16).padding(.top, 14).padding(.bottom, 10).frame(maxWidth: .infinity, alignment: .leading).background(Color(palette.now), in: .rect(cornerRadius: 16))
            .accessibilityElement(children: .contain).disabled(busy)
        }
    }
}

/// Side by side while they fit, then on the next line.
struct Flow: Layout {
    var space: CGFloat = 8
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let r = rows(proposal.width ?? .infinity, subviews)
        return CGSize(width: proposal.width ?? r.map(\.width).max() ?? 0, height: r.reduce(0) { $0 + $1.height } + space / 2 * CGFloat(max(0, r.count - 1)))
    }
    func placeSubviews(in b: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var y = b.minY
        for r in rows(b.width, subviews) {
            var x = b.minX
            for i in r.items { let s = subviews[i].sizeThatFits(.init(width: b.width, height: nil)); subviews[i].place(at: CGPoint(x: x, y: y + (r.height - s.height) / 2), proposal: .init(s)); x += s.width + space }
            y += r.height + space / 2
        }
    }
    private func rows(_ width: CGFloat, _ subviews: Subviews) -> [(items: [Int], width: CGFloat, height: CGFloat)] {
        var out: [(items: [Int], width: CGFloat, height: CGFloat)] = []
        for i in subviews.indices {
            let s = subviews[i].sizeThatFits(.init(width: width, height: nil))
            if var last = out.last, last.width + space + s.width <= width { last.items.append(i); last.width += space + s.width; last.height = max(last.height, s.height); out[out.count - 1] = last }
            else { out.append(([i], s.width, s.height)) }
        }
        return out
    }
}

/// "Soma moved 2 things", and the way to why.
struct Changed: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    let open: () -> Void
    var body: some View {
        if let c = model.today2.changes, let first = c.sentences.first {
            Button(action: open) {
                HStack(spacing: 10) {
                    VStack(alignment: .leading, spacing: 2) { ForEach(c.sentences.prefix(3), id: \.self) { Text($0).font(.dm(14)).foregroundStyle(Color(palette.secondary)).multilineTextAlignment(.leading) } }
                    Spacer(minLength: 4); Chevron()
                }
                .padding(.horizontal, 4).frame(minHeight: 44).contentShape(.rect)
            }
            .buttonStyle(.plain).accessibilityHint("Shows what moved and why").accessibilityLabel(first)
        }
    }
}

struct MovesSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    var body: some View {
        let today = model.today2
        SheetFrame(title: "What changed", leave: "Close") {
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    if let words = today.problem { Problem(words: words) }
                    let moves = today.changes?.moves ?? []
                    if moves.isEmpty { Nothing(icon: "calendar-check", title: "Nothing moved", words: "When a class lands on your study time or something isn’t finished, Soma moves it and says so here.") }
                    ForEach(days(moves), id: \.name) { d in
                        Group2(d.name) {
                            ForEach(d.moves) { m in
                                if m.id != d.moves.first?.id { Line() }
                                HStack(alignment: .top, spacing: 10) {
                                    VStack(alignment: .leading, spacing: 3) {
                                        Text(m.title).font(.dm(16, .medium)).fixedSize(horizontal: false, vertical: true)
                                        Text(where_(m)).font(.dm(14)).foregroundStyle(Color(palette.text))
                                        Text(m.why).font(.dm(13)).foregroundStyle(Color(palette.secondary)).fixedSize(horizontal: false, vertical: true)
                                    }
                                    .frame(maxWidth: .infinity, alignment: .leading).accessibilityElement(children: .combine)
                                    if m.undone { Text("Undone").font(.dm(14)).foregroundStyle(Color(palette.muted)).frame(minHeight: 44) }
                                    else if m.canUndo { Button("Undo") { Task { await today.undo(m) } }.buttonStyle(TextButton()).disabled(today.busy).accessibilityLabel("Undo moving \(m.title)") }
                                }
                                .padding(.leading, 16).padding(.trailing, 14).padding(.vertical, 12)
                            }
                        }
                    }
                }
                .padding(16)
            }
        }
        .task { await today.loadChanges() }
    }
    private func days(_ moves: [Changes.Move]) -> [(name: String, moves: [Changes.Move])] {
        moves.reduce(into: []) { list, m in let n = Say.capital(Say.day(m.at)); if list.last?.name == n { list[list.count - 1].moves.append(m) } else { list.append((n, [m])) } }
    }
    private func where_(_ m: Changes.Move) -> String {
        switch (m.from, m.to) {
        case (let f?, let t?): "\(Say.capital(Say.day(f))) \(Say.clock(f)) to \(Calendar.current.isDate(f, inSameDayAs: t) ? "" : "\(Say.day(t)) ")\(Say.clock(t))"
        case (nil, let t?): "Put at \(Say.when(t))"
        case (let f?, nil): "Was \(Say.when(f))"
        default: ""
        }
    }
}

/// Who's studying right now, and how the race stands. Only when there's something to say.
struct People: View {
    @Environment(AppModel.self) private var model
    @Environment(\.colorScheme) private var scheme
    @Environment(\.palette) private var palette
    var body: some View {
        let t = model.together, on = t.friends.value?.studying ?? [], race = t.race.value.flatMap { r in let p = r.week ?? r.whole; return p.score != nil ? p : nil }
        if !on.isEmpty || race != nil {
            VStack(spacing: 0) {
                if !on.isEmpty {
                    Button { t.page = .friends; model.tab = .together } label: {
                        Row(title: names(on), detail: on.count == 1 ? "\(on[0].subject ?? "Studying") right now" : "Studying right now") {
                            HStack(spacing: -10) { ForEach(on.prefix(3)) { Face(name: $0.name, size: 34).overlay(Circle().stroke(Color(palette.card), lineWidth: 2)) } }
                        } tail: { Chevron() }
                    }
                    .buttonStyle(RowPress())
                }
                if let race {
                    if !on.isEmpty { Line() }
                    Button { t.page = .race; model.tab = .together } label: {
                        VStack(alignment: .leading, spacing: 8) {
                            HStack { Text(race.heading).font(.dm(16)).multilineTextAlignment(.leading).frame(maxWidth: .infinity, alignment: .leading); Chevron() }
                            if let schools = t.race.value?.schools, schools.count == 2, race.score != nil {
                                GeometryReader { box in HStack(spacing: 3) { Color(schools[0].tint.fill(dark: scheme == .dark)).frame(width: max(8, (box.size.width - 3) * race.leftShare)).clipShape(.capsule); Color(schools[1].tint.fill(dark: scheme == .dark)).clipShape(.capsule) } }.frame(height: 6).accessibilityHidden(true)
                            }
                        }
                        .padding(.horizontal, 16).padding(.vertical, 13).contentShape(.rect)
                    }
                    .buttonStyle(RowPress())
                }
            }
            .modifier(Surface())
        }
    }
    private func names(_ p: [Person]) -> String { p.count > 3 ? "\(p[0].name), \(p[1].name) and \(p.count - 2) more" : p.map(\.name).formatted(.list(type: .and)) }
}

/// The task they just made, so it's here at once even when its time is on another day. On today's plan it already shows.
struct JustAdded: View {
    @Environment(AppModel.self) private var model
    var body: some View {
        let planned = model.work.tasks?.all.first { $0.id == model.work.added }?.sittings.contains { Calendar.current.isDateInToday($0.start) } ?? false
        if !planned, let new = model.work.deadlines?.items.first(where: { $0.taskId != nil && $0.taskId == model.work.added && $0.status != .done && $0.due != nil }) { Group2("Just added") { DueRows(items: [new]) } }
    }
}

/// The next things due, straight from Deadlines.
struct DueSoon: View {
    @Environment(AppModel.self) private var model
    var body: some View {
        let now = Date(), soon = (model.work.deadlines?.items ?? []).filter { $0.status != .done && !$0.unsorted && ($0.due.map { $0 > Calendar.current.date(byAdding: .day, value: -7, to: now)! && $0 < Calendar.current.date(byAdding: .day, value: 7, to: now)! } ?? false) }.sorted { $0.due! < $1.due! }
        if !soon.isEmpty {
            Group2(title: "Due soon") { Button("All deadlines") { model.work.page = .deadlines; model.tab = .work }.buttonStyle(TextButton()).frame(height: 24) } rows: { DueRows(items: Array(soon.prefix(4))) }
        }
    }
}
struct DueThatDay: View {
    @Environment(AppModel.self) private var model
    let day: String
    var body: some View {
        let due = (model.work.deadlines?.items ?? []).filter { $0.status != .done && !$0.unsorted && $0.due.map { Moment.day($0) == day } ?? false }
        if !due.isEmpty { Group2("Due that day") { DueRows(items: due) } }
    }
}
private struct DueRows: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    let items: [Deadlines.Item]
    var body: some View {
        ForEach(items) { i in
            if i.id != items.first?.id { Line(inset: 52) }
            HStack(spacing: 4) {
                CheckMark(done: i.status == .done, color: i.color, name: i.title) { Task { await model.work.set(.done, for: i) } }
                VStack(alignment: .leading, spacing: 2) {
                    Text(i.title).font(.dm(16)).lineLimit(2)
                    Text(when(i)).font(.dm(13)).foregroundStyle(Color(i.due! < Date() ? palette.danger : palette.secondary)).lineLimit(1)
                }
                .padding(.vertical, 10).frame(maxWidth: .infinity, alignment: .leading).accessibilityElement(children: .combine)
            }
            .padding(.leading, 4).padding(.trailing, 14)
        }
    }
    private func when(_ i: Deadlines.Item) -> String {
        let d = i.due!, day = d < Date() ? "Was due \(Say.day(d))" : Say.capital(Say.day(d))
        return "\(day)\(i.allDay || d < Date() ? "" : ", \(Say.clock(d))") · \(i.course)"
    }
}

/// Small things kept up, a week at a time.
struct HabitsCard: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    let edit: () -> Void
    var body: some View {
        if let h = model.today2.habits {
            if h.items.isEmpty {
                Button(action: edit) { Row(title: "Start a habit", detail: "Gym, sleep, a daily review: tap it off each day") { Icon("repeat").foregroundStyle(Color(palette.accent)) } tail: { Chevron() } }.buttonStyle(RowPress()).modifier(Surface())
            } else {
                Group2(title: "Habits") { Button("Edit", action: edit).buttonStyle(TextButton()).frame(height: 24).accessibilityLabel("Edit habits") } rows: { ForEach(h.items) { i in if i.id != h.items.first?.id { Line() }; row(i, h.week) } }
            }
        }
    }
    private func row(_ i: Habits.Habit, _ week: [String]) -> some View {
        let today = Moment.day(Date()), n = i.count(in: week), met = n >= i.perWeek
        return VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .firstTextBaseline) {
                Text(i.title).font(.dm(16)).lineLimit(2).frame(maxWidth: .infinity, alignment: .leading)
                Text(met ? "\(n) of \(i.perWeek), done" : "\(n) of \(i.perWeek)").font(.dm(13, met ? .semibold : .regular)).monospacedDigit().foregroundStyle(Color(met ? palette.success : palette.secondary))
            }
            HStack(spacing: 0) {
                ForEach(week, id: \.self) { d in
                    let on = i.done.contains(d), later = d > today, name = Moment.noon(of: d) ?? Date()
                    Button { Task { await model.today2.toggle(i, d) } } label: {
                        ZStack {
                            Circle().fill(Color(on ? palette.fill : palette.raised).opacity(later ? 0.5 : 1)).overlay { if d == today, !on { Circle().strokeBorder(Color(palette.accent), lineWidth: 1.5) } }
                            DrawnCheck(on: on).foregroundStyle(Color(palette.onFill))
                            if !on { Text(name.formatted(.dateTime.weekday(.narrow))).font(.system(size: 12, weight: .medium)).foregroundStyle(Color(later ? palette.muted : palette.secondary)) }
                        }
                        .frame(width: 32, height: 32).frame(maxWidth: .infinity, minHeight: 44).contentShape(.rect)
                    }
                    .disabled(later).accessibilityLabel("\(i.title), \(name.formatted(.dateTime.weekday(.wide)))").accessibilityAddTraits(on ? [.isSelected] : [])
                }
            }
            .buttonStyle(.plain).padding(.horizontal, -6)
        }
        .padding(.horizontal, 16).padding(.top, 12).padding(.bottom, 4)
    }
}

struct HabitsSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    @State private var title = ""
    @State private var times = 3
    @State private var editing: String?
    @State private var problem: String?
    @State private var busy = false
    @FocusState private var naming: Bool
    var body: some View {
        let h = model.today2.habits
        SheetFrame(title: "Habits", leave: "Close") {
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    if let problem { Problem(words: problem) }
                    if editing != nil || h?.room != false {
                        VStack(alignment: .leading, spacing: 14) {
                            TextField("Gym, in bed by midnight…", text: $title).focused($naming).submitLabel(.done).onSubmit(save).modifier(InputBox(on: naming))
                            HStack { Text("\(times == 7 ? "Every day" : "\(times) time\(times == 1 ? "" : "s") a week")").font(.dm(16)).monospacedDigit(); Spacer(); Stepper("Times a week", value: $times, in: 1...7).labelsHidden() }.accessibilityElement(children: .combine)
                            HStack(spacing: 10) {
                                Button(editing == nil ? "Add habit" : "Save", action: save).buttonStyle(SolidButton()).disabled(busy || title.trimmingCharacters(in: .whitespaces).isEmpty)
                                if editing != nil { Button("Cancel", action: clear).buttonStyle(SoftButton()) }
                            }
                        }
                    }
                    if let items = h?.items, !items.isEmpty {
                        Group2("Yours", note: h?.room == false ? "Eight habits is the most Soma keeps." : nil) {
                            ForEach(items) { i in
                                if i.id != items.first?.id { Line() }
                                HStack(spacing: 0) {
                                    Row(title: i.title, detail: i.perWeek == 7 ? "Every day" : "\(i.perWeek) time\(i.perWeek == 1 ? "" : "s") a week") { EmptyView() } tail: { EmptyView() }
                                    Menu {
                                        Button { editing = i.id; title = i.title; times = i.perWeek; naming = true } label: { Label("Change", image: "pencil") }
                                        Button(role: .destructive) { Task { problem = await model.today2.remove(habit: i.id); if editing == i.id { clear() } } } label: { Label("Remove", image: "trash-2") }
                                    } label: { Icon("ellipsis").foregroundStyle(Color(palette.muted)).frame(width: 48, height: 48).contentShape(.rect) }.accessibilityLabel("More for \(i.title)")
                                }
                            }
                        }
                    }
                }
                .padding(16)
            }
        }
        .presentationDetents([.medium, .large]).onAppear { if h?.items.isEmpty != false { naming = true } }
    }
    private func clear() { editing = nil; title = ""; times = 3; naming = false }
    private func save() {
        guard !busy, !title.trimmingCharacters(in: .whitespaces).isEmpty else { return }
        busy = true
        Task { problem = await model.today2.save(habit: editing, title, times); busy = false; if problem == nil { Tap.light(); clear() } }
    }
}

/// Get it out of your head now, sort it later.
struct BrainDump: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    let task: (DumpItem) -> Void
    @State private var text = ""
    @State private var busy = false
    @FocusState private var writing: Bool
    var body: some View {
        if let items = model.today2.dump {
            Group2("Brain dump") {
                HStack(spacing: 6) {
                    TextField("What’s on your mind?", text: $text, axis: .vertical).font(.dm(16)).lineLimit(1...5).focused($writing).submitLabel(.done)
                        .onChange(of: text) { _, t in if t.hasSuffix("\n") { text = String(t.dropLast()); add() } }.padding(.vertical, 13)
                    if !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { Button(action: add) { Icon("circle-arrow-up-fill").font(.system(size: 28)).foregroundStyle(Color(palette.fill)).frame(width: 44, height: 44) }.buttonStyle(.plain).disabled(busy).accessibilityLabel("Keep it") }
                }
                .padding(.leading, 16).padding(.trailing, 6).frame(minHeight: 50)
                ForEach(items) { i in
                    Line()
                    HStack(spacing: 0) {
                        Text(i.text).font(.dm(15)).padding(.vertical, 12).frame(maxWidth: .infinity, alignment: .leading)
                        Button { task(i) } label: { Icon("calendar-plus").font(.system(size: 16)).foregroundStyle(Color(palette.accent)).frame(width: 44, height: 44).contentShape(.rect) }.accessibilityLabel("Make “\(i.text)” a task")
                        Button { Task { await model.today2.drop(i) } } label: { Icon("x").font(.system(size: 13, weight: .semibold)).foregroundStyle(Color(palette.muted)).frame(width: 44, height: 44).contentShape(.rect) }.accessibilityLabel("Clear “\(i.text)”")
                    }
                    .padding(.leading, 16).padding(.trailing, 4).buttonStyle(.plain)
                }
            }
        }
    }
    private func add() {
        let words = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !words.isEmpty, !busy else { return }
        busy = true
        Task { if await model.today2.jot(words) { text = "" }; busy = false }
    }
}
