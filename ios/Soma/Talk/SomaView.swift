import EventKit
import EventKitUI
import MessageUI
import SomaKit
import SwiftUI

/// Ask Soma: say what's going on, and accept what it would do about it. Opened by the button in the middle of the tab bar.
struct SomaView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    @State private var chats = false
    @State private var dictation = Dictation()
    @State private var mail: Talk.Email?
    @State private var event: Talk.Event?
    @FocusState private var typing: Bool
    /// The edge of the screen lights up as it opens.
    @State private var opening = false
    @State private var happy = false

    var body: some View {
        @Bindable var talk = model.talk
        @Bindable var model = model
        NavigationStack {
            ScrollViewReader { scroll in
                ScrollView {
                    if let ready = talk.ready, ready.access != "on" { closed(ready) } else {
                        LazyVStack(alignment: .leading, spacing: 22) {
                            if let t = talk.talk { ForEach(t.messages) { message($0) } } else if !talk.asking { hello }
                            if talk.asking { waiting }
                            Color.clear.frame(height: 1).id("end")
                        }
                        .padding(.horizontal, 18).padding(.top, 20).padding(.bottom, 10)
                    }
                }
                .modifier(FromTheEnd(on: talk.talk != nil))
                .scrollDismissesKeyboard(.interactively)
                .onChange(of: talk.talk?.messages.count) { withAnimation(.easeOut(duration: 0.3)) { scroll.scrollTo("end", anchor: .bottom) } }
                .onChange(of: talk.arriving) { scroll.scrollTo("end", anchor: .bottom) }
                .onChange(of: typing) { if typing { Task { try? await Task.sleep(for: .seconds(0.3)); withAnimation { scroll.scrollTo("end", anchor: .bottom) } } } }
            }
            .background(Color(palette.background).ignoresSafeArea())
            .safeAreaInset(edge: .bottom, spacing: 0) { VStack(spacing: 0) { if talk.ready?.access != "off" { box }; RunningBars() }.background(Color(palette.background)) }
            .tabTop("Ask Soma", over: true) {
                TopButton(name: "Your chats", icon: "clock.arrow.circlepath") { chats = true }
                TopButton(name: "New chat", icon: "square.and.pencil") { withAnimation(.snappy) { talk.startNew() }; typing = true }.disabled(talk.talk == nil).opacity(talk.talk == nil ? 0.4 : 1)
            }
        }
        .sheet(isPresented: $chats) { ChatsSheet() }
        .sheet(isPresented: $model.showCanvas) { CanvasLinkSheet() }
        .sheet(item: $mail) { MailSheet(email: $0).ignoresSafeArea() }
        .sheet(item: $event) { EventSheet(event: $0).ignoresSafeArea() }
        .overlay { EdgeGlow(on: opening || dictation.listening || talk.asking && talk.arriving.isEmpty, level: dictation.level, calm: !dictation.listening && !opening) }
        .task { opening = true; try? await Task.sleep(for: .seconds(1.7)); opening = false }
        .task { await talk.load() }
        .onChange(of: model.question, initial: true) { 
            guard let q = model.question else { return }
            model.question = nil
            // Still answering the last one: this waits in the box rather than getting lost.
            if talk.asking { talk.draft = q } else { talk.startNew(); Task { await talk.send(q) } }
        }
        .onDisappear { dictation.stop() }
    }

    // MARK: Before the first message

    private var hello: some View {
        VStack(alignment: .leading, spacing: 18) {
            Buddy(size: 56, open: dictation.listening, happy: happy).padding(.bottom, 4).onTapGesture { Tap.light(); happy = true; Task { try? await Task.sleep(for: .seconds(0.45)); happy = false } }
            Text("What do you need to get done?").font(.dm(28, .semibold, relativeTo: .title)).tracking(-0.6)
            Text("Plan, move, check off or ask about anything. Nothing changes until you accept it.").font(.dm(16)).foregroundStyle(Color(palette.secondary))
            VStack(spacing: 0) {
                ForEach(model.talk.ready?.starters ?? ["Plan my week", "What’s due soon?", "Help me focus today"], id: \.self) { s in
                    if s != model.talk.ready?.starters.first, s != "Plan my week" { Line() }
                    Button { Task { await model.talk.send(s) } } label: { Row(title: s) { EmptyView() } tail: { Image(systemName: "arrow.up").font(.system(size: 13, weight: .semibold)).foregroundStyle(Color(palette.accent)) } }.buttonStyle(RowPress())
                }
            }
            .modifier(Surface()).padding(.top, 4)
            if model.talk.ready?.canvas == false {
                Button { model.showCanvas = true } label: { Label("Connect Canvas so Soma sees your assignments", systemImage: "link") }.buttonStyle(TextButton())
            }
        }
        .padding(.top, 16)
    }
    private func closed(_ ready: TalkReady) -> some View {
        Nothing(icon: "sparkles", title: ready.access == "off" ? "Asking Soma is part of Premium" : "Couldn’t check your plan", words: ready.access == "off" ? "Your account doesn’t have it right now. Your plan, tasks, timer and study rooms all keep working." : "Nothing about your account has changed. Try again in a moment.", action: ready.access == "off" ? nil : ("Try again", { Task { await model.talk.load() } })).padding(.top, 60)
    }

    // MARK: Messages

    @ViewBuilder private func message(_ m: Talk.Message) -> some View {
        if m.mine {
            Text(m.words).font(.dm(16)).padding(.horizontal, 15).padding(.vertical, 10).background(Color(palette.raised), in: .rect(cornerRadius: 18)).textSelection(.enabled)
                .frame(maxWidth: .infinity, alignment: .trailing).padding(.leading, 44).accessibilityLabel("You: \(m.words)")
        } else {
            VStack(alignment: .leading, spacing: 14) {
                Words(text: m.words)
                if !m.offers.isEmpty { Offers(message: m) }
                ForEach(m.emails, id: \.subject) { e in
                    ready("envelope", "Email\(e.to.isEmpty ? "" : " to \(e.to)")", e.subject, e.why ?? e.body, "Open the email") { MFMailComposeViewController.canSendMail() ? mail = e : e.link.map { UIApplication.shared.open($0) } }
                }
                ForEach(m.events, id: \.title) { e in ready("calendar", e.when, e.title, e.details ?? "", "Add to calendar") { event = e } }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
    /// Something for them to send or add themselves.
    private func ready(_ icon: String, _ over: String, _ title: String, _ words: String, _ action: String, _ run: @escaping () -> Void) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Label(over, systemImage: icon).font(.dm(13, .medium)).foregroundStyle(Color(palette.secondary)).lineLimit(1)
            Text(title).font(.dm(16, .semibold))
            if !words.isEmpty { Text(words).font(.dm(14)).foregroundStyle(Color(palette.secondary)).lineLimit(4) }
            Button(action, action: run).buttonStyle(SolidButton(small: true))
        }
        .padding(16).frame(maxWidth: .infinity, alignment: .leading).modifier(Surface())
    }

    @ViewBuilder private var waiting: some View {
        if model.talk.arriving.isEmpty { Thinking() } else { Words(text: model.talk.arriving).accessibilityAddTraits(.updatesFrequently) }
    }

    // MARK: The box

    private var box: some View {
        @Bindable var talk = model.talk
        let out = talk.ready?.budget?.out == true, empty = talk.draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        return VStack(alignment: .leading, spacing: 8) {
            if let words = talk.problem ?? dictation.problem { Problem(words: words, action: ("Close", { talk.problem = nil; dictation.problem = nil })) }
            HStack(alignment: .bottom, spacing: 2) {
                TextField(out ? "Asking is paused" : "Message Soma", text: $talk.draft, axis: .vertical).lineLimit(1...6).font(.dm(16)).focused($typing).disabled(out)
                    .padding(.leading, 16).padding(.vertical, 13).accessibilityLabel("Message Soma")
                Button {
                    if dictation.listening { dictation.stop() } else { Task { await dictation.start(after: talk.draft) { talk.draft = $0 } } }
                } label: { Image(systemName: dictation.listening ? "stop.fill" : "mic").font(.system(size: 17, weight: .medium)).foregroundStyle(Color(dictation.listening ? palette.danger : palette.secondary)).symbolEffect(.pulse, isActive: dictation.listening).frame(width: 42, height: 48).contentShape(.rect) }
                    .disabled(out).accessibilityLabel(dictation.listening ? "Stop dictating" : "Dictate")
                Button { dictation.stop(); let words = talk.draft; Task { await talk.send(words) } } label: {
                    Image(systemName: "arrow.up").font(.system(size: 16, weight: .bold)).foregroundStyle(Color(empty || talk.asking ? palette.muted : palette.onFill)).frame(width: 34, height: 34).background(Color(empty || talk.asking ? palette.raised : palette.fill), in: .circle).frame(width: 46, height: 48).contentShape(.rect)
                }
                .disabled(empty || talk.asking || out).accessibilityLabel("Send")
            }
            .buttonStyle(.plain).background(Color(palette.card), in: .rect(cornerRadius: 24)).overlay(RoundedRectangle(cornerRadius: 24).stroke(Color(typing ? palette.accent : palette.border), lineWidth: typing ? 1.5 : 1))
            if let b = talk.ready?.budget, b.out || b.percent >= 60 { Text(b.words).font(.dm(12)).foregroundStyle(Color(b.out ? palette.danger : palette.muted)).padding(.horizontal, 12) }
        }
        .padding(.horizontal, 12).padding(.top, 8).padding(.bottom, 10)
        .background(Color(palette.background))
    }
}

/// Opens at the newest message, while a short chat still starts at the top.
struct FromTheEnd: ViewModifier {
    let on: Bool
    func body(content: Content) -> some View {
        if #available(iOS 18, *) { content.defaultScrollAnchor(on ? .bottom : .top, for: .initialOffset).defaultScrollAnchor(.top, for: .alignment) } else { content.defaultScrollAnchor(on ? .bottom : .top) }
    }
}

/// Soma's words, in paragraphs and bullets.
struct Words: View {
    @Environment(\.palette) private var palette
    let text: String
    var body: some View {
        VStack(alignment: .leading, spacing: 9) {
            ForEach(Array(Prose.blocks(text).enumerated()), id: \.offset) { _, b in
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    if let bullet = b.bullet { Text(bullet).font(.dm(16)).monospacedDigit().foregroundStyle(Color(palette.muted)).accessibilityHidden(true) }
                    Text(b.words).font(.dm(16)).lineSpacing(3).fixedSize(horizontal: false, vertical: true)
                }
            }
        }
        .textSelection(.enabled).frame(maxWidth: .infinity, alignment: .leading)
    }
}

private struct Thinking: View {
    @Environment(\.palette) private var palette
    @State private var began = Date()
    var body: some View {
        TimelineView(.periodic(from: began, by: 1)) { c in
            let t = c.date.timeIntervalSince(began)
            HStack(spacing: 12) {
                // Reading the plan.
                Buddy(size: 28, open: true)
                // Only what's known: it hasn't answered yet.
                Text(t < 16 ? "Thinking" : "Still thinking. Big plans can take a minute.").font(.dm(14)).foregroundStyle(Color(palette.secondary)).contentTransition(.opacity).modifier(Shimmer())
            }
        }
        .frame(minHeight: 36).accessibilityElement(children: .ignore).accessibilityLabel("Soma is thinking")
        .onAppear { UIAccessibility.post(notification: .announcement, argument: "Soma is thinking") }
    }
}

/// What a reply would change, each with its own yes and no.
private struct Offers: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    let message: Talk.Message
    var body: some View {
        let open = message.offers.filter { $0.state == .open }, busy = !model.talk.saving.isEmpty
        VStack(spacing: 0) {
            ForEach(message.offers) { o in
                if o.id != message.offers.first?.id { Line(inset: 48) }
                HStack(spacing: 12) {
                    Image(systemName: o.icon).font(.system(size: 11, weight: .bold)).foregroundStyle(.white).frame(width: 22, height: 22).background(Color(hex: o.color), in: .circle).opacity(o.state == .dismissed || o.state == .gone ? 0.4 : 1).accessibilityHidden(true)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(o.title).font(.dm(15, .medium)).lineLimit(3)
                        Text([o.when, o.note].compactMap { $0 }.joined(separator: " · ")).font(.dm(13)).foregroundStyle(Color(palette.secondary))
                    }
                    .frame(maxWidth: .infinity, alignment: .leading).accessibilityElement(children: .combine)
                    switch o.state {
                    case .open:
                        if model.talk.saving.contains(o.id) { ProgressView().frame(width: 88) } else {
                            HStack(spacing: 0) {
                                Button { Task { await model.talk.answer(message, [o.id], accept: false) } } label: { Image(systemName: "xmark").font(.system(size: 14, weight: .semibold)).foregroundStyle(Color(palette.secondary)).frame(width: 44, height: 48).contentShape(.rect) }.accessibilityLabel("Dismiss: \(o.title)")
                                Button { Task { await model.talk.answer(message, [o.id], accept: true) } } label: { Image(systemName: "checkmark").font(.system(size: 14, weight: .bold)).foregroundStyle(Color(palette.onFill)).frame(width: 36, height: 36).background(Color(palette.fill), in: .circle).frame(width: 44, height: 48).contentShape(.rect) }.accessibilityLabel("Accept: \(o.title)")
                            }
                            .buttonStyle(.plain).disabled(busy)
                        }
                    case .accepted: Label("Done", systemImage: "checkmark").font(.dm(13, .semibold)).foregroundStyle(Color(palette.success)).labelStyle(TightLabel())
                    case .dismissed: Text("Dismissed").font(.dm(13)).foregroundStyle(Color(palette.muted))
                    case .gone: Text("Expired").font(.dm(13)).foregroundStyle(Color(palette.muted))
                    }
                }
                .padding(.leading, 14).padding(.trailing, o.state == .open ? 8 : 16).padding(.vertical, 9).frame(minHeight: 58)
            }
            if open.count > 1 {
                Line(inset: 0)
                Button { Task { await model.talk.answer(message, nil, accept: true) } } label: { Text("Accept all \(open.count)").font(.dm(15, .semibold)).foregroundStyle(Color(palette.accent)).frame(maxWidth: .infinity, minHeight: 50).contentShape(.rect) }.buttonStyle(RowPress()).disabled(busy)
            }
        }
        .modifier(Surface())
    }
}

private struct ChatsSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    @Environment(\.dismiss) private var dismiss
    var body: some View {
        SheetFrame(title: "Your chats", leave: "Close") {
            List {
                if let list = model.talk.list {
                    if list.isEmpty { Nothing(icon: "bubble.left.and.text.bubble.right", title: "No chats yet", words: "What you ask Soma, here or on a computer, is kept here.").plainRow() }
                    ForEach(list) { c in
                        Button { Task { await model.talk.open(c.id); dismiss() } } label: {
                            Row(title: c.title, detail: Say.capital(Say.when(c.at))) { EmptyView() } tail: { Tick(on: c.id == model.talk.talk?.id) }
                        }
                        .buttonStyle(.plain).listRowInsets(EdgeInsets()).listRowBackground(Color(palette.card)).listRowSeparatorTint(Color(palette.border))
                        .swipeActions { Button("Delete", role: .destructive) { Task { await model.talk.delete(c.id) } } }
                    }
                } else { WaitingRows(words: "Loading your chats").plainRow() }
            }
            .listStyle(.insetGrouped).scrollContentBackground(.hidden)
        }
        .presentationDetents([.medium, .large])
    }
}

extension Talk.Email: @retroactive Identifiable { public var id: String { subject + to } }
extension Talk.Event: @retroactive Identifiable { public var id: String { title + when } }

private struct MailSheet: UIViewControllerRepresentable {
    @Environment(\.dismiss) private var dismiss
    let email: Talk.Email
    func makeCoordinator() -> Ender { Ender { dismiss() } }
    func makeUIViewController(context: Context) -> MFMailComposeViewController {
        let c = MFMailComposeViewController(); c.mailComposeDelegate = context.coordinator
        c.setToRecipients(email.to.split(separator: ",").map(String.init)); c.setSubject(email.subject); c.setMessageBody(email.body, isHTML: false)
        return c
    }
    func updateUIViewController(_ c: MFMailComposeViewController, context: Context) {}
}
private struct EventSheet: UIViewControllerRepresentable {
    @Environment(\.dismiss) private var dismiss
    let event: Talk.Event
    func makeCoordinator() -> Ender { Ender { dismiss() } }
    func makeUIViewController(context: Context) -> EKEventEditViewController {
        let store = EKEventStore(), e = EKEvent(eventStore: store), c = EKEventEditViewController()
        e.title = event.title; e.startDate = event.start; e.endDate = event.end; e.isAllDay = event.allDay; e.notes = event.details
        c.eventStore = store; c.event = e; c.editViewDelegate = context.coordinator
        return c
    }
    func updateUIViewController(_ c: EKEventEditViewController, context: Context) {}
}
private final class Ender: NSObject, @preconcurrency MFMailComposeViewControllerDelegate, @preconcurrency EKEventEditViewDelegate {
    let end: () -> Void
    init(_ end: @escaping () -> Void) { self.end = end }
    @MainActor func mailComposeController(_ controller: MFMailComposeViewController, didFinishWith result: MFMailComposeResult, error: Error?) { end() }
    @MainActor func eventEditViewController(_ controller: EKEventEditViewController, didCompleteWith action: EKEventEditViewAction) { end() }
}
