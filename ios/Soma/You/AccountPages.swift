import SomaKit
import SwiftUI

// MARK: - Account

struct AccountPage: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    @State private var me: Me?
    @State private var problem: String?
    @State private var school = false
    @State private var password = false
    @State private var deleting = false
    @State private var page: URL?
    var body: some View {
        SettingPage(title: "Account") {
            if let problem { Problem(words: problem) }
            if let m = me {
                Group2("Signing in") {
                    Row(title: "Email", detail: m.email) { EmptyView() } tail: { EmptyView() }; Line()
                    Button { password = true } label: { Row(title: m.password ? "Change password" : "Add a password", detail: m.password ? nil : "So you can log in without Google too") { EmptyView() } tail: { Chevron() } }.buttonStyle(RowPress())
                    if m.google { Line(); Row(title: "Google") { EmptyView() } tail: { Text("Connected").font(.dm(15)).foregroundStyle(Color(palette.secondary)) } }
                }
                Group2("School") {
                    Button { school = true } label: { Row(title: m.education.flatMap(Education.init)?.name ?? "What best describes you?", detail: m.university?.name) { EmptyView() } tail: { Chevron() } }.buttonStyle(RowPress())
                }
                Group2("Emails", note: "Study tips, new features and perks. Never more than now and then.") {
                    SwitchRow(title: "Email me news from Soma", on: Binding(get: { me?.emails ?? false }, set: { on in let old = me?.emails; me?.emails = on; Task { do { try await model.core.tell("saveEmails", on) } catch { me?.emails = old; problem = DayModel.words(error) } } }))
                }
                Group2 {
                    Button { page = model.legal("privacy") } label: { Row(title: "Privacy") { EmptyView() } tail: { Chevron() } }.buttonStyle(RowPress()); Line()
                    Button { page = model.legal("terms") } label: { Row(title: "Terms") { EmptyView() } tail: { Chevron() } }.buttonStyle(RowPress())
                }
                Button("Delete account") { deleting = true }.buttonStyle(TextButton(danger: true)).padding(.horizontal, 4)
            } else if problem == nil { WaitingRows(words: "Loading your account", rows: 4) }
        }
        .task { await load() }
        .sheet(isPresented: $school) { if let me { SchoolSheet(me: me) { Task { await load(); model.core.forgetSettings(); await model.load() } } } }
        .sheet(isPresented: $password) { PasswordSheet(adding: me?.password != true) { Task { await load() } } }
        .sheet(isPresented: $deleting) { DeleteSheet() }
        .sheet(isPresented: Binding(get: { page != nil }, set: { if !$0 { page = nil } })) { if let page { SafariPage(url: page).ignoresSafeArea() } }
    }
    private func load() async { do { me = try await model.core.ask("me"); problem = nil } catch { problem = DayModel.words(error) } }
}

/// What kind of student, and which university. Also a step of setup.
struct SchoolPick: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    @Binding var education: Education?
    @Binding var university: University?
    @State private var typed = ""
    @State private var found: [University] = []
    @FocusState private var typing: Bool
    var body: some View {
        VStack(alignment: .leading, spacing: 24) {
            Group2 { ForEach(Education.allCases, id: \.self) { e in if e != .middle { Line() }; PickRow(e.name, on: education == e) { withAnimation(.snappy(duration: 0.2)) { education = e } } } }
            if education?.hasUniversity == true {
                Labeled(title: "Which university?", note: university == nil ? "Optional. It sets your school’s colors and dates." : nil) {
                    if let u = university {
                        HStack { VStack(alignment: .leading, spacing: 2) { Text(u.name).font(.dm(16)); if let p = u.place { Text(p).font(.dm(13)).foregroundStyle(Color(palette.secondary)) } }; Spacer(); Button("Change") { university = nil; typing = true }.buttonStyle(TextButton()) }.padding(.horizontal, 16).padding(.vertical, 6).frame(minHeight: 54).modifier(Surface(radius: 12))
                    } else {
                        TextField("Search by name", text: $typed).autocorrectionDisabled().focused($typing).submitLabel(.search).modifier(InputBox(on: typing))
                        if !found.isEmpty { VStack(spacing: 0) { ForEach(found, id: \.self) { u in if u != found.first { Line() }; Button { university = u; typed = ""; found = []; typing = false } label: { Row(title: u.name, detail: u.place) { EmptyView() } tail: { EmptyView() } }.buttonStyle(RowPress()) } }.modifier(Surface(radius: 12)) }
                        else if typed.count > 2 { Text("Not on the list? Leave it empty.").font(.dm(14)).foregroundStyle(Color(palette.secondary)) }
                    }
                }
            }
        }
        .task(id: typed) {
            guard typed.trimmingCharacters(in: .whitespaces).count > 1 else { found = []; return }
            try? await Task.sleep(for: .milliseconds(180))
            if !Task.isCancelled, let list: [University] = try? await model.core.ask("universities", typed), !Task.isCancelled { found = Array(list.prefix(6)) }
        }
    }
}
private struct SchoolSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let me: Me, saved: () -> Void
    @State private var education: Education?
    @State private var university: University?
    @State private var busy = false
    @State private var problem: String?
    var body: some View {
        SheetFrame(title: "School", act: ("Save", education != nil, busy, save)) { ScrollView { VStack(alignment: .leading, spacing: 16) { if let problem { Problem(words: problem) }; SchoolPick(education: $education, university: $university) }.padding(16) }.scrollDismissesKeyboard(.interactively) }
            .onAppear { education = me.education.flatMap(Education.init); university = me.university }
    }
    private func save() { busy = true; Task { do { try await model.core.tell("saveMe", education?.rawValue, university); saved(); dismiss() } catch { problem = DayModel.words(error) }; busy = false } }
}

/// A new password, typed once where it can be shown.
struct PasswordFields: View {
    @Environment(\.palette) private var palette
    @Binding var password: String
    let go: () -> Void
    @State private var shown = false
    @FocusState private var on: Bool
    var body: some View {
        HStack(spacing: 0) {
            Group { if shown { TextField("New password", text: $password).textInputAutocapitalization(.never).autocorrectionDisabled() } else { SecureField("New password", text: $password) } }.textContentType(.newPassword).focused($on).submitLabel(.go).onSubmit(go)
            Button { shown.toggle(); on = true } label: { Image(systemName: shown ? "eye.slash" : "eye").foregroundStyle(Color(palette.muted)).frame(width: 44, height: 24).contentShape(.rect) }.buttonStyle(.plain).accessibilityLabel(shown ? "Hide password" : "Show password")
        }
        .modifier(InputBox(on: on)).onAppear { on = true }
    }
}
private struct PasswordSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    @Environment(\.dismiss) private var dismiss
    let adding: Bool, saved: () -> Void
    @State private var password = ""
    @State private var busy = false
    @State private var problem: String?
    var body: some View {
        SheetFrame(title: adding ? "Add a password" : "Change password", act: ("Save", password.count >= 6, busy, save)) {
            VStack(alignment: .leading, spacing: 16) {
                if let problem { Problem(words: problem) }
                PasswordFields(password: $password, go: save)
                Text(adding ? "At least 6 characters. You can log in with your email and this, or keep using Google." : "At least 6 characters.").font(.dm(14)).foregroundStyle(Color(palette.secondary))
                Spacer()
            }
            .padding(20)
        }
        .presentationDetents([.medium])
    }
    private func save() { guard password.count >= 6, !busy else { return }; busy = true; Task { do { try await model.core.tell("savePassword", password); password = ""; model.toast = Toast(words: "Password saved"); saved(); dismiss() } catch { problem = DayModel.words(error) }; busy = false } }
}

/// Two steps, so it can't happen by accident: read what goes, then type the word.
private struct DeleteSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    @Environment(\.dismiss) private var dismiss
    @State private var typed = ""
    @State private var busy = false
    @State private var problem: String?
    var body: some View {
        SheetFrame(title: "Delete account") {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    if let problem { Problem(words: problem) }
                    Text("This removes everything, for good").font(.dm(24, .semibold, relativeTo: .title2)).tracking(-0.4)
                    Text("Your plan, tasks, courses, grades, study time, files, friends, messages and character are deleted, and any subscription is cancelled. Nobody can bring them back, not even us.").font(.dm(16)).foregroundStyle(Color(palette.secondary)).fixedSize(horizontal: false, vertical: true)
                    Labeled(title: "Type DELETE to go on") { TextField("DELETE", text: $typed).textInputAutocapitalization(.characters).autocorrectionDisabled().modifier(InputBox()) }
                    Button(role: .destructive) { go() } label: { if busy { ProgressView() } else { Text("Delete my account") } }.buttonStyle(SoftButton(wide: true, danger: true)).disabled(typed != "DELETE" || busy)
                }
                .padding(20)
            }
        }
        .interactiveDismissDisabled(busy)
    }
    private func go() { busy = true; Task { do { try await model.core.tell("deleteAccount"); dismiss(); await model.signOut() } catch { problem = DayModel.words(error) }; busy = false } }
}

// MARK: - What Soma remembers

struct MemoryPage: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    @State private var got: Memory?
    @State private var problem: String?
    @State private var busy = false
    @State private var clearing = false
    @State private var editing: Memory.Note?
    struct Act: Encodable { var action: String; var enabled: Bool?; var id: String?; var key: String?; var title: String?; var note: String? }
    var body: some View {
        SettingPage(title: "What Soma remembers") {
            if let problem { Problem(words: problem) }
            if let m = got {
                Group2(note: m.on ? "What you tell Soma about how you study, and a short note on each conversation. Only you can see it." : "Soma starts every conversation fresh.") { SwitchRow(title: "Remember between conversations", on: Binding(get: { m.on }, set: { on in got?.on = on; act(Act(action: "set_enabled", enabled: on)) })) }
                if !m.facts.isEmpty { Group2("About you") { ForEach(m.facts) { f in if f.id != m.facts.first?.id { Line() }; line(f.words, f.learned ? "Learned from your chats" : nil) { remove("Forget this", Act(action: "forget", key: f.key)) } } } }
                if !m.notes.isEmpty { Group2("From conversations") { ForEach(m.notes) { n in if n.id != m.notes.first?.id { Line() }; line(n.title, n.note) { Button { editing = n } label: { Label("Change", systemImage: "pencil") }; remove("Forget this", Act(action: "forget_note", id: n.id)) } } } }
                if m.facts.isEmpty && m.notes.isEmpty { Text(m.on ? "Nothing yet. Tell Soma something like “I study best at night” and it’s kept here." : "").font(.dm(15)).foregroundStyle(Color(palette.secondary)).padding(.horizontal, 4) }
                else { Button("Forget everything") { clearing = true }.buttonStyle(TextButton(danger: true)).padding(.horizontal, 4).disabled(busy).confirmationDialog("Forget everything Soma remembers about you?", isPresented: $clearing, titleVisibility: .visible) { Button("Forget everything", role: .destructive) { act(Act(action: "clear")) } } message: { Text("Your plan and your chats stay.") } }
            } else if problem == nil { WaitingRows(words: "Loading what Soma remembers", rows: 4) }
        }
        .task { do { got = try await model.core.ask("memory", Act?.none) } catch { problem = DayModel.words(error) } }
        .sheet(item: $editing) { n in NoteSheet(note: n) { title, words in act(Act(action: "edit_note", id: n.id, title: title, note: words)) } }
    }
    private func line(_ title: String, _ detail: String?, @ViewBuilder more: () -> some View) -> some View {
        HStack(spacing: 0) { Row(title: title, detail: detail) { EmptyView() } tail: { EmptyView() }; Menu(content: more) { Image(systemName: "ellipsis").foregroundStyle(Color(palette.muted)).frame(width: 48, height: 48).contentShape(.rect) }.disabled(busy).accessibilityLabel("More for \(title)") }
    }
    private func remove(_ name: String, _ a: Act) -> some View { Button(role: .destructive) { act(a) } label: { Label(name, systemImage: "trash") } }
    private func act(_ a: Act) { busy = true; Task { do { got = try await model.core.ask("memory", a); problem = nil } catch { problem = DayModel.words(error); got = (try? await model.core.ask("memory", Act?.none)) ?? got }; busy = false } }
}
private struct NoteSheet: View {
    @Environment(\.dismiss) private var dismiss
    let note: Memory.Note, save: (String, String) -> Void
    @State private var title = ""
    @State private var words = ""
    var body: some View {
        SheetFrame(title: "Note", act: ("Save", !title.isEmpty && !words.isEmpty, false, { save(title, words); dismiss() })) {
            ScrollView { VStack(alignment: .leading, spacing: 20) { Labeled(title: "Title") { TextField("Title", text: $title).modifier(InputBox()) }; Labeled(title: "What to remember") { TextField("Note", text: $words, axis: .vertical).lineLimit(3...10).modifier(InputBox()) } }.padding(20) }
        }
        .presentationDetents([.medium, .large]).onAppear { title = note.title; words = note.note }
    }
}

// MARK: - Help

/// A conversation with the person who makes Soma.
struct HelpPage: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    @State private var said: [HelpMessage]?
    @State private var text = ""
    @State private var busy = false
    @State private var problem: String?
    @FocusState private var writing: Bool
    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 10) {
                if let list = said {
                    if list.isEmpty {
                        VStack(alignment: .leading, spacing: 8) { Text("Ask, or say what’s missing").font(.dm(24, .semibold, relativeTo: .title2)).tracking(-0.4); Text("You’re writing to the person who builds Soma. The answer comes back here.").font(.dm(16)).foregroundStyle(Color(palette.secondary)) }.padding(.top, 12)
                    }
                    ForEach(list) { m in
                        VStack(alignment: m.mine ? .trailing : .leading, spacing: 4) {
                            Text(m.text).font(.dm(16)).foregroundStyle(Color(m.mine ? palette.onFill : palette.text)).padding(.horizontal, 14).padding(.vertical, 10).background(Color(m.mine ? palette.fill : palette.raised), in: .rect(cornerRadius: 18)).textSelection(.enabled)
                            Text("\(m.mine ? "" : "Soma, ")\(Say.capital(Say.when(m.at)))").font(.dm(12)).foregroundStyle(Color(palette.muted)).padding(.horizontal, 6)
                        }
                        .frame(maxWidth: 300, alignment: m.mine ? .trailing : .leading).frame(maxWidth: .infinity, alignment: m.mine ? .trailing : .leading).accessibilityElement(children: .combine)
                    }
                } else if problem == nil { ProgressView().frame(maxWidth: .infinity).padding(40) }
            }
            .padding(16)
        }
        .defaultScrollAnchor(said?.isEmpty == false ? .bottom : .top).scrollDismissesKeyboard(.interactively)
        .background(Color(palette.background).ignoresSafeArea()).innerBar("Help and feedback")
        .safeAreaInset(edge: .bottom) {
            VStack(spacing: 8) {
                if let problem { Problem(words: problem) }
                HStack(alignment: .bottom, spacing: 8) {
                    TextField("Write to us", text: $text, axis: .vertical).lineLimit(1...6).focused($writing).modifier(InputBox(on: writing))
                    Button(action: send) { if busy { ProgressView().frame(width: 50, height: 50) } else { Image(systemName: "arrow.up").font(.system(size: 18, weight: .semibold)).foregroundStyle(Color(palette.onFill)).frame(width: 50, height: 50).background(Color(palette.fill), in: .circle) } }.buttonStyle(.plain).disabled(busy || text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty).accessibilityLabel("Send")
                }
            }
            .padding(.horizontal, 16).padding(.vertical, 10).background(Color(palette.background))
        }
        .task { while !Task.isCancelled { await load(); try? await Task.sleep(for: .seconds(20)) } }
    }
    private func load() async { do { let next: [HelpMessage] = try await model.core.ask("help"); if next != said { said = next }; problem = nil } catch is CancellationError {} catch { if said == nil { problem = DayModel.words(error) } } }
    private func send() { let words = text; busy = true; Task { do { said = try await model.core.ask("helpSend", words); text = ""; problem = nil; Tap.light() } catch { problem = DayModel.words(error) }; busy = false } }
}
