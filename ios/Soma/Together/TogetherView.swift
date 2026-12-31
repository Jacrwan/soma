import SomaKit
import SwiftUI

/// The people: your school's race, rooms to study in, friends and messages. Pages that aren't switched on yet don't show.
struct TogetherView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    @State private var path: [Where] = []
    @State private var adding = false
    @State private var making = false
    enum Where: Hashable { case chat(Person), map, team }

    var body: some View {
        @Bindable var together = model.together
        NavigationStack(path: $path) {
            Group {
                switch together.page {
                case .race: RacePage(go: { path.append($0) })
                case .rooms: RoomsPage(making: $making, join: { path.append(.team) })
                case .friends: FriendsPage(adding: $adding, go: { path.append($0) })
                case .messages: MessagesPage(open: { path.append(.chat($0)) })
                }
            }
            .background(Color(palette.background).ignoresSafeArea())
            .tabTop("Together") {
                switch together.page {
                case .friends where together.friends.value?.me != nil: TopButton(name: "Add a friend", icon: "person.badge.plus") { adding = true }
                case .rooms where together.rooms.value?.school != nil && together.rooms.value?.named == true: TopButton(name: "Make a room", icon: "plus") { making = true }
                default: EmptyView()
                }
            } under: { Segments(pages: together.pages, pick: $together.page) }
            .navigationDestination(for: Where.self) { place in
                switch place {
                case .chat(let person): ChatView(person: person)
                case .map: MapPage(team: { path.append(.team) })
                case .team: TeamPage()
                }
            }
        }
        .task { await together.load() }
        .task(id: together.page) { while !Task.isCancelled { await together.loadPage(); try? await Task.sleep(for: .seconds(together.page == .messages ? 10 : 45)) } }
        .onChange(of: together.talkTo, initial: true) { if let p = together.talkTo { together.talkTo = nil; together.page = .messages; path = [.chat(p)] } }
        #if DEBUG
        .onAppear { switch model.place2 { case "map": path = [.map]; case "team": path = [.team]; case "chat": path = [.chat(Person(username: "jordan.k", name: "Jordan"))]; case "make": making = true; case "add": adding = true; default: return }; model.place2 = nil }
        #endif
    }
}

/// Loading, not open yet, or couldn't be read: the same three words everywhere.
struct ShelfView<T: Codable & Equatable & Sendable, Content: View>: View {
    let shelf: TogetherModel.Shelf<T>, loading: String, closed: String, again: () async -> Void
    @ViewBuilder let content: (T) -> Content
    var body: some View {
        Group {
        switch shelf {
        case .on(let v): content(v).transition(.arrive)
        case .waiting: WaitingRows(words: loading).transition(.opacity)
        case .closed: Nothing(icon: "clock", title: "Not open yet", words: closed)
        case .failed(let words): Problem(words: words, action: ("Try again", { Task { await again() } }))
        }
        }
        .animation(.smooth(duration: 0.3), value: shelf.waiting)
    }
}

// MARK: - Friends

struct FriendsPage: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    @Binding var adding: Bool
    let go: (TogetherView.Where) -> Void
    @State private var problem: String?
    @State private var removing: Person?
    @State private var blocking: Person?
    @State private var busy: String?

    var body: some View {
        let together = model.together
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                if let problem { Problem(words: problem, action: ("Close", { self.problem = nil })) }
                ShelfView(shelf: together.friends, loading: "Loading your friends", closed: "Friends opens soon.", again: { await together.loadPage() }) { f in
                    if let me = f.me { list(f, me) } else { NameForm(invited: f.invited) }
                }
            }
            .padding(.horizontal, 16).padding(.vertical, 18)
        }
        .refreshable { await together.loadPage() }
        .sheet(isPresented: $adding) { AddFriend() }
        .confirmationDialog("Remove \(removing?.name ?? "")?", isPresented: Binding(get: { removing != nil }, set: { if !$0 { removing = nil } }), titleVisibility: .visible, presenting: removing) { p in Button("Remove friend", role: .destructive) { act("remove", p) } } message: { p in Text("You won’t see each other’s studying anymore. \(p.name) isn’t told, and either of you can ask again.") }
        .confirmationDialog("Block \(blocking?.name ?? "")?", isPresented: Binding(get: { blocking != nil }, set: { if !$0 { blocking = nil } }), titleVisibility: .visible, presenting: blocking) { p in Button("Block", role: .destructive) { act("block", p) } } message: { p in Text("\(p.name) can’t find you, write to you or see you in rooms, and you won’t see them. They aren’t told. You can undo it in You, Friends and privacy.") }
    }
    private func act(_ action: String, _ p: Person) { busy = p.username; Task { problem = await model.together.friend(action, p.username); busy = nil } }

    @ViewBuilder private func list(_ f: Friends, _ me: Friends.Me) -> some View {
        if model.together.home?.teamKnown == true, model.together.home?.team == nil {
            Button { go(.team) } label: { Row(title: "Join your school’s team", detail: "Your study hours count for your school") { Image(systemName: "flag").foregroundStyle(Color(palette.accent)) } tail: { Chevron() } }.buttonStyle(RowPress()).modifier(Surface())
        }
        if !f.asks.isEmpty {
            Group2(f.asks.count == 1 ? "Wants to be friends" : "Want to be friends") {
                ForEach(f.asks) { p in
                    if p.id != f.asks.first?.id { Line(inset: 70) }
                    PersonRow(person: p, line: "@\(p.username)") {
                        if busy == p.username { ProgressView().frame(width: 60) } else {
                            Button("Accept") { act("accept", p) }.buttonStyle(SolidButton(small: true)).accessibilityLabel("Accept \(p.name)")
                            Button { act("ignore", p) } label: { Image(systemName: "xmark").font(.system(size: 14, weight: .semibold)).foregroundStyle(Color(palette.secondary)).frame(width: 40, height: 44).contentShape(.rect) }.buttonStyle(.plain).accessibilityLabel("Ignore \(p.name)")
                        }
                    }
                }
            }
        }
        if !f.studying.isEmpty { group("Studying now", f.studying) }
        if f.friends.isEmpty { Nothing(icon: "person.2", title: "Study with someone", words: "Add a friend and you’ll see here when they’re studying, on what and for how long.", action: ("Add a friend", { adding = true })) }
        else if !f.others.isEmpty { group(f.studying.isEmpty ? "Your friends" : "Everyone else", f.others) }
        if !f.sent.isEmpty {
            Group2("Waiting for an answer") {
                ForEach(f.sent) { p in
                    if p.id != f.sent.first?.id { Line(inset: 70) }
                    PersonRow(person: p, line: "@\(p.username)") { Button("Take back") { act("remove", p) }.buttonStyle(TextButton()).padding(.trailing, 8).accessibilityLabel("Take back your request to \(p.name)") }
                }
            }
        }
        if f.unnamed > 0 { Text(f.unnamed == 1 ? "1 friend joined with your link and hasn’t picked a username yet." : "\(f.unnamed) friends joined with your link and haven’t picked a username yet.").font(.dm(13)).foregroundStyle(Color(palette.muted)).padding(.horizontal, 4) }
        Text("Friends can add you as \(Text("@\(me.username)").fontWeight(.semibold)). \(me.sharing ? "They see your subject and time while your timer runs, never your tasks, grades or calendar." : "They can’t see when you’re studying.")").font(.dm(13)).foregroundStyle(Color(palette.muted)).padding(.horizontal, 4)
    }

    private func group(_ name: String, _ list: [Person]) -> some View {
        Group2(name) {
            ForEach(list) { p in
                if p.id != list.first?.id { Line(inset: 70) }
                TimelineView(.everyMinute) { c in
                    PersonRow(person: p, line: p.line(at: c.date)) {
                        if model.together.chats != .closed { Button { go(.chat(p)) } label: { Image(systemName: "bubble").font(.system(size: 18, weight: .medium)).foregroundStyle(Color(palette.accent)).frame(width: 44, height: 48).contentShape(.rect) }.buttonStyle(.plain).accessibilityLabel("Message \(p.name)") }
                        Menu {
                            Button { removing = p } label: { Label("Remove friend", systemImage: "person.badge.minus") }
                            Button(role: .destructive) { blocking = p } label: { Label("Block", systemImage: "nosign") }
                        } label: { Image(systemName: "ellipsis").font(.system(size: 15, weight: .semibold)).foregroundStyle(Color(palette.muted)).frame(width: 40, height: 48).contentShape(.rect) }.accessibilityLabel("More for \(p.name)")
                    }
                }
            }
        }
    }
}

struct PersonRow<Tail: View>: View {
    @Environment(\.palette) private var palette
    let person: Person, line: String
    @ViewBuilder var tail: Tail
    var body: some View {
        HStack(spacing: 12) {
            Face(name: person.name, size: 42, here: person.subject != nil)
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 6) { Text(person.name).font(.dm(16, .medium)).lineLimit(1); if let s = person.schoolName { SchoolName(school: person.school, name: s) } }
                Text(line).font(.dm(13)).monospacedDigit().foregroundStyle(Color(palette.secondary)).lineLimit(1)
            }
            .frame(maxWidth: .infinity, alignment: .leading).accessibilityElement(children: .combine)
            tail
        }
        .padding(.leading, 16).padding(.trailing, 6).padding(.vertical, 6).frame(minHeight: 62)
    }
}
/// A school's name in its color.
struct SchoolName: View {
    @Environment(\.palette) private var palette
    @Environment(\.colorScheme) private var scheme
    let school: String?, name: String
    var body: some View {
        let own = school.flatMap(ColorSchool.init).map { Palette(school: $0, dark: scheme == .dark).accent }
        Text(name).font(.dm(12, .semibold)).foregroundStyle(Color(own ?? palette.secondary)).lineLimit(1)
    }
}

/// Picking a username, and later changing the name friends see.
struct NameForm: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    var invited: [String] = []
    var title: String?, words: String?
    var done: () -> Void = {}
    @State private var username = ""
    @State private var name = ""
    @State private var sharing = true
    @State private var busy = false
    @State private var problem: String?
    @FocusState private var at: Int?
    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            VStack(alignment: .leading, spacing: 6) {
                Text(title ?? (invited.isEmpty ? "Pick a username" : "\(invited.prefix(2).formatted(.list(type: .and))) invited you")).font(.dm(24, .semibold, relativeTo: .title2)).tracking(-0.4)
                Text(words ?? (invited.isEmpty ? "Friends find you with it. Nobody sees your email." : "Pick a username to add each other. Nobody sees your email.")).font(.dm(15)).foregroundStyle(Color(palette.secondary))
            }
            if let problem { Problem(words: problem) }
            Labeled(title: "Username") {
                HStack(spacing: 2) { Text("@").foregroundStyle(Color(palette.muted)).accessibilityHidden(true); TextField("jordan.k", text: $username).textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.asciiCapable).focused($at, equals: 0).submitLabel(.next).onSubmit { at = 1 }.onChange(of: username) { username = String(username.lowercased().drop { $0 == "@" }.prefix(20)) }.accessibilityLabel("Username") }.modifier(InputBox(on: at == 0))
            }
            Labeled(title: "Name your friends see") { TextField("Jordan", text: $name).textContentType(.givenName).focused($at, equals: 1).onChange(of: name) { name = String(name.prefix(30)) }.modifier(InputBox(on: at == 1)) }
            Toggle(isOn: $sharing) { VStack(alignment: .leading, spacing: 2) { Text("Show friends when I’m studying").font(.dm(16)); Text("Your subject and time. Never your tasks, grades or calendar.").font(.dm(13)).foregroundStyle(Color(palette.secondary)) } }.tint(Color(palette.fill))
            Button { save() } label: { Doing(busy: busy, words: "Continue") }.buttonStyle(FillButton()).disabled(busy || username.count < 3 || name.trimmingCharacters(in: .whitespaces).isEmpty)
            Text("Pick one you’ll like: it can only be changed once in a while.").font(.dm(13)).foregroundStyle(Color(palette.muted))
        }
        .padding(18).modifier(Surface())
        .onAppear { if name.isEmpty { name = model.together.friends.value?.me?.name ?? "" } }
    }
    private func save() { busy = true; Task { problem = await model.together.save(username: username, name: name, sharing: sharing); busy = false; if problem == nil { Tap.good(); done() } } }
}

private struct AddFriend: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    struct Invite: Decodable { var link: URL, left: Int, earned: Bool }
    @State private var username = ""
    @State private var busy = false
    @State private var said: (ok: Bool, words: String)?
    @State private var invite: Invite?
    @State private var failed = false
    @State private var wrong = 0
    @FocusState private var typing: Bool
    var body: some View {
        SheetFrame(title: "Add a friend", leave: "Done") {
            ScrollView {
                VStack(alignment: .leading, spacing: 28) {
                    Labeled(title: "By username") {
                        HStack(spacing: 8) {
                            HStack(spacing: 2) { Text("@").foregroundStyle(Color(palette.muted)); TextField("their username", text: $username).textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.asciiCapable).focused($typing).submitLabel(.send).onSubmit(send).onChange(of: username) { said = nil } }.modifier(InputBox(on: typing)).modifier(Shake(times: wrong))
                            Button(action: send) { Doing(busy: busy, words: "Add") }.buttonStyle(SolidButton()).disabled(busy || username.isEmpty)
                        }
                        if let said { Label(said.words, systemImage: said.ok ? "checkmark.circle.fill" : "exclamationmark.circle").font(.dm(14, .medium)).foregroundStyle(Color(said.ok ? palette.success : palette.danger)).labelStyle(TightLabel()) }
                    }
                    Labeled(title: "Or send them your link", note: invite.map { $0.earned ? "You earned a free week with it." : "Whoever signs up with it becomes your friend straight away. \($0.left) more sign-up\($0.left == 1 ? "" : "s") within 2 months \($0.left == 1 ? "earns" : "earn") you a free week." }) {
                        if let invite {
                            ShareLink(item: invite.link, message: Text("Study with me on Soma")) { Label("Share your invite link", systemImage: "square.and.arrow.up").frame(maxWidth: .infinity) }.buttonStyle(SoftButton(wide: true))
                        } else if failed { Text("Couldn’t load your link. Close this and try again.").font(.dm(14)).foregroundStyle(Color(palette.secondary)) } else { ProgressView().frame(minHeight: 46) }
                    }
                }
                .padding(20)
            }
        }
        .presentationDetents([.medium, .large])
        .task { typing = true; do { invite = try await model.core.ask("invite") } catch { failed = true } }
    }
    private func send() {
        let who = username.trimmingCharacters(in: .whitespaces).drop { $0 == "@" }.lowercased()
        guard !who.isEmpty, !busy else { return }
        if let had = model.together.friends.value?.friends.first(where: { $0.username == who }) { said = (true, "You and \(had.name) are friends already."); return }
        busy = true
        Task { do { said = (true, try await model.together.add(who)); username = ""; Tap.good() } catch { said = (false, TogetherModel.words(error)); if Shake.fits(error) { wrong += 1 } }; busy = false }
    }
}

// MARK: - Your school's team

/// The check for being on a team. Just joined, it lands and draws itself, and paper in the school's colors flies once.
private struct Joined: View {
    @Environment(\.palette) private var palette
    @Environment(\.accessibilityReduceMotion) private var still
    let id: String, fresh: Bool
    @State private var drawn = false
    private var colors: [OKLCH] {
        switch id {
        case "berkeley.edu": [OKLCH(48, 0.13, 255), OKLCH(80, 0.15, 82), OKLCH(70, 0.11, 250)]
        case "stanford.edu": [OKLCH(47, 0.165, 22), OKLCH(72, 0.13, 22), OKLCH(78, 0.06, 75)]
        default: [OKLCH(52, 0.19, 264), OKLCH(72, 0.12, 262), OKLCH(80, 0.08, 262)]
        }
    }
    var body: some View {
        let on = drawn || !fresh || still
        DrawnCheck(on: on, size: 22, weight: 3.2).foregroundStyle(Color(palette.onFill)).frame(width: 52, height: 52).background(Color(palette.fill), in: .circle)
            .scaleEffect(on ? 1 : 0.4).animation(.spring(duration: 0.45, bounce: 0.4), value: on)
            .background { if fresh && !still { Paper(colors: colors.map { Color($0) }) } }
            .accessibilityHidden(true).onAppear { drawn = true }
    }
}
/// A handful of paper, thrown once from the middle of where it's put.
private struct Paper: View {
    private struct Bit { let x = Double.random(in: -50...330), y = Double.random(in: -330 ... -60), turn = Double.random(in: -9...9), wait = Double.random(in: 0.08...0.18), long = Bool.random() }
    let colors: [Color]
    @State private var bits = (0..<30).map { _ in Bit() }
    @State private var start = Date()
    @State private var over = false
    var body: some View {
        if !over {
            TimelineView(.animation) { now in
                Canvas { ctx, size in
                    for (i, b) in bits.enumerated() {
                        let t = now.date.timeIntervalSince(start) - b.wait
                        guard t > 0 else { continue }
                        var c = ctx
                        // It slows sideways as paper does, and falls.
                        c.translateBy(x: size.width / 2 + b.x * (1 - exp(-2.2 * t)) / 1.5, y: size.height / 2 + b.y * t + 330 * t * t)
                        c.rotate(by: .radians(b.turn * t)); c.opacity = max(0, min(1, (1.7 - t) / 0.5))
                        c.fill(Path(CGRect(x: -4, y: -4, width: b.long ? 5 : 8, height: b.long ? 13 : 8)), with: .color(colors[i % colors.count]))
                    }
                }
            }
            .frame(width: 800, height: 1000).allowsHitTesting(false)
            .task { try? await Task.sleep(for: .seconds(2)); over = true }
        }
    }
}

struct TeamPage: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    @State private var email = ""
    @State private var sent: String?
    @State private var code = ""
    @State private var busy = false
    @State private var wait = 0
    @State private var problem: String?
    @State private var wrong = 0
    @State private var another = false
    /// Just now, not on coming back to the page.
    @State private var fresh = false
    @State private var counts: [Race.Other] = []
    @FocusState private var typing: Bool

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                if let team = model.together.home?.team, !another { joined(team) } else if let sent { check(sent) } else { ask }
            }
            .padding(20).frame(maxWidth: .infinity, alignment: .leading)
        }
        .background(Color(palette.background).ignoresSafeArea()).innerBar("Your school’s team")
        .task { counts = (try? await model.core.ask("teamCounts")) ?? [] }
    }

    private func joined(_ team: Together.Team) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Joined(id: team.school, fresh: fresh)
            Text("You’re on the \(team.name) team.").font(.dm(28, .semibold, relativeTo: .title)).tracking(-0.6)
            Text("Every hour on Soma’s timer counts for \(team.name)\(model.together.home?.open?.race == true ? "." : " once the race opens.")\(team.email.map { " You joined with \($0)." } ?? "")").font(.dm(16)).foregroundStyle(Color(palette.secondary))
            crowd
            Button("Join with another email") { another = true; fresh = false; sent = nil; email = ""; code = "" }.buttonStyle(TextButton())
        }
    }
    @ViewBuilder private var crowd: some View {
        if !counts.isEmpty { Group2 { ForEach(counts, id: \.name) { c in if c.name != counts.first?.name { Line() }; HStack { Text(c.name).font(.dm(16)); Spacer(); Text("\(c.people.formatted()) people").font(.dm(15)).monospacedDigit().contentTransition(.numericText()).foregroundStyle(Color(palette.secondary)) }.padding(.horizontal, 16).frame(minHeight: 48) } }.padding(.top, 6) }
    }

    private var ask: some View {
        VStack(alignment: .leading, spacing: 18) {
            VStack(alignment: .leading, spacing: 8) {
                Text("Who studies more, Berkeley or Stanford?").font(.dm(28, .semibold, relativeTo: .title)).tracking(-0.6)
                Text("Every hour you study with Soma’s timer counts for your school. Join with your school email.").font(.dm(16)).foregroundStyle(Color(palette.secondary))
            }
            if let problem { Problem(words: problem) }
            Labeled(title: "School email", note: "At another school? Join with its email. The schools with the most people get added first. Your email is used for this competition only.") {
                TextField("School email", text: $email, prompt: Text(verbatim: "you@berkeley.edu")).keyboardType(.emailAddress).textContentType(.emailAddress).textInputAutocapitalization(.never).autocorrectionDisabled().focused($typing).submitLabel(.send).onSubmit { send(email) }.modifier(InputBox(on: typing)).modifier(Shake(times: wrong))
            }
            Button { send(email) } label: { Doing(busy: busy, words: "Email me a code") }.buttonStyle(FillButton()).disabled(busy || !email.contains("@"))
            crowd
        }
    }
    private func check(_ to: String) -> some View {
        VStack(alignment: .leading, spacing: 18) {
            VStack(alignment: .leading, spacing: 8) {
                Text("Check your email").font(.dm(28, .semibold, relativeTo: .title)).tracking(-0.6)
                Text("We sent a 6-digit code to \(Text(to).fontWeight(.semibold)). It works for 10 minutes.").font(.dm(16)).foregroundStyle(Color(palette.secondary))
            }
            if let problem { Problem(words: problem) }
            TextField("000000", text: $code).keyboardType(.numberPad).textContentType(.oneTimeCode).focused($typing).font(.dm(28, .semibold, relativeTo: .title)).monospacedDigit().kerning(8).multilineTextAlignment(.center).frame(minHeight: 64)
                .background(Color(palette.card), in: .rect(cornerRadius: 14)).overlay(RoundedRectangle(cornerRadius: 14).stroke(Color(typing ? palette.accent : palette.border), lineWidth: typing ? 2 : 1)).accessibilityLabel("Code").modifier(Shake(times: wrong))
                .onChange(of: code) { let d = String(code.filter(\.isNumber).prefix(6)); if d != code { code = d } else if d.count == 6 { join(to) } }
            // Its room is kept, so nothing below it moves.
            ProgressView().frame(maxWidth: .infinity).opacity(busy ? 1 : 0).accessibilityHidden(!busy)
            HStack(spacing: 20) {
                Button(wait > 0 ? "New code in \(wait)s" : "Send a new code") { send(to) }.buttonStyle(TextButton()).disabled(busy || wait > 0).monospacedDigit()
                Button("Use another email") { sent = nil; code = ""; problem = nil }.buttonStyle(TextButton())
            }
        }
        // The email's box held the keyboard until a moment ago, and both share `typing`: let go first, then take it.
        .task { typing = false; try? await Task.sleep(for: .milliseconds(80)); typing = true }
        .task(id: wait) { if wait > 0 { try? await Task.sleep(for: .seconds(1)); if !Task.isCancelled { wait -= 1 } } }
    }
    private func send(_ to: String) {
        guard !busy else { return }
        busy = true; problem = nil
        Task { do { sent = try await model.core.ask("teamCode", to); code = ""; wait = 30 } catch { problem = TogetherModel.words(error); if Shake.fits(error) { wrong += 1 } }; busy = false }
    }
    private func join(_ to: String) {
        guard !busy else { return }
        busy = true; problem = nil
        Task { do { try await model.together.join(to, code: code); fresh = true; another = false; sent = nil; if let now: [Race.Other] = try? await model.core.ask("teamCounts") { withAnimation(.snappy(duration: 0.6)) { counts = now } } } catch { problem = TogetherModel.words(error); if Shake.fits(error) { wrong += 1 }; code = "" }; busy = false }
    }
}
