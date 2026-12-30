import AuthenticationServices
import SomaKit
import SwiftUI

// MARK: - Courses

struct CoursesPage: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    @State private var got: Courses?
    @State private var problem: String?
    @State private var editing: Edit?
    struct Edit: Identifiable { var course: Courses.One?; var id: String { course?.id ?? "new" } }
    var body: some View {
        SettingPage(title: "Courses") {
            if let problem { Problem(words: problem) }
            if let c = got {
                let on = c.courses.filter { !$0.archived }, off = c.courses.filter(\.archived)
                if on.isEmpty { Nothing(icon: "books.vertical", title: "No courses yet", words: "Add the ones you’re taking, or connect Canvas and they come in by themselves.", action: ("Add a course", { editing = Edit() })) }
                else { Group2 { rows(on) } }
                if !off.isEmpty { Group2("Archived", note: "Off your plan and out of the way. Their study time still counts.") { rows(off) } }
            } else if problem == nil { WaitingRows(words: "Loading your courses") }
        }
        .toolbar { ToolbarItem(placement: .primaryAction) { Button { editing = Edit() } label: { Image(systemName: "plus") }.accessibilityLabel("Add a course") } }
        .sheet(item: $editing) { e in CourseSheet(course: e.course, colors: got?.colors ?? []) { got = $0; Task { await model.load() } } }
        .task { do { got = try await model.core.ask("courses") } catch { problem = DayModel.words(error) } }
    }
    private func rows(_ list: [Courses.One]) -> some View {
        ForEach(list) { c in
            if c.id != list.first?.id { Line(inset: 38) }
            Button { editing = Edit(course: c) } label: { Row(title: c.name, detail: [c.canvas ? "From Canvas" : nil, c.due > 0 ? "\(c.due) due ahead" : nil].compactMap { $0 }.joined(separator: " · ")) { Dot(color: c.color) } tail: { Chevron() } }.buttonStyle(RowPress())
        }
    }
}

private struct CourseSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    @Environment(\.dismiss) private var dismiss
    let course: Courses.One?, colors: [String]
    let changed: (Courses) -> Void
    struct Act: Encodable { var `do`: String; var id: String?; var name: String?; var color: String? }
    @State private var name = ""
    @State private var color: String?
    @State private var busy = false
    @State private var problem: String?
    @State private var deleting = false
    @FocusState private var naming: Bool
    var body: some View {
        SheetFrame(title: course == nil ? "New course" : "Course", act: (course == nil ? "Add" : "Save", !name.trimmingCharacters(in: .whitespaces).isEmpty, busy, { run(Act(do: course == nil ? "add" : "save", id: course?.id, name: name, color: color)) })) {
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    if let problem { Problem(words: problem) }
                    TextField("Biology 1A", text: $name).font(.dm(22, .semibold, relativeTo: .title2)).focused($naming).submitLabel(.done)
                    Labeled(title: "Color", note: course == nil && color == nil ? "Pick one, or Soma takes the next free color." : nil) {
                        LazyVGrid(columns: Array(repeating: GridItem(.flexible()), count: 6), spacing: 6) {
                            ForEach(colors, id: \.self) { c in
                                Swatch(hex: c, name: "Color \((colors.firstIndex(of: c) ?? 0) + 1)", on: color == c) { color = c; UISelectionFeedbackGenerator().selectionChanged() }
                            }
                        }
                    }
                    if let c = course {
                        VStack(alignment: .leading, spacing: 0) {
                            Button(c.archived ? "Bring it back" : "Archive it") { run(Act(do: c.archived ? "restore" : "archive", id: c.id)) }.buttonStyle(TextButton())
                            Button("Delete course") { deleting = true }.buttonStyle(TextButton(danger: true))
                                .confirmationDialog("Delete \(c.name)?", isPresented: $deleting, titleVisibility: .visible) { Button("Delete course", role: .destructive) { run(Act(do: "delete", id: c.id)) } } message: { Text("Its tasks and study time go with it. To keep them, archive it instead.") }
                        }
                        .disabled(busy)
                    }
                }
                .padding(20)
            }
        }
        .presentationDetents([.medium, .large])
        .onAppear { name = course?.name ?? ""; color = course?.color; naming = course == nil }
    }
    private func run(_ a: Act) { busy = true; Task { do { changed(try await model.core.ask("courseAct", a)); Tap.light(); dismiss() } catch { problem = DayModel.words(error) }; busy = false } }
}

private struct Swatch: View {
    let hex: String, name: String, on: Bool, pick: () -> Void
    var body: some View {
        Button(action: pick) {
            Circle().fill(Color(hex: hex)).frame(width: 36, height: 36)
                .overlay { if on { Image(systemName: "checkmark").font(.system(size: 15, weight: .bold)).foregroundStyle(.white) } }
                .frame(maxWidth: .infinity, minHeight: 48).contentShape(.rect)
        }
        .buttonStyle(.plain).accessibilityLabel(name).accessibilityAddTraits(on ? [.isSelected] : [])
    }
}

// MARK: - Study hours

struct HoursPage: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    @State private var was: Hours?
    @State private var now: Hours?
    @State private var busy = false
    @State private var problem: String?
    @State private var outside: [Outside] = []

    var body: some View {
        SettingPage(title: "Study hours") {
            if let problem { Problem(words: problem) }
            if let h = Binding($now) { content(h) } else if problem == nil { WaitingRows(words: "Loading your study hours", rows: 4) }
        }
        .toolbar { ToolbarItem(placement: .confirmationAction) { if now != was { Button(action: save) { if busy { ProgressView() } else { Text("Save").fontWeight(.semibold) } }.disabled(busy) } } }
        .navigationBarBackButtonHidden(busy)
        .sheet(isPresented: Binding(get: { !outside.isEmpty }, set: { if !$0 { outside = [] } })) { OutsideSheet(blocks: outside) }
        .task { guard now == nil else { return }; do { let h: Hours = try await model.core.ask("hours"); was = h; now = h } catch { problem = DayModel.words(error) } }
    }

    @ViewBuilder private func content(_ h: Binding<Hours>) -> some View {
        let v = h.wrappedValue
        Group2("Every day", note: v.off ? "Soma may plan work at any time of day." : v.end < v.start ? "Runs past midnight, until \(clock(v.end)) the next morning." : nil) {
            SwitchRow(title: "Keep study inside set hours", on: Binding(get: { !v.off }, set: { on in withAnimation(.snappy) { h.wrappedValue.off = !on } }))
            if !v.off {
                Line(); time("Earliest start", h.start); Line(); time("Latest end", h.end); Line()
                SwitchRow(title: "Let missed work run late", detail: v.late ? "It can move into the evening, past your latest end." : "What doesn’t fit inside your hours waits for you.", on: h.late)
            }
        }
        if !v.off {
            Group2("Day by day") {
                ForEach([1, 2, 3, 4, 5, 6, 0], id: \.self) { d in
                    if d != 1 { Line() }
                    DayRow(name: Calendar.current.weekdaySymbols[d], usual: .init(start: v.start, end: v.end), window: h.days[d])
                }
            }
        }
        Group2("Placing your work", note: "Soma never moves calendar events, pinned blocks, or anything you’ve started.") {
            menu("Finish", ["On the due day", "1 day early", "2 days early"][min(2, max(0, v.early))], h.early, [(0, "On the due day"), (1, "1 day early"), (2, "2 days early")]); Line()
            menu("Start working", spreads.first { $0.0 == v.spread }?.1 ?? "", h.spread, spreads); Line()
            menu("Most study in a day", most(v.most), h.most, [0, 120, 180, 240, 300, 360, 480].map { ($0, most($0)) }); Line()
            SwitchRow(title: "Schedule work from Canvas", detail: "Assignments get study time without you adding them.", on: h.imported)
        }
    }
    private func most(_ m: Int) -> String { m == 0 ? "No limit" : "\(m / 60) hours" }
    private let spreads = [("even", "A few days before"), ("early", "As soon as it can"), ("late", "As late as is safe")]
    private func menu<T: Hashable>(_ title: String, _ value: String, _ pick: Binding<T>, _ options: [(T, String)]) -> some View {
        Menu { Picker(title, selection: pick) { ForEach(options, id: \.0) { Text($0.1).tag($0.0) } } } label: {
            Row(title: title) { EmptyView() } tail: { Text(value).font(.dm(15)).foregroundStyle(Color(palette.accent)); Image(systemName: "chevron.up.chevron.down").font(.system(size: 11, weight: .semibold)).foregroundStyle(Color(palette.muted)) }
        }
        .buttonStyle(.plain).accessibilityLabel("\(title), \(value)")
    }
    private func time(_ title: String, _ hm: Binding<String>) -> some View {
        HStack { Text(title).font(.dm(16)); Spacer(); ClockPick(title: title, hm: hm) }.padding(.horizontal, 16).frame(minHeight: 52)
    }
    private func clock(_ hm: String) -> String { Say.clock(ClockPick.date(hm)) }
    private func save() {
        guard let h = now else { return }
        busy = true; problem = nil
        Task {
            do { let out: [Outside] = try await model.core.ask("saveHours", h); was = h; Tap.good(); model.toast = Toast(words: "Saved"); await model.load(); outside = out } catch { problem = DayModel.words(error) }
            busy = false
        }
    }

    private struct DayRow: View {
        @Environment(\.palette) private var palette
        let name: String, usual: Hours.Window
        @Binding var window: Hours.Window?
        @State private var open = false
        var body: some View {
            Button { withAnimation(.snappy(duration: 0.2)) { open.toggle() } } label: {
                Row(title: name) { EmptyView() } tail: {
                    Text(window.map { $0.off ? "No study" : "\(short($0.start)) to \(short($0.end))" } ?? "Usual hours").font(.dm(15)).foregroundStyle(Color(window == nil ? palette.muted : palette.accent))
                    Image(systemName: "chevron.right").font(.system(size: 13, weight: .semibold)).foregroundStyle(Color(palette.muted)).rotationEffect(.degrees(open ? 90 : 0))
                }
            }
            .buttonStyle(RowPress()).accessibilityValue(open ? "Open" : "Closed")
            if open {
                VStack(alignment: .leading, spacing: 8) {
                    HStack(spacing: 6) {
                        Chip(name: "Usual", on: window == nil) { window = nil }
                        Chip(name: "Its own hours", on: window.map { !$0.off } ?? false) { window = .init(start: usual.start, end: usual.end) }
                        Chip(name: "No study", on: window?.off == true) { window = .init(start: usual.start, end: usual.end, off: true) }
                    }
                    if let w = window, !w.off { HStack(spacing: 8) { ClockPick(title: "\(name) start", hm: Binding(get: { w.start }, set: { window?.start = $0 })); Text("to").foregroundStyle(Color(palette.secondary)); ClockPick(title: "\(name) end", hm: Binding(get: { w.end }, set: { window?.end = $0 })) }.font(.dm(15)) }
                }
                .padding(.horizontal, 16).padding(.bottom, 12).frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        private func short(_ hm: String) -> String { Say.clock(ClockPick.date(hm)).replacingOccurrences(of: ":00", with: Say.clock24 ? ":00" : "") }
    }
}
/// A time of day, kept as "HH:MM".
struct ClockPick: View {
    let title: String
    @Binding var hm: String
    static func date(_ hm: String) -> Date { let p = hm.split(separator: ":").compactMap { Int($0) }; return Calendar.current.date(bySettingHour: p.first ?? 9, minute: p.count > 1 ? p[1] : 0, second: 0, of: Date()) ?? Date() }
    var body: some View { DatePicker(title, selection: Binding(get: { Self.date(hm) }, set: { hm = DayModel.hm($0) }), displayedComponents: .hourAndMinute).labelsHidden() }
}

/// New hours leave some planned work outside them. It moves only if they say so.
private struct OutsideSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    @Environment(\.dismiss) private var dismiss
    let blocks: [Outside]
    @State private var picked: Set<String> = []
    @State private var busy = false
    @State private var problem: String?
    var body: some View {
        SheetFrame(title: "Outside your new hours", leave: "Leave them", act: ("Move \(picked.count)", !picked.isEmpty, busy, move)) {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    if let problem { Problem(words: problem) }
                    Text(blocks.count == 1 ? "This block was planned before you changed your hours." : "These \(blocks.count) blocks were planned before you changed your hours.").font(.dm(15)).foregroundStyle(Color(palette.secondary))
                    Group2 {
                        ForEach(blocks) { b in
                            if b.id != blocks.first?.id { Line() }
                            PickRow(b.title, detail: "\(Say.capital(Say.when(b.start)))\(b.pinned ? ", pinned" : "")", on: picked.contains(b.id)) { if picked.remove(b.id) == nil { picked.insert(b.id) } }
                        }
                    }
                }
                .padding(16)
            }
        }
        .presentationDetents([.medium, .large]).onAppear { picked = Set(blocks.filter { !$0.pinned }.map(\.id)) }
    }
    private func move() { busy = true; Task { do { let words: String = try await model.core.ask("moveIn", Array(picked)); model.toast = Toast(words: words); await model.load(); dismiss() } catch { problem = DayModel.words(error) }; busy = false } }
}

// MARK: - Google Calendar

/// Connecting Google Calendar and choosing which of its calendars Soma plans around. In setup and in You.
struct CalendarsSetup: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    @Environment(\.webAuthenticationSession) private var browser
    var connected: () -> Void = {}
    @State private var got: Calendars?
    @State private var busy = false
    @State private var problem: String?
    @State private var leaving: Calendars.Account?
    var body: some View {
        VStack(alignment: .leading, spacing: 22) {
            if let problem { Problem(words: problem) }
            if let c = got {
                if c.accounts.isEmpty {
                    VStack(alignment: .leading, spacing: 8) {
                        Text("Plan around your real life").font(.dm(20, .semibold, relativeTo: .title3))
                        Text("Soma plans study time around your classes, work and plans, so nothing lands on top of them. It only reads your calendar and never changes it.").font(.dm(15)).foregroundStyle(Color(palette.secondary)).fixedSize(horizontal: false, vertical: true)
                    }
                }
                ForEach(c.accounts) { a in
                    Group2(title: a.email, note: a.failed ? "Google didn’t answer. If this stays, disconnect it and connect it again." : nil) { Button("Disconnect") { leaving = a }.buttonStyle(TextButton(danger: true)).frame(height: 24).disabled(busy) } rows: {
                        ForEach(a.calendars) { k in
                            if k.id != a.calendars.first?.id { Line() }
                            Toggle(isOn: Binding(get: { k.on }, set: { on in pick(a, k, on) })) { HStack(spacing: 10) { Circle().fill(Color(hex: k.color)).frame(width: 10, height: 10); Text(k.name).font(.dm(16)).lineLimit(2) } }.tint(Color(palette.fill)).padding(.horizontal, 16).frame(minHeight: 52).disabled(a.failed)
                        }
                    }
                }
                if c.accounts.isEmpty { Button { connect() } label: { if busy { ProgressView().tint(Color(palette.onFill)) } else { Text("Connect Google Calendar") } }.buttonStyle(FillButton()).disabled(busy) }
                else if c.accounts.count < c.limit { Button { connect() } label: { if busy { ProgressView() } else { Text("Connect another account") } }.buttonStyle(SoftButton(wide: true)).disabled(busy) }
                else { Text("That’s as many Google accounts as Soma can read for you.").font(.dm(13)).foregroundStyle(Color(palette.muted)) }
            } else if problem == nil { ProgressView().frame(maxWidth: .infinity).padding(40) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .task { do { got = try await model.core.ask("calendars"); if got?.accounts.isEmpty == false { connected() } } catch { problem = DayModel.words(error) } }
        .confirmationDialog("Disconnect \(leaving?.email ?? "")?", isPresented: Binding(get: { leaving != nil }, set: { if !$0 { leaving = nil } }), titleVisibility: .visible, presenting: leaving) { a in
            Button("Disconnect", role: .destructive) { run { got = try await model.core.ask("calendarOff", a.id) } }
        } message: { _ in Text("Its events leave Soma. Your Google Calendar stays as it is.") }
    }
    private func pick(_ a: Calendars.Account, _ k: Calendars.One, _ on: Bool) {
        guard let i = got?.accounts.firstIndex(where: { $0.id == a.id }), let j = got?.accounts[i].calendars.firstIndex(where: { $0.id == k.id }) else { return }
        got?.accounts[i].calendars[j].on = on
        Task { do { try await model.core.tell("calendarPick", a.id, k.id, on); problem = nil } catch { got?.accounts[i].calendars[j].on = !on; problem = DayModel.words(error) } }
    }
    private func connect() {
        run {
            let page: String = try await model.core.ask("calendarAsk")
            guard let url = URL(string: page) else { throw SomaError.failed("page") }
            let back = try await browser.authenticate(using: url, callback: .customScheme(AccountClient.callbackScheme), additionalHeaderFields: [:])
            let q = URLComponents(url: back, resolvingAgainstBaseURL: false)?.queryItems ?? [], of = { (n: String) in q.first { $0.name == n }?.value ?? "" }
            guard !of("code").isEmpty else { throw SomaError.words(of("error") == "access_denied" ? "You didn’t allow it, so nothing was connected." : "Google didn’t connect. Please try again.") }
            got = try await model.core.ask("calendarDone", of("code"), of("state")); Tap.good(); connected()
        }
    }
    private func run(_ act: @escaping () async throws -> Void) {
        busy = true; problem = nil
        Task { do { try await act() } catch is CancellationError {} catch let e as ASWebAuthenticationSessionError where e.code == .canceledLogin {} catch { problem = DayModel.words(error) }; busy = false }
    }
}
