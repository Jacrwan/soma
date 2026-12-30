import SomaKit
import SwiftUI

struct MessagesPage: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    let open: (Person) -> Void
    var body: some View {
        let together = model.together
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                ShelfView(shelf: together.chats, loading: "Loading your messages", closed: "Messages open soon.", again: { await together.loadChats() }) { c in
                    if !c.named { NameForm(title: "What should people call you?", words: "Friends see this name when you write to them. Nobody sees your email.") }
                    else if c.chats.isEmpty, together.friends.value?.friends.isEmpty ?? true { Nothing(icon: "bubble.left.and.bubble.right", title: "No messages yet", words: "Add a friend, and you can write to each other here.", action: ("Find friends", { together.page = .friends })) }
                    else {
                        if !c.chats.isEmpty { Group2 { ForEach(c.chats) { chat in if chat.id != c.chats.first?.id { Line(inset: 72) }; Button { open(person(chat)) } label: { row(chat) }.buttonStyle(RowPress()) } } }
                        let new = (together.friends.value?.friends ?? []).filter { f in !c.chats.contains { $0.username == f.username } }
                        if !new.isEmpty { Group2(c.chats.isEmpty ? "Write to a friend" : "Someone else") { ForEach(new) { p in if p.id != new.first?.id { Line(inset: 70) }; Button { open(p) } label: { PersonRow(person: p, line: "@\(p.username)") { Chevron().padding(.trailing, 10) } }.buttonStyle(RowPress()) } } }
                    }
                }
            }
            .padding(.horizontal, 16).padding(.vertical, 18)
        }
        .refreshable { await together.loadChats() }
    }
    private func person(_ c: ChatList.Chat) -> Person { model.together.friends.value?.friends.first { $0.username == c.username } ?? Person(username: c.username, name: c.name) }
    private func row(_ c: ChatList.Chat) -> some View {
        HStack(spacing: 12) {
            Face(name: c.name, size: 44, here: person(c).subject != nil)
            VStack(alignment: .leading, spacing: 2) {
                HStack(alignment: .firstTextBaseline) { Text(c.name).font(.dm(16, c.unread > 0 ? .semibold : .medium)).lineLimit(1); Spacer(minLength: 8); Text(Stamp.short(c.last.at, clock: model.clock)).font(.dm(13)).foregroundStyle(Color(palette.muted)) }
                HStack(spacing: 8) { Text(c.last.mine ? "You: \(c.last.text)" : c.last.text).font(.dm(14, c.unread > 0 ? .medium : .regular)).foregroundStyle(Color(c.unread > 0 ? palette.text : palette.secondary)).lineLimit(1); Spacer(minLength: 0); if c.unread > 0 { Badge(count: c.unread) } }
            }
        }
        .padding(.horizontal, 16).padding(.vertical, 8).frame(minHeight: 66).contentShape(.rect).accessibilityElement(children: .combine).accessibilityLabel("\(c.name)\(c.unread > 0 ? ", \(c.unread) new" : ""). \(c.last.mine ? "You: " : "")\(c.last.text)")
    }
}

/// When something was said, as short as it can be.
enum Stamp {
    @MainActor static func short(_ d: Date, clock: (Date) -> String) -> String {
        let c = Calendar.current
        if c.isDateInToday(d) { return clock(d) }
        if c.isDateInYesterday(d) { return "Yesterday" }
        return Date().timeIntervalSince(d) < 6 * 86400 ? d.formatted(.dateTime.weekday(.abbreviated)) : d.formatted(.dateTime.month(.abbreviated).day())
    }
    @MainActor static func long(_ d: Date, clock: (Date) -> String) -> String {
        let c = Calendar.current
        return "\(c.isDateInToday(d) ? "Today" : c.isDateInYesterday(d) ? "Yesterday" : d.formatted(.dateTime.weekday(.wide).month(.abbreviated).day())), \(clock(d))"
    }
}

/// One conversation, kept up to date while it's on screen. With no username it's the chat of the room you're in.
@MainActor @Observable final class Conversation {
    struct Sending: Identifiable, Equatable { var id: String, text: String, failed = false }
    let who: String?
    private(set) var messages: [Chat.Message] = []
    private(set) var more = false
    private(set) var can = true
    private(set) var gone = false
    private(set) var ready = false
    var problem: String?
    private(set) var sending: [Sending] = []
    @ObservationIgnored private let core: SomaCore
    @ObservationIgnored private var mark: String?
    @ObservationIgnored private var older = false
    @ObservationIgnored var sent: () -> Void = {}
    init(_ who: String?, core: SomaCore) { self.who = who; self.core = core }

    private func take(_ c: Chat) {
        ready = true; gone = c.gone; if c.gone || c.same { return }
        mark = c.mark; can = c.can
        let next = Chat.join(messages, c.messages, more: c.more)
        if next.count <= c.messages.count { more = c.more }
        if next != messages { messages = next }
    }
    func load() async { do { take(try await core.ask("chat", who, mark)); problem = nil } catch is CancellationError {} catch { if !ready { problem = TogetherModel.words(error) } } }
    /// Every few seconds while it's on screen.
    func watch() async { while !Task.isCancelled { await load(); try? await Task.sleep(for: .seconds(3)) } }
    func loadOlder() async {
        guard !older, more, let who, let first = messages.first else { return }
        older = true; defer { older = false }
        if let c: Chat = try? await core.ask("chatOlder", who, first.id) { messages = c.messages.filter { $0.id < first.id } + messages; more = c.more }
    }
    func say(_ text: String) { let s = Sending(id: UUID().uuidString.lowercased(), text: text); sending.append(s); Task { await send(s) } }
    /// The same key again, so it can't arrive twice.
    func again(_ s: Sending) { guard let i = sending.firstIndex(where: { $0.id == s.id }) else { return }; sending[i].failed = false; Task { await send(s) } }
    func drop(_ s: Sending) { sending.removeAll { $0.id == s.id } }
    private func send(_ s: Sending) async {
        do { let c: Chat = try await core.ask("chatSay", who, s.text, s.id); sending.removeAll { $0.id == s.id }; take(c); sent() }
        catch { if let i = sending.firstIndex(where: { $0.id == s.id }) { sending[i].failed = true }; problem = TogetherModel.words(error) }
    }
    func unsay(_ m: Chat.Message) async { do { try await core.tell("chatUnsay", place, m.id); messages.removeAll { $0.id == m.id } } catch { problem = TogetherModel.words(error) } }
    func report(_ m: Chat.Message, _ reason: String) async -> Bool { do { try await core.tell("chatReport", place, m.id, reason); return true } catch { problem = TogetherModel.words(error); return false } }
    private var place: String { who == nil ? "room" : "friend" }
}

struct ChatView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    @Environment(\.dismiss) private var dismiss
    let person: Person
    @State private var talk: Conversation?
    @State private var reporting = false
    @State private var blocking = false
    var body: some View {
        Group { if let talk { ChatBody(talk: talk, name: person.name) } else { Color.clear } }
            .background(Color(palette.background).ignoresSafeArea())
            .innerBar(person.name).toolbar(.hidden, for: .tabBar)
            .toolbar {
                ToolbarItem(placement: .principal) {
                    let now = model.together.friends.value?.friends.first { $0.username == person.username } ?? person
                    HStack(spacing: 8) { Face(name: person.name, size: 30, here: now.subject != nil); VStack(alignment: .leading, spacing: 0) { Text(person.name).font(.dm(16, .semibold)); if now.subject != nil { TimelineView(.everyMinute) { c in Text(now.line(at: c.date)).font(.dm(12)).foregroundStyle(Color(palette.secondary)) } } } }.foregroundStyle(Color(palette.text)).accessibilityElement(children: .combine)
                }
                ToolbarItem(placement: .topBarTrailing) {
                    Menu { Button { reporting = true } label: { Label("Report \(person.name)", systemImage: "flag") }; Button(role: .destructive) { blocking = true } label: { Label("Block", systemImage: "nosign") } } label: { Image(systemName: "ellipsis") }.accessibilityLabel("More")
                }
            }
            .confirmationDialog("Block \(person.name)?", isPresented: $blocking, titleVisibility: .visible) { Button("Block", role: .destructive) { Task { if let p = await model.together.friend("block", person.username) { talk?.problem = p } else { dismiss() } } } } message: { Text("They can’t find you, write to you or see you in rooms, and you won’t see them. They aren’t told.") }
            .sheet(isPresented: $reporting) { ReportSheet(person: person.username, name: person.name) }
            .onAppear { if talk == nil { talk = Conversation(person.username, core: model.core) } }
            .task(id: talk == nil) { await talk?.watch() }
            .onDisappear { Task { await model.together.loadChats() } }
    }
}

/// The messages and the box to write in: the same for a friend and a room.
struct ChatBody: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    let talk: Conversation, name: String
    @State private var draft = ""
    @State private var reporting: Chat.Message?
    @State private var shown: Int?
    @FocusState private var typing: Bool

    var body: some View {
        ScrollView {
            LazyVStack(spacing: 0) {
                if talk.more { Button("Show older messages") { Task { await talk.loadOlder() } }.buttonStyle(TextButton()) }
                if talk.gone { Nothing(icon: "bubble", title: "This conversation is closed", words: "You can only write to friends.") }
                else if talk.ready, talk.messages.isEmpty, talk.sending.isEmpty { Nothing(icon: "bubble", title: "Say hi to \(name)", words: talk.who == nil ? "Everyone in the room sees what you write. It’s gone when the room closes." : "Only the two of you see this.") }
                ForEach(Array(talk.messages.enumerated()), id: \.element.id) { i, m in
                    let before = i > 0 ? talk.messages[i - 1] : nil, after = i + 1 < talk.messages.count ? talk.messages[i + 1] : nil
                    let apart = before.map { m.at.timeIntervalSince($0.at) > 3600 } ?? true, first = apart || before.map { $0.mine != m.mine || $0.username != m.username } ?? true, last = after.map { $0.mine != m.mine || $0.username != m.username || $0.at.timeIntervalSince(m.at) > 3600 } ?? true
                    if apart { Text(Stamp.long(m.at, clock: model.clock)).font(.dm(12, .medium)).foregroundStyle(Color(palette.muted)).padding(.top, i == 0 ? 8 : 22).padding(.bottom, 10) }
                    if talk.who == nil, first, !m.mine { Text(m.name ?? "Someone who left").font(.dm(12, .semibold)).foregroundStyle(Color(palette.secondary)).frame(maxWidth: .infinity, alignment: .leading).padding(.leading, 14).padding(.top, apart ? 0 : 10).padding(.bottom, 3) }
                    bubble(m, last: last).padding(.top, first ? (apart || (talk.who == nil && !m.mine) ? 0 : 10) : 2)
                    if shown == m.id { Text(model.clock(m.at)).font(.dm(12)).foregroundStyle(Color(palette.muted)).frame(maxWidth: .infinity, alignment: m.mine ? .trailing : .leading).padding(.horizontal, 14).padding(.vertical, 4) }
                }
                ForEach(talk.sending) { s in
                    VStack(alignment: .trailing, spacing: 2) {
                        words(s.text, mine: true, last: true).opacity(s.failed ? 1 : 0.6)
                        if s.failed { HStack(spacing: 14) { Text("Not sent").foregroundStyle(Color(palette.danger)); Button("Try again") { talk.again(s) }.fontWeight(.semibold); Button("Delete") { talk.drop(s) } }.font(.dm(13)).buttonStyle(.plain).frame(minHeight: 36) }
                    }
                    .frame(maxWidth: .infinity, alignment: .trailing).padding(.top, 2)
                }
            }
            .padding(.horizontal, 12).padding(.bottom, 10)
        }
        .modifier(FromTheEnd(on: true)).scrollDismissesKeyboard(.interactively)
        .overlay { if !talk.ready, talk.problem == nil { ProgressView() } }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            VStack(spacing: 8) {
                if let p = talk.problem { Problem(words: p, action: ("Close", { talk.problem = nil })) }
                if talk.can, !talk.gone { box }
                else if talk.ready, !talk.gone { Text("You can’t write to \(name) right now.").font(.dm(14)).foregroundStyle(Color(palette.secondary)).frame(minHeight: 44) }
            }
            .padding(.horizontal, 12).padding(.vertical, 8).background(Color(palette.background))
        }
        .sheet(item: $reporting) { m in ReportSheet(message: m, name: m.name ?? name, talk: talk) }
    }

    private var box: some View {
        HStack(alignment: .bottom, spacing: 8) {
            TextField("Message \(name)", text: $draft, axis: .vertical).lineLimit(1...6).font(.dm(16)).focused($typing).padding(.vertical, 12).padding(.leading, 16).onChange(of: draft) { if draft.count > 1000 { draft = String(draft.prefix(1000)) } }
            Button { let t = draft.trimmingCharacters(in: .whitespacesAndNewlines); guard !t.isEmpty else { return }; draft = ""; Tap.light(); talk.say(t) } label: { Image(systemName: "arrow.up").font(.system(size: 16, weight: .bold)).foregroundStyle(Color(palette.onFill)).frame(width: 34, height: 34).background(Color(palette.fill), in: .circle).frame(width: 46, height: 46).contentShape(.rect) }
                .buttonStyle(.plain).disabled(draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty).opacity(draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? 0.35 : 1).accessibilityLabel("Send")
        }
        .background(Color(palette.card), in: .rect(cornerRadius: 23)).overlay(RoundedRectangle(cornerRadius: 23).stroke(Color(typing ? palette.accent : palette.border)))
    }

    private func bubble(_ m: Chat.Message, last: Bool) -> some View {
        words(m.text, mine: m.mine, last: last)
            .onTapGesture { withAnimation(.snappy(duration: 0.2)) { shown = shown == m.id ? nil : m.id } }
            .contextMenu {
                Button { UIPasteboard.general.string = m.text } label: { Label("Copy", systemImage: "doc.on.doc") }
                if m.mine { Button(role: .destructive) { Task { await talk.unsay(m) } } label: { Label("Unsend", systemImage: "arrow.uturn.backward") } }
                else { Button(role: .destructive) { reporting = m } label: { Label("Report", systemImage: "flag") } }
            }
            .frame(maxWidth: .infinity, alignment: m.mine ? .trailing : .leading)
            .accessibilityElement(children: .combine).accessibilityLabel("\(m.mine ? "You" : m.name ?? name): \(m.text), \(model.clock(m.at))")
    }
    private func words(_ text: String, mine: Bool, last: Bool) -> some View {
        Text(Self.linked(text)).font(.dm(16)).foregroundStyle(Color(mine ? palette.onFill : palette.text)).tint(Color(mine ? palette.onFill : palette.accent))
            .padding(.horizontal, 14).padding(.vertical, 9)
            .background(Color(mine ? palette.fill : palette.raised), in: UnevenRoundedRectangle(topLeadingRadius: 19, bottomLeadingRadius: mine || !last ? 19 : 6, bottomTrailingRadius: mine && last ? 6 : 19, topTrailingRadius: 19))
            .padding(mine ? .leading : .trailing, 56)
    }
    /// Web addresses can be opened; everything else is only text.
    private static func linked(_ text: String) -> AttributedString {
        var out = AttributedString(text)
        guard text.contains("."), let find = try? NSDataDetector(types: NSTextCheckingResult.CheckingType.link.rawValue) else { return out }
        for m in find.matches(in: text, range: NSRange(text.startIndex..., in: text)) {
            guard let url = m.url, ["http", "https"].contains(url.scheme), let r = Range(m.range, in: text), let a = AttributedString.Index(r.lowerBound, within: out), let b = AttributedString.Index(r.upperBound, within: out) else { continue }
            out[a..<b].link = url; out[a..<b].underlineStyle = .single
        }
        return out
    }
}

/// Telling Soma about a message or a person.
struct ReportSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    @Environment(\.dismiss) private var dismiss
    var message: Chat.Message?
    var person: String?
    let name: String
    var talk: Conversation?
    @State private var reason: String?
    @State private var words = ""
    @State private var busy = false
    @State private var problem: String?
    private let reasons = [("mean", "Bullying or threats"), ("sexual", "Sexual"), ("spam", "Spam or a scam"), ("other", "Something else")]
    var body: some View {
        SheetFrame(title: message == nil ? "Report \(name)" : "Report message", act: (name: "Report", on: reason != nil, busy: busy, run: { send() })) {
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    if let problem { Problem(words: problem) }
                    if let message { Text("“\(message.text)”").font(.dm(15)).foregroundStyle(Color(palette.secondary)).lineLimit(4) }
                    Group2("What’s wrong?", note: "Soma’s team reads every report. \(name) isn’t told.") {
                        ForEach(reasons, id: \.0) { r in if r.0 != "mean" { Line() }; Button { reason = r.0 } label: { Row(title: r.1, lead: { EmptyView() }, tail: { Tick(on: reason == r.0) }) }.buttonStyle(RowPress()).accessibilityAddTraits(reason == r.0 ? .isSelected : []) }
                    }
                    if message == nil { Labeled(title: "What happened? (optional)") { TextField("", text: $words, axis: .vertical).lineLimit(3...8).modifier(InputBox()).accessibilityLabel("What happened") } }
                }
                .padding(16)
            }
        }
        .presentationDetents([.medium, .large])
    }
    private func send() {
        guard let reason else { return }
        busy = true
        Task {
            if let message, let talk { if await talk.report(message, reason) { done() } else { problem = talk.problem } }
            else if let person { do { try await model.core.tell("personReport", person, reason, words); done() } catch { problem = TogetherModel.words(error) } }
            busy = false
        }
    }
    private func done() { model.toast = Toast(words: "Thanks. We’ll look at it."); dismiss() }
}
