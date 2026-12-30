import SomaKit
import SwiftUI

/// The first minutes: a few answers, then Canvas and the calendar, so there's a plan to look at. The website's steps and numbers, saved as they go.
struct SetupView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    @State private var setup: Setup?
    @State private var step: Step = .birthday
    @State private var forward = true
    @State private var birthday = Calendar.current.date(byAdding: .year, value: -19, to: Date())!
    @State private var bornPicked = false
    @State private var tooYoung = false
    @State private var education: Education?
    @State private var university: University?
    @State private var heard: String?
    @State private var other = ""
    @State private var emails = true
    @State private var canvas = false
    @State private var calendar = false
    @State private var dressing = false
    @State private var busy = false
    @State private var problem: String?

    /// As the website numbers them. Its fifth, the free trial, needs a card, so it isn't here.
    enum Step: Int, CaseIterable { case birthday = 1, school = 2, heard = 7, canvas = 3, calendar = 4, ready = 6
        var place: Int { Self.allCases.firstIndex(of: self)! }
        var next: Step { Self.allCases[min(Self.allCases.count - 1, place + 1)] }
        var before: Step? { place == 0 ? nil : Self.allCases[place - 1] }
    }

    var body: some View {
        VStack(spacing: 0) {
            top
            if setup == nil {
                VStack { if let problem { Problem(words: problem, action: ("Try again", { Task { await load() } })) } else { ProgressView() } }.padding(24).frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                ScrollView {
                    VStack(alignment: .leading, spacing: 24) {
                        if let problem { Problem(words: problem) }
                        content
                    }
                    .padding(.horizontal, 20).padding(.top, 18).padding(.bottom, 24).frame(maxWidth: .infinity, alignment: .leading)
                }
                .scrollDismissesKeyboard(.interactively).id(step)
                .transition(.asymmetric(insertion: .move(edge: forward ? .trailing : .leading).combined(with: .opacity), removal: .opacity))
                foot
            }
        }
        .background(Color(palette.background).ignoresSafeArea())
        .task { await load() }
        .sheet(isPresented: $dressing) { CharacterView() }
    }

    private var top: some View {
        HStack(spacing: 12) {
            Button { if let b = step.before { go(to: b, back: true) } } label: { Image(systemName: "chevron.left").font(.system(size: 17, weight: .semibold)).frame(width: 44, height: 44).contentShape(.rect) }
                .buttonStyle(.plain).opacity(step.before == nil || step == .ready ? 0 : 1).disabled(step.before == nil || step == .ready || busy).accessibilityLabel("Back")
            Meter(share: Double(step.place + 1) / Double(Step.allCases.count), height: 5).animation(.snappy, value: step)
                .accessibilityHidden(false).accessibilityElement().accessibilityLabel("Step \(step.place + 1) of \(Step.allCases.count)")
            Menu { Button("Log out", role: .destructive) { Task { await model.signOut() } } } label: { Image(systemName: "ellipsis").frame(width: 44, height: 44).contentShape(.rect) }.accessibilityLabel("More")
        }
        .foregroundStyle(Color(palette.secondary)).padding(.horizontal, 8)
    }

    private func title(_ words: String, _ under: String?) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(words).font(.dm(30, .semibold, relativeTo: .largeTitle)).tracking(-0.7).fixedSize(horizontal: false, vertical: true).accessibilityAddTraits(.isHeader)
            if let under { Text(under).font(.dm(16)).foregroundStyle(Color(palette.secondary)).fixedSize(horizontal: false, vertical: true) }
        }
    }

    @ViewBuilder private var content: some View {
        switch step {
        case .birthday:
            title("When were you born?", "Soma is for students 13 and older. We only keep the year.")
            DatePicker("Birthday", selection: Binding(get: { birthday }, set: { birthday = $0; bornPicked = true; tooYoung = false }), in: ...Date(), displayedComponents: .date).datePickerStyle(.wheel).labelsHidden().frame(maxWidth: .infinity)
            if tooYoung { Problem(words: "Soma isn’t available for anyone under 13.") }
        case .school:
            title("What best describes you?", nil)
            SchoolPick(education: $education, university: $university)
        case .heard:
            title("How did you hear about Soma?", "Optional. It helps us find more students like you.")
            Flow { ForEach(setup?.heard ?? []) { h in Chip(name: h.name, on: heard == h.value) { heard = heard == h.value ? nil : h.value } } }
            if heard == "other" { TextField("Where?", text: $other).onChange(of: other) { other = String(other.prefix(100)) }.modifier(InputBox()) }
            Group2 { SwitchRow(title: "Email me study tips and new features", detail: "Turn it off any time in You.", on: $emails) }
        case .canvas:
            title("Bring in Canvas", "One link brings in your courses and everything due, and Soma plans your weeks around it.")
            CanvasSetup(university: education?.hasUniversity == true ? university?.name : nil) { canvas = true }
        case .calendar:
            title("Add your calendar", nil)
            CalendarsSetup { calendar = true }
        case .ready:
            VStack(alignment: .leading, spacing: 24) {
                Button { dressing = true } label: {
                    Portrait(looks: model.look.map { [$0] } ?? [], top: model.together.top, scene: model.look.flatMap(Look.init)?[.scene] ?? "library").frame(height: 260).clipShape(.rect(cornerRadius: 22))
                        .overlay(alignment: .bottomTrailing) { Label("Make it yours", systemImage: "pencil").font(.dm(14, .semibold)).foregroundStyle(Color(palette.text)).padding(.horizontal, 14).frame(minHeight: 40).background(Color(palette.card), in: .capsule).padding(12) }
                }
                .buttonStyle(.plain).accessibilityLabel("Change your character")
                title("You’re all set", "This is you in Soma. Your friends see your character when you study together, and it follows your face if you turn your camera on.")
                Group2 { SwitchRow(title: "Remind me when it’s time to study", detail: "A nudge from this phone before each block.", on: Binding(get: { model.reminders.lead != nil }, set: { on in Task { _ = await model.reminders.set(on ? 5 : nil) } })) }
            }
            .task { if model.together.wardrobe == nil { await model.together.loadWardrobe() } }
        }
    }

    private var foot: some View {
        let skips = (step == .canvas && !canvas) || (step == .calendar && !calendar)
        let ok = step == .birthday ? bornPicked || setup?.birthYear != nil : step == .school ? education != nil : true
        return Group {
            if skips { Button("Skip for now") { next() }.buttonStyle(SoftButton(wide: true)) }
            else { Button { next() } label: { if busy { ProgressView().tint(Color(palette.onFill)) } else { Text(step == .ready ? "Start using Soma" : "Continue") } }.buttonStyle(FillButton()).disabled(!ok) }
        }
        .disabled(busy).padding(.horizontal, 20).padding(.vertical, 12).background(Color(palette.background))
    }

    private func load() async {
        do {
            let s: Setup = try await model.core.ask("setup")
            if s.done, !model.demoSetup { await model.finishSetup(); return }
            setup = s; problem = nil; education = s.education.flatMap(Education.init); university = s.university
            // Without an age nothing else counts, so that's where they go on from.
            if s.birthYear != nil { step = s.step == 5 ? .ready : Step(rawValue: s.step) ?? .birthday }
            #if DEBUG
            if let p = model.place2.flatMap(Int.init).flatMap(Step.init) { model.place2 = nil; step = p }
            #endif
        } catch { problem = DayModel.words(error) }
    }
    private func go(to s: Step, back: Bool = false) { forward = !back; problem = nil; withAnimation(.snappy(duration: 0.3)) { step = s } }
    private func next() {
        guard !busy else { return }
        if step == .birthday, bornPicked, !Setup.oldEnough(birthday) { withAnimation { tooYoung = true }; return }
        busy = true; problem = nil
        Task {
            do {
                if step == .ready { try await model.core.tell("setupDone"); Tap.good(); await model.finishSetup() }
                else {
                    if step == .heard { try await model.core.tell("setupHeard", heard, other, emails) }
                    let year = bornPicked ? Calendar(identifier: .gregorian).component(.year, from: birthday) : nil
                    try await model.core.tell("setupStep", step.next.rawValue, year, education?.rawValue, university)
                    go(to: step.next)
                }
            } catch { problem = DayModel.words(error) }
            busy = false
        }
    }
}
