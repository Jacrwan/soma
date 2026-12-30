import SomaKit
import SwiftUI

/// You: your character, how you're doing, and everything about how Soma works for you.
struct YouView: View {
    @Environment(AppModel.self) private var model
    @Environment(FocusTimer.self) private var timer
    @Environment(\.palette) private var palette
    @Environment(\.dismiss) private var dismiss
    @State private var path: [Page] = []
    @State private var dressing = false
    @State private var leaving = false
    @State private var unread = 0
    enum Page: String, Hashable { case insights, friends, invites, courses, hours, reminders, canvas, calendars, memory, plan, looks, account, help }

    var body: some View {
        NavigationStack(path: $path) {
            ScrollView {
                VStack(alignment: .leading, spacing: 26) {
                    top
                    Group2 {
                        row(.insights, "Insights", "chart.bar"); Line(inset: 54)
                        row(.friends, "Friends and privacy", "person.2", model.together.friends.value?.me.map { "@\($0.username)" }); Line(inset: 54)
                        row(.invites, "Invite friends", "gift")
                    }
                    Group2("Studying") {
                        row(.courses, "Courses", "books.vertical", model.plan.map { "\($0.courses.count)" }); Line(inset: 54)
                        row(.hours, "Study hours", "clock"); Line(inset: 54)
                        row(.reminders, "Reminders", "bell", model.reminders.lead.map { $0 == 0 ? "At the start" : "\($0) min before" } ?? "Off")
                    }
                    Group2("Connected") {
                        row(.canvas, "Canvas", "graduationcap", model.work.deadlines.map { $0.canvas ? "On" : "Not connected" }); Line(inset: 54)
                        row(.calendars, "Google Calendar", "calendar")
                    }
                    Group2("Soma") {
                        row(.memory, "What Soma remembers", "brain"); Line(inset: 54)
                        row(.plan, "Your plan", "sparkles"); Line(inset: 54)
                        row(.looks, "Colors and appearance", "paintpalette", model.school?.name ?? "Soma blue"); Line(inset: 54)
                        row(.help, "Help and feedback", "bubble.left.and.bubble.right", badge: unread)
                    }
                    Group2 {
                        row(.account, "Account", "person.crop.circle"); Line(inset: 54)
                        Button { leaving = true } label: { Row(title: "Log out", tint: palette.danger) { icon("rectangle.portrait.and.arrow.right", palette.danger) } tail: { EmptyView() } }.buttonStyle(RowPress())
                    }
                    Text("Soma \(Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "")").font(.dm(13)).foregroundStyle(Color(palette.muted)).frame(maxWidth: .infinity)
                }
                .padding(.horizontal, 16).padding(.bottom, 28)
            }
            .background(Color(palette.background).ignoresSafeArea())
            .navigationTitle("You").navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() }.fontWeight(.semibold) } }
            .navigationDestination(for: Page.self) { page($0) }
        }
        .tint(Color(palette.accent)).foregroundStyle(Color(palette.text)).presentationBackground(Color(palette.background)).presentationDragIndicator(.visible)
        .sheet(isPresented: $dressing) { CharacterView() }
        .confirmationDialog(timer.session != nil || !timer.unsaved.isEmpty ? "Your timer hasn’t been saved. Log out and lose it?" : "Log out of Soma on this phone?", isPresented: $leaving, titleVisibility: .visible) { Button("Log out", role: .destructive) { Task { await model.signOut() } } }
        .task { unread = (try? await model.core.ask("helpUnread")) ?? 0 }
        .onAppear { if let p = model.youPage { model.youPage = nil; path = [p] } }
    }

    private var top: some View {
        HStack(spacing: 16) {
            Button { dressing = true } label: {
                Face(name: model.name, look: model.look, top: model.together.top, size: 92)
                    .overlay(alignment: .bottomTrailing) { Image(systemName: "pencil").font(.system(size: 13, weight: .bold)).foregroundStyle(Color(palette.onFill)).frame(width: 28, height: 28).background(Color(palette.fill), in: .circle).overlay(Circle().stroke(Color(palette.background), lineWidth: 3)) }
            }
            .buttonStyle(.plain).accessibilityLabel("Change your character")
            VStack(alignment: .leading, spacing: 3) {
                Text(model.together.friends.value?.me?.name ?? model.name).font(.dm(24, .semibold, relativeTo: .title2)).tracking(-0.4).lineLimit(1).minimumScaleFactor(0.7)
                Text(model.email).font(.dm(14)).foregroundStyle(Color(palette.secondary)).lineLimit(1).truncationMode(.middle)
                if let team = model.together.home?.team { Text("Team \(team.name)").font(.dm(14, .medium)).foregroundStyle(Color(palette.accent)) }
            }
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 4).padding(.top, 8)
    }
    private func icon(_ name: String, _ color: OKLCH? = nil) -> some View { Image(systemName: name).font(.system(size: 17)).foregroundStyle(Color(color ?? palette.accent)).frame(width: 26).accessibilityHidden(true) }
    private func row(_ page: Page, _ title: String, _ symbol: String, _ value: String? = nil, badge: Int = 0) -> some View {
        NavigationLink(value: page) {
            Row(title: title) { icon(symbol) } tail: {
                if badge > 0 { Badge(count: badge) }
                if let value { Text(value).font(.dm(15)).foregroundStyle(Color(palette.secondary)).lineLimit(1) }
                Chevron()
            }
        }
        .buttonStyle(RowPress())
    }
    @ViewBuilder private func page(_ p: Page) -> some View {
        switch p {
        case .insights: InsightsView()
        case .friends: PrivacyPage()
        case .invites: InvitesPage()
        case .courses: CoursesPage()
        case .hours: HoursPage()
        case .reminders: RemindersPage()
        case .canvas: SettingPage(title: "Canvas") { CanvasSetup(university: model.settings.university).onDisappear { Task { await model.work.loadDeadlines(); await model.load() } } }
        case .calendars: SettingPage(title: "Google Calendar") { CalendarsSetup().onDisappear { Task { await model.load() } } }
        case .memory: MemoryPage()
        case .plan: PlanPage()
        case .looks: LooksPage()
        case .account: AccountPage()
        case .help: HelpPage()
        }
    }
}

/// A page of settings: one column, the page's own background.
struct SettingPage<Content: View>: View {
    @Environment(\.palette) private var palette
    let title: String
    @ViewBuilder var content: Content
    var body: some View {
        ScrollView { VStack(alignment: .leading, spacing: 26) { content }.padding(.horizontal, 16).padding(.vertical, 18).frame(maxWidth: .infinity, alignment: .leading) }
            .scrollDismissesKeyboard(.interactively).background(Color(palette.background).ignoresSafeArea()).innerBar(title)
    }
}
/// One row of a list where a single thing is on.
struct PickRow<Lead: View>: View {
    let name: String
    var detail: String?
    let on: Bool
    @ViewBuilder var lead: Lead
    let pick: () -> Void
    var body: some View { Button(action: pick) { Row(title: name, detail: detail) { lead } tail: { Tick(on: on) } }.buttonStyle(RowPress()).accessibilityAddTraits(on ? [.isSelected] : []) }
}
extension PickRow where Lead == EmptyView { init(_ name: String, detail: String? = nil, on: Bool, pick: @escaping () -> Void) { self.init(name: name, detail: detail, on: on, lead: { EmptyView() }, pick: pick) } }
struct SwitchRow: View {
    @Environment(\.palette) private var palette
    let title: String
    var detail: String?
    @Binding var on: Bool
    var body: some View {
        Toggle(isOn: $on) { VStack(alignment: .leading, spacing: 2) { Text(title).font(.dm(16)); if let detail { Text(detail).font(.dm(13)).foregroundStyle(Color(palette.secondary)).fixedSize(horizontal: false, vertical: true) } } }
            .tint(Color(palette.fill)).padding(.horizontal, 16).padding(.vertical, 10).frame(minHeight: 52)
    }
}

// MARK: - Colors

private struct LooksPage: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    var body: some View {
        SettingPage(title: "Colors and appearance") {
            if let words = model.problem { Problem(words: words) }
            Group2("Colors", note: model.ownSchool != nil && model.school == model.ownSchool ? "Your school’s, until you pick others." : nil) {
                PickRow(name: "Soma blue", on: model.school == nil, lead: { swatch(OKLCH(55, 0.22, 266)) }) { Task { await model.pick(colors: nil) } }
                ForEach(ColorSchool.allCases, id: \.self) { s in Line(inset: 48); PickRow(name: s.name, on: model.school == s, lead: { swatch(Palette(school: s, dark: false).fill) }) { Task { await model.pick(colors: s) } } }
            }
            Group2("Light or dark") { ForEach(AppModel.Appearance.allCases, id: \.self) { a in if a != .system { Line() }; PickRow(a.name, on: model.appearance == a) { model.appearance = a } } }
            Group2("Clock") {
                PickRow("1:30 PM", on: model.settings.timeFormat != "24h") { Task { await model.pick(clock24: false) } }; Line()
                PickRow("13:30", on: model.settings.timeFormat == "24h") { Task { await model.pick(clock24: true) } }
            }
        }
    }
    private func swatch(_ c: OKLCH) -> some View { Circle().fill(Color(c)).frame(width: 20, height: 20).overlay(Circle().stroke(Color(palette.text).opacity(0.2), lineWidth: 1)) }
}

// MARK: - Friends and privacy

private struct PrivacyPage: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    @State private var username = ""
    @State private var name = ""
    @State private var sharing = true
    @State private var busy = false
    @State private var problem: String?
    var body: some View {
        let t = model.together
        SettingPage(title: "Friends and privacy") {
            if let problem { Problem(words: problem) }
            ShelfView(shelf: t.friends, loading: "Loading", closed: "Friends opens soon.", again: { await t.loadPage() }) { f in
                if let me = f.me {
                    let can = me.rename.map { $0 != "plan" && $0 <= Moment.day(Date()) } ?? false
                    Labeled(title: "Name your friends see") { TextField("Name", text: $name).textContentType(.givenName).onChange(of: name) { name = String(name.prefix(30)) }.modifier(InputBox()) }
                    Labeled(title: "Username", note: can ? "Changing it uses up your change for the next 3 months." : me.rename == "plan" ? "Usernames can be changed with Premium." : me.rename.flatMap { Moment.noon(of: String($0.prefix(10))) }.map { "You can change it again \(Say.day($0))." } ?? "Friends find you with it. It stays the same.") {
                        if can { TextField("Username", text: $username).textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.asciiCapable).modifier(InputBox()) }
                        else { Text("@\(me.username)").font(.dm(16)).foregroundStyle(Color(palette.secondary)).frame(maxWidth: .infinity, alignment: .leading).modifier(InputBox()) }
                    }
                    Group2 { SwitchRow(title: "Show friends when I’m studying", detail: "Your subject and time. Never your tasks, grades or calendar.", on: $sharing) }
                    if name != me.name || username != me.username || sharing != me.sharing { Button { save() } label: { if busy { ProgressView().tint(.white) } else { Text("Save") } }.buttonStyle(FillButton()).disabled(busy || username.count < 3 || name.trimmingCharacters(in: .whitespaces).isEmpty) }
                    Group2("Blocked", note: "They can’t find you, write to you or see you in rooms. They aren’t told.") {
                        if f.blocked.isEmpty { Row(title: "Nobody", tint: palette.secondary) { EmptyView() } tail: { EmptyView() } }
                        ForEach(f.blocked) { p in if p.id != f.blocked.first?.id { Line() }; Row(title: p.name, detail: "@\(p.username)") { EmptyView() } tail: { Button("Unblock") { Task { problem = await t.friend("unblock", p.username) } }.buttonStyle(TextButton()) } }
                    }
                } else { NameForm(invited: f.invited) }
            }
        }
        .onAppear(perform: fill).onChange(of: t.friends.value?.me) { fill() }
    }
    private func fill() { if let me = model.together.friends.value?.me { username = me.username; name = me.name; sharing = me.sharing } }
    private func save() { busy = true; Task { problem = await model.together.save(username: username, name: name, sharing: sharing); busy = false; if problem == nil { Tap.good() } } }
}

// MARK: - Invites

struct InvitesPage: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    @State private var got: Invites?
    @State private var problem: String?
    var body: some View {
        SettingPage(title: "Invite friends") {
            if let problem { Problem(words: problem) }
            if let i = got {
                VStack(alignment: .leading, spacing: 8) {
                    Text("A free week for \(i.needed) friends").font(.dm(24, .semibold, relativeTo: .title2)).tracking(-0.4)
                    Text("When \(i.needed) friends sign up with your link within 2 months, you get a free week. They’re your friends here straight away.").font(.dm(15)).foregroundStyle(Color(palette.secondary)).fixedSize(horizontal: false, vertical: true)
                }
                VStack(alignment: .leading, spacing: 10) {
                    HStack(spacing: 8) { ForEach(0..<i.needed, id: \.self) { n in Image(systemName: n < i.counted ? "person.crop.circle.fill.badge.checkmark" : "person.crop.circle.dashed").font(.system(size: 34)).foregroundStyle(Color(n < i.counted ? palette.accent : palette.muted)).frame(maxWidth: .infinity) } }.accessibilityHidden(true)
                    Text(i.wait.map { "You earned a week. The next count starts \(Say.day($0))." } ?? "\(i.counted) of \(i.needed) so far").font(.dm(15, .medium)).frame(maxWidth: .infinity)
                }
                .padding(.vertical, 18).padding(.horizontal, 12).modifier(Surface())
                if let url = URL(string: i.link) { ShareLink(item: url, message: Text("Study with me on Soma")) { Label("Share your link", systemImage: "square.and.arrow.up") }.buttonStyle(FillButton()) }
                if i.joined > 0 { Text("\(i.joined) friend\(i.joined == 1 ? "" : "s") joined with your link\(i.weeks > 0 ? ", and you earned \(i.weeks) free week\(i.weeks == 1 ? "" : "s")" : "").").font(.dm(14)).foregroundStyle(Color(palette.secondary)) }
            } else if problem == nil { WaitingRows(words: "Loading your link", rows: 3) }
        }
        .task { do { got = try await model.core.ask("invites"); if got == nil { problem = "Invites aren’t open yet." } } catch { problem = DayModel.words(error) } }
    }
}

// MARK: - Reminders

private struct RemindersPage: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    @State private var refused = false
    var body: some View {
        SettingPage(title: "Reminders") {
            if refused {
                Problem(words: "Notifications for Soma are off on this iPhone.", action: ("Open Settings", { if let u = URL(string: UIApplication.openNotificationSettingsURLString) { UIApplication.shared.open(u) } }))
            }
            Group2("Before a study block", note: "A nudge from this phone when it’s time to start. When Soma moves a block, its reminder moves too.") {
                PickRow("Off", on: model.reminders.lead == nil) { pick(nil) }
                ForEach([0, 5, 10, 15], id: \.self) { m in Line(); PickRow(m == 0 ? "When it starts" : "\(m) minutes before", on: model.reminders.lead == m) { pick(m) } }
            }
        }
    }
    private func pick(_ lead: Int?) { Task { refused = !(await model.reminders.set(lead)); model.reminders.plan(model.plan) } }
}

// MARK: - Plan

private struct PlanPage: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    @State private var got: Membership?
    @State private var problem: String?
    var body: some View {
        SettingPage(title: "Your plan") {
            if let problem { Problem(words: problem) }
            if let m = got {
                let words = m.words { $0.formatted(.dateTime.month(.wide).day().year()) }
                VStack(alignment: .leading, spacing: 4) { Text(words.title).font(.dm(28, .semibold, relativeTo: .title)).tracking(-0.5); if !words.detail.isEmpty { Text(words.detail).font(.dm(16)).foregroundStyle(Color(palette.secondary)) } }.padding(.horizontal, 4)
                if let used = m.used {
                    VStack(alignment: .leading, spacing: 10) {
                        HStack { Text("Ask Soma this month").font(.dm(16)); Spacer(); Text("\(Int(used.rounded()))% used").font(.dm(15, .semibold)).monospacedDigit() }
                        Meter(share: used / 100, color: used >= 90 ? Color(palette.danger) : nil, height: 8)
                        if let r = m.resets { Text("Fills up again \(r.formatted(.dateTime.month(.wide).day())).").font(.dm(13)).foregroundStyle(Color(palette.secondary)) }
                    }
                    .padding(16).modifier(Surface()).accessibilityElement(children: .combine)
                }
            } else if problem == nil { WaitingRows(words: "Loading your plan", rows: 2) }
        }
        .task { do { got = try await model.core.ask("accountPlan") } catch { problem = DayModel.words(error) } }
    }
}
