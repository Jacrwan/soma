import SomaKit
import SwiftUI

/// The room: everyone at a desk, and under it what you send, your timer, and what's beside the room.
struct RoomScreen: View {
    @Environment(AppModel.self) private var model
    @Environment(FocusTimer.self) private var timer
    @Environment(\.palette) private var palette
    enum Sheet: String, Identifiable { case you, people, work, chat, focus, place, sees; var id: String { rawValue } }
    @State private var sheet: Sheet?
    @State private var leaving = false
    @AppStorage("room.explained") private var explained = false

    var body: some View {
        let room = model.room
        GeometryReader { screen in VStack(spacing: 0) {
            top(room)
            ZStack(alignment: .top) {
                RoomPicture(room: room).ignoresSafeArea(edges: .horizontal)
                    .accessibilityElement().accessibilityLabel("A study room with \(names(room))")
                if room.opening { VStack(spacing: 12) { ProgressView().tint(.white); Text("Opening \(room.name)").font(.dm(15, .medium)).foregroundStyle(.white) }.frame(maxWidth: .infinity, maxHeight: .infinity).background(Color(OKLCH(40, 0.05, 55))) }
                notes(room)
            }
            // With a sheet over the lower half, everyone moves up into what's left, you too.
            .frame(height: sheet == nil ? nil : max(180, (screen.size.height + screen.safeAreaInsets.top + screen.safeAreaInsets.bottom) * 0.5 - screen.safeAreaInsets.top - 42)).clipped()
            if sheet != nil { Spacer(minLength: 0) }
            bar(room)
        } }
        .background(Color(palette.background).ignoresSafeArea())
        .background(Color(palette.header).ignoresSafeArea(edges: .top))
        .foregroundStyle(Color(palette.text)).tint(Color(palette.accent))
        .sheet(item: $sheet, onDismiss: { room.eye(false) }) { s in
            Group {
                switch s {
                case .you: YouInRoom()
                case .people: PeopleInRoom()
                case .work: WorkInRoom(pick: { sheet = .focus })
                case .chat: ChatInRoom()
                case .focus: FocusInRoom()
                case .place: PlaceInRoom()
                case .sees: SeesInRoom()
                }
            }
            .presentationBackgroundInteraction(.enabled(upThrough: .medium))
        }
        .confirmationDialog("Leave \(room.name)?", isPresented: $leaving, titleVisibility: .visible) { Button("Leave the room", role: .destructive) { Task { await room.leave() } }; Button("Keep my seat and look around") { room.hide() } } message: { Text(timer.session == nil ? "Your seat goes to someone else." : "Your timer keeps running.") }
        .onAppear { UIApplication.shared.isIdleTimerDisabled = true; if !explained { sheet = .sees; explained = true } }
        .onDisappear { UIApplication.shared.isIdleTimerDisabled = false }
        .onChange(of: noteNow, initial: true) { room.say(noteNow) }
        .task { while !Task.isCancelled { try? await Task.sleep(for: .seconds(20)); room.say(noteNow) } }
        #if DEBUG
        .task { if let p = model.place2, let s = Sheet(rawValue: p) { try? await Task.sleep(for: .seconds(3)); sheet = s; model.place2 = nil; if ProcessInfo.processInfo.arguments.contains("-camera") { room.camera(true) } } }
        #endif
    }

    private var noteNow: String { timer.session.map { s in s.isPaused ? "\(s.course.name), paused" : "\(s.course.name), \(Length.short(minutes: s.elapsed(at: Date()) / 60))" } ?? "Timer off" }
    private func names(_ r: RoomModel) -> String { let n = r.now?.people.map(\.name) ?? []; return n.isEmpty ? "nobody else yet" : n.formatted(.list(type: .and)) }

    // MARK: Top

    private func top(_ room: RoomModel) -> some View {
        HStack(spacing: 4) {
            Button { room.hide() } label: { Image(systemName: "chevron.down").font(.system(size: 18, weight: .semibold)).frame(width: 44, height: 44).contentShape(.rect) }.accessibilityLabel("Back to Soma").accessibilityHint("You keep your seat. Your microphone and camera turn off.")
            VStack(alignment: .leading, spacing: 1) {
                Text(room.name).font(.dm(18, .semibold, relativeTo: .title3)).lineLimit(1).accessibilityAddTraits(.isHeader)
                if let now = room.now { Text("\(now.people.count + 1) of 6 here · \(now.open ? "Open to \(now.school)" : "Invited only")").font(.dm(13)).monospacedDigit().foregroundStyle(Color(palette.headerSecondary)).lineLimit(1) }
            }
            Spacer(minLength: 4)
            Menu {
                Button { room.quiet(!(room.now?.quiet ?? false)) } label: { Label(room.now?.quiet == true ? "Turn the sound on" : "Turn the sound off", systemImage: room.now?.quiet == true ? "speaker.wave.2" : "speaker.slash") }
                if room.now?.picksPlace == true { Button { sheet = .place } label: { Label("Background", systemImage: "photo") } }
                Button { sheet = .sees } label: { Label("What others see", systemImage: "eye") }
            } label: { Image(systemName: "ellipsis").font(.system(size: 18, weight: .semibold)).frame(width: 44, height: 44).contentShape(.rect) }.accessibilityLabel("More")
            Button("Leave") { if timer.session != nil || (room.now?.people.isEmpty == false) { leaving = true } else { Task { await room.leave() } } }.font(.dm(15, .semibold)).padding(.horizontal, 14).frame(minHeight: 36).background(Color(palette.header == palette.background ? palette.raised : palette.headerPick), in: .rect(cornerRadius: 10)).frame(minHeight: 44).contentShape(.rect)
        }
        .buttonStyle(.plain).foregroundStyle(Color(palette.headerText)).padding(.leading, 6).padding(.trailing, 12).padding(.bottom, 6)
        .background(Color(palette.header).ignoresSafeArea(edges: .top)).dynamicTypeSize(...DynamicTypeSize.xxLarge)
    }

    /// One thing at a time over the picture, and only when it matters.
    @ViewBuilder private func notes(_ room: RoomModel) -> some View {
        VStack(spacing: 8) {
            if let p = room.problem ?? room.now?.error { note(p) { Button("Close") { room.problem = nil; room.calm() } } }
            else if room.now?.real == .on { note("Everyone here sees your real camera.") { Button("Hide it") { room.real(false) } } }
            else if room.now?.tap == true { note("Your iPhone is holding the sound back.") { Button("Hear the room") { room.hear() } } }
            else if let s = room.now?.says { note(s.words) { if let again = s.again { Button(again) { room.again() } } } }
        }
        .padding(10).animation(.easeOut(duration: 0.2), value: room.now?.says?.words)
    }
    private func note(_ words: String, @ViewBuilder action: () -> some View) -> some View {
        HStack(spacing: 12) { Text(words).font(.dm(14)).fixedSize(horizontal: false, vertical: true); Spacer(minLength: 0); action().font(.dm(14, .semibold)).foregroundStyle(Color(palette.accent)).frame(minHeight: 36) }
            .buttonStyle(.plain).padding(.horizontal, 14).padding(.vertical, 5).frame(minHeight: 42).background(Color(palette.card), in: .rect(cornerRadius: 12)).transition(.opacity)
    }

    // MARK: Bottom

    private func bar(_ room: RoomModel) -> some View {
        let now = room.now, mic = now?.mic == .on, cam = now?.camera.live ?? false
        return VStack(spacing: 6) {
            RoomTimerStrip(pick: { sheet = .focus })
            HStack(spacing: 0) {
                tool(mic ? "mic.fill" : "mic.slash", mic ? "Mic on" : "Mic off", lit: mic, off: now?.line != .on || now?.mic == .asking) { room.mic(!mic) }
                tool(cam ? "video.fill" : "video.slash", cam ? "Camera on" : "Camera off", lit: cam, off: now == nil || now?.camera.busy == true) { if cam { room.camera(false) } else { sheet = .you; room.camera(true) } }
                tool("face.smiling", "You", on: sheet == .you) { sheet = .you }
                tool("person.2", "People", on: sheet == .people) { sheet = .people }
                tool("checklist", "Tasks", on: sheet == .work) { sheet = .work }
                tool("bubble", "Chat", on: sheet == .chat, count: room.unread) { sheet = .chat }
            }
        }
        .padding(.horizontal, 8).padding(.top, 8).background(Color(palette.background).ignoresSafeArea(edges: .bottom)).dynamicTypeSize(...DynamicTypeSize.xLarge)
    }
    private func tool(_ icon: String, _ name: String, lit: Bool = false, on: Bool = false, off: Bool = false, count: Int = 0, _ run: @escaping () -> Void) -> some View {
        Button(action: run) {
            VStack(spacing: 4) {
                Image(systemName: icon).font(.system(size: 19, weight: .medium)).foregroundStyle(Color(lit ? palette.onFill : palette.text)).frame(width: 50, height: 34).background(Color(lit ? palette.fill : palette.raised).opacity(lit || on ? 1 : 0), in: .rect(cornerRadius: 11))
                    .overlay(alignment: .topTrailing) { if count > 0 { Badge(count: count).offset(x: 2, y: -4) } }
                Text(name).font(.dm(11, .medium)).foregroundStyle(Color(lit || on ? palette.text : palette.secondary)).lineLimit(1).minimumScaleFactor(0.8)
            }
            .frame(maxWidth: .infinity, minHeight: 58).contentShape(.rect).opacity(off ? 0.45 : 1)
        }
        .buttonStyle(.plain).disabled(off).accessibilityLabel(count > 0 ? "\(name), \(count) new" : name).accessibilityAddTraits(lit ? .isSelected : [])
    }
}

/// Focus across the middle: what it's on and for how long, or the button that starts it.
private struct RoomTimerStrip: View {
    @Environment(FocusTimer.self) private var timer
    @Environment(\.palette) private var palette
    let pick: () -> Void
    var body: some View {
        if let s = timer.session {
            HStack(spacing: 10) {
                Dot(color: s.course.color, size: 10)
                VStack(alignment: .leading, spacing: 0) {
                    Text(s.task.isEmpty ? s.course.name : s.task).font(.dm(15, .semibold)).lineLimit(1)
                    if s.isPaused { Text("Paused").font(.dm(12)).foregroundStyle(Color(palette.secondary)) } else if !s.task.isEmpty { Text(s.course.name).font(.dm(12)).foregroundStyle(Color(palette.secondary)).lineLimit(1) }
                }
                Spacer(minLength: 6)
                Clock(session: s).font(.dm(20, .semibold)).tracking(-0.5)
                Button { Task { await timer.toggle() } } label: { PlayPause(playing: !s.isPaused).font(.system(size: 16, weight: .semibold)).frame(width: 44, height: 44).contentShape(.rect) }.accessibilityLabel(s.isPaused ? "Resume" : "Pause")
                Button { Task { await timer.finish() } } label: { Image(systemName: "stop.fill").font(.system(size: 16, weight: .semibold)).frame(width: 44, height: 44).contentShape(.rect) }.accessibilityLabel("Finish")
            }
            .buttonStyle(.plain).padding(.leading, 16).padding(.trailing, 4).frame(minHeight: 52).background(Color(palette.raised), in: .rect(cornerRadius: 14)).padding(.horizontal, 4)
        } else {
            Button(action: pick) { Label("Focus", systemImage: "play.fill") }.buttonStyle(FillButton()).padding(.horizontal, 4)
        }
    }
}

// MARK: - Sheets

/// Your camera, your real face if you want, your character, and faces to pull.
private struct YouInRoom: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    @State private var asking = false
    @State private var dressing = false
    private let faces = [("smile", "Smile"), ("gasp", "Surprised"), ("sad", "Sad"), ("cry", "Cry"), ("mad", "Angry"), ("wink", "Wink"), ("yawn", "Yawn")]
    var body: some View {
        let room = model.room, now = room.now, cam = now?.camera ?? .off
        SheetFrame(title: now?.real == .on ? "Everyone here sees this" : "You", leave: "Done") {
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    if let words = says(cam) { Label { Text(words) } icon: { if cam.busy { ProgressView() } else { Image(systemName: "video.slash") } }.font(.dm(15)).foregroundStyle(Color(palette.secondary)) }
                    HStack(spacing: 10) {
                        if cam.live || cam.busy {
                            Button("Turn camera off") { room.camera(false) }.buttonStyle(SoftButton(wide: true))
                            if cam.live { Button("Recenter") { room.center(); Tap.light() }.buttonStyle(SoftButton()).accessibilityHint("Look straight at the phone first") }
                        } else { Button { room.camera(true) } label: { Label("Turn camera on", systemImage: "video.fill").frame(maxWidth: .infinity) }.buttonStyle(SolidButton()) }
                    }
                    Text(now?.real == .on ? "Leaving the room or turning the camera off stops it too." : "Your character does what you do. The room sees when you pick up a phone. The picture never leaves this iPhone.").font(.dm(14)).foregroundStyle(Color(palette.secondary)).fixedSize(horizontal: false, vertical: true)
                    if cam.live, now?.real != .on, let doing = now?.doing { Text("The room sees you \(Text(doing.words).fontWeight(.semibold)).").font(.dm(14)) }
                    if cam.live { real(room, now) }
                    if !cam.live { Labeled(title: "Or pull a face") { LazyVGrid(columns: [GridItem(.adaptive(minimum: 96), spacing: 8)], spacing: 4) { ForEach(faces, id: \.0) { f in Button { room.face(f.0); Tap.light() } label: { Text(f.1).lineLimit(1).minimumScaleFactor(0.6).frame(maxWidth: .infinity) }.buttonStyle(SoftButton(small: true)) } } } }
                    Button { dressing = true } label: { Row(title: "Change your character", lead: { Face(name: model.name, look: model.look, top: model.together.top, size: 36) }, tail: { Chevron() }) }.buttonStyle(RowPress()).modifier(Surface())
                }
                .padding(20)
            }
        }
        .presentationDetents([.medium, .large])
        .onChange(of: cam.live, initial: true) { room.eye(cam.live) }
        .sheet(isPresented: $dressing) { CharacterView() }
    }
    private func says(_ c: RoomNow.Camera) -> String? {
        switch c {
        case .asking: "Starting your camera"
        case .loading: "Getting ready to follow your face"
        case .lost: "Can’t see a face. Move into the light, or closer."
        case .denied: "Soma can’t use the camera. Turn it on in the iPhone’s Settings, under Soma."
        case .none: "No camera found."
        case .failed: "The camera didn’t start. Close other apps that use it, then try again."
        case .off, .on: nil
        }
    }
    @ViewBuilder private func real(_ room: RoomModel, _ now: RoomNow?) -> some View {
        if now?.real == .on { Button { room.real(false) } label: { Text("Back to my character").frame(maxWidth: .infinity) }.buttonStyle(SolidButton()) }
        else if asking || now?.real == .starting {
            VStack(alignment: .leading, spacing: 12) {
                Text("Show your real face?").font(.dm(17, .semibold))
                Text("Everyone here, and anyone who joins, sees you and what’s behind you until you switch back. Soma doesn’t record it, but someone could take a screenshot.").font(.dm(14)).foregroundStyle(Color(palette.secondary)).fixedSize(horizontal: false, vertical: true)
                HStack(spacing: 10) {
                    Button(now?.real == .starting ? "Starting" : "Show my camera") { asking = false; room.real(true) }.buttonStyle(SolidButton()).disabled(now?.real == .starting || now?.may != true)
                    Button("Keep my character") { asking = false; room.real(false) }.buttonStyle(SoftButton())
                }
            }
            .padding(16).frame(maxWidth: .infinity, alignment: .leading).modifier(Surface())
        } else {
            VStack(alignment: .leading, spacing: 8) {
                Button { asking = true } label: { Label("Show my real camera", systemImage: "person.crop.square").frame(maxWidth: .infinity) }.buttonStyle(SoftButton(wide: true)).disabled(now?.may != true)
                if let w = [RoomNow.Real.full: "Real cameras are paused for now, so everyone is their character. Voices still work.", .failed: "Your camera didn’t get through. Try again.", .plan: "Your plan doesn’t include showing your real camera. Your character and your voice work as always."][now?.real ?? .off] { Text(w).font(.dm(13)).foregroundStyle(Color(palette.secondary)) }
            }
        }
    }
}

/// Who is here, who was, and who to invite.
private struct PeopleInRoom: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    enum Ask: Identifiable { case lead(RoomNow.Mate), remove(RoomNow.Mate), block(RoomNow.Mate); var id: String { switch self { case .lead(let m): "l\(m.id)"; case .remove(let m): "r\(m.id)"; case .block(let m): "b\(m.id)" } } }
    @State private var ask: Ask?
    @State private var reporting: RoomNow.Mate?
    @State private var problem: String?
    @State private var busy: String?
    @State private var asked: Set<String> = []
    var body: some View {
        let room = model.room, now = room.now, here = now?.people ?? []
        SheetFrame(title: "People", leave: "Done") {
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    if let problem { Problem(words: problem, action: ("Close", { self.problem = nil })) }
                    if here.isEmpty { Text("Nobody else yet. Invite a friend, or wait for someone to sit down.").font(.dm(15)).foregroundStyle(Color(palette.secondary)) }
                    else { Group2("In this room", note: now?.mine == true && now?.led == true ? "You lead this room: you pick the background, and can remove people or make someone else the leader." : nil) { rows(here, here: true, now) } }
                    if !room.left.isEmpty { Group2("Were here") { rows(room.left, here: false, now) } }
                    invite(here, now)
                }
                .padding(16)
            }
        }
        .presentationDetents([.medium, .large])
        .sheet(item: $reporting) { m in ReportSheet(person: m.username, name: m.name) }
        .confirmationDialog(title, isPresented: Binding(get: { ask != nil }, set: { if !$0 { ask = nil } }), titleVisibility: .visible, presenting: ask) { a in
            switch a {
            case .lead(let m): Button("Make leader") { run("lead", m.username) }
            case .remove(let m): Button("Remove", role: .destructive) { run("remove", m.username) }
            case .block(let m): Button("Block", role: .destructive) { run("block", m.username) }
            }
        } message: { a in
            switch a {
            case .lead: Text("They’ll pick the background and can remove people, you too. Only they can give it back.")
            case .remove: Text("They can’t come back to this room unless you invite them again.")
            case .block(let m): Text("Neither of you sees, hears or can write to the other. \(m.name) isn’t told. You can undo it in You, Friends and privacy.")
            }
        }
        .task { await model.together.loadPage() }
    }
    private var title: String { switch ask { case .lead(let m): "Make \(m.name) the leader?"; case .remove(let m): "Remove \(m.name) from the room?"; case .block(let m): "Block \(m.name)?"; case nil: "" } }
    private func run(_ what: String, _ who: String) { busy = who; Task { problem = await model.room.ask(what, who); busy = nil; if what == "block" { await model.together.load() } } }

    private func rows(_ list: [RoomNow.Mate], here: Bool, _ now: RoomNow?) -> some View {
        ForEach(list) { m in
            if m.id != list.first?.id { Line(inset: 70) }
            HStack(spacing: 12) {
                Face(name: m.name, look: m.character, top: ColorSchool(rawValue: m.school ?? "") == .stanford ? "oklch(44% .165 22)" : "oklch(39% .115 255)", size: 42, here: here && m.studying)
                VStack(alignment: .leading, spacing: 2) {
                    HStack(spacing: 6) { Text(m.name).font(.dm(16, .medium)).lineLimit(1); if m.username == now?.leader { Image(systemName: "crown.fill").font(.system(size: 11)).foregroundStyle(Color(palette.accent)).accessibilityLabel("Leader") }; if let s = m.schoolName { SchoolName(school: m.school, name: s) } }
                    Text(!here ? "Left" : m.phone ? "On their phone" : m.note).font(.dm(13)).monospacedDigit().foregroundStyle(Color(palette.secondary)).lineLimit(1)
                }
                .frame(maxWidth: .infinity, alignment: .leading).accessibilityElement(children: .combine)
                if here { Image(systemName: m.cam ? "video.fill" : m.mic ? "mic.fill" : "mic.slash").font(.system(size: 14, weight: .medium)).foregroundStyle(Color(m.talking ? palette.success : m.mic || m.cam ? palette.text : palette.muted)).accessibilityLabel(m.mic ? "Mic on" : "Mic off") }
                Menu {
                    if here, now?.mine == true { if now?.led == true, !m.away { Button { ask = .lead(m) } label: { Label("Make leader", systemImage: "crown") } }; Button { ask = .remove(m) } label: { Label("Remove from room", systemImage: "person.badge.minus") } }
                    Button { reporting = m } label: { Label("Report", systemImage: "flag") }
                    Button(role: .destructive) { ask = .block(m) } label: { Label("Block", systemImage: "nosign") }
                } label: { Image(systemName: "ellipsis").font(.system(size: 15, weight: .semibold)).foregroundStyle(Color(palette.muted)).frame(width: 40, height: 48).contentShape(.rect) }.accessibilityLabel("More for \(m.name)")
            }
            .padding(.leading, 16).padding(.trailing, 6).padding(.vertical, 6).frame(minHeight: 60)
        }
    }

    @ViewBuilder private func invite(_ here: [RoomNow.Mate], _ now: RoomNow?) -> some View {
        let free = (model.together.friends.value?.friends ?? []).filter { f in !here.contains { $0.username == f.username } }
        if here.count >= 5 { Text("The room is full.").font(.dm(15)).foregroundStyle(Color(palette.secondary)) }
        else if !free.isEmpty {
            Group2("Invite friends", note: "They see it in Together, under Rooms.") {
                ForEach(free) { f in
                    if f.id != free.first?.id { Line(inset: 70) }
                    PersonRow(person: f, line: f.subject == nil ? "@\(f.username)" : "Studying now") {
                        if asked.contains(f.username) || now?.invited.contains(f.username) == true { Label("Invited", systemImage: "checkmark").font(.dm(14, .medium)).foregroundStyle(Color(palette.secondary)).labelStyle(TightLabel()).padding(.trailing, 10) }
                        else { Button("Invite") { busy = f.username; Task { problem = await model.room.ask("invite", f.username); if problem == nil { asked.insert(f.username) }; busy = nil } }.buttonStyle(SoftButton(small: true)).disabled(busy != nil).padding(.trailing, 6).accessibilityLabel("Invite \(f.name)") }
                    }
                }
            }
        } else { Text(model.together.friends.value?.friends.isEmpty == false ? "All your friends are here." : "Add friends in Together to bring them in, from any school.").font(.dm(15)).foregroundStyle(Color(palette.secondary)) }
    }
}

private struct ChatInRoom: View {
    @Environment(AppModel.self) private var model
    var body: some View {
        SheetFrame(title: "Chat", leave: "Done") { if let chat = model.room.chat { ChatBody(talk: chat, name: "the room") } else { ProgressView() } }
            .presentationDetents([.medium, .large])
            .onAppear { model.room.reading = true; Task { await model.room.chat?.load() } }.onDisappear { model.room.reading = false }
    }
}

/// Up next: the one thing to do now, to focus on or check off, and what comes after it.
private struct WorkInRoom: View {
    @Environment(AppModel.self) private var model
    @Environment(FocusTimer.self) private var timer
    @Environment(\.palette) private var palette
    @Environment(\.dismiss) private var dismiss
    let pick: () -> Void
    @State private var all = false
    var body: some View {
        SheetFrame(title: "Tasks", leave: "Done") {
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    if let p = model.work.problem { Problem(words: p, action: ("Try again", { Task { await model.work.loadTasks() } })) }
                    if let rows {
                        if let next = rows.first {
                            let on = isOn(next)
                            VStack(alignment: .leading, spacing: 14) {
                                VStack(alignment: .leading, spacing: 4) {
                                    Text(on ? "Focusing on" : "Up next").font(.dm(14, .semibold)).foregroundStyle(Color(palette.secondary))
                                    Text(next.title).font(.dm(22, .semibold, relativeTo: .title2)).tracking(-0.3)
                                    about(next).padding(.top, 2)
                                }
                                HStack(spacing: 10) {
                                    if timer.session == nil { Button { focus(next) } label: { Label("Focus", systemImage: "play.fill") }.buttonStyle(SolidButton()).accessibilityLabel("Focus: \(next.title)") }
                                    Button { Task { await model.work.done(next) } } label: { Label("Done", systemImage: "checkmark") }.buttonStyle(SoftButton()).accessibilityLabel("Done: \(next.title)")
                                }
                            }
                            .padding(18).frame(maxWidth: .infinity, alignment: .leading).background(Color(palette.now), in: .rect(cornerRadius: 18))
                            let rest = Array(rows.dropFirst())
                            if !rest.isEmpty {
                                Group2("After that") {
                                    ForEach(all ? rest : Array(rest.prefix(5))) { t in
                                        if t.id != rest.first?.id { Line(inset: 48) }
                                        HStack(spacing: 4) {
                                            CheckMark(done: model.work.finishing.contains(t.id), color: t.color, name: t.title) { Task { await model.work.done(t) } }
                                            VStack(alignment: .leading, spacing: 2) { Text(t.title).font(.dm(16, .medium)).lineLimit(2); about(t) }.frame(maxWidth: .infinity, alignment: .leading)
                                            if timer.session == nil { Button { focus(t) } label: { Image(systemName: "play.fill").font(.system(size: 13, weight: .semibold)).foregroundStyle(Color(palette.accent)).frame(width: 44, height: 44).contentShape(.rect) }.buttonStyle(.plain).accessibilityLabel("Focus: \(t.title)") }
                                        }
                                        .padding(.leading, 4).padding(.trailing, 6).padding(.vertical, 6).frame(minHeight: 58)
                                    }
                                }
                                if rest.count > 5 { Button(all ? "Show less" : "Show all \(rest.count)") { withAnimation(.snappy) { all.toggle() } }.buttonStyle(TextButton()) }
                            }
                        } else { Nothing(icon: "checkmark.circle", title: "Nothing left to do", words: "New work shows up here as it comes in.") }
                    } else { WaitingRows(words: "Loading your tasks", rows: 4) }
                    Text("Only you see this.").font(.dm(13)).foregroundStyle(Color(palette.muted))
                }
                .padding(16)
            }
        }
        .presentationDetents([.medium, .large]).task { await model.work.loadTasks() }
    }
    private func isOn(_ t: WorkTask) -> Bool { timer.session.map { $0.task == t.title && $0.course.id == t.courseId } ?? false }
    /// What the timer is on, then today's plan by its time, then the rest by due date.
    private var rows: [WorkTask]? {
        guard let w = model.work.tasks else { return nil }
        let now = Date(), at = { (t: WorkTask) -> Date in t.sittings.first { $0.end > now && Calendar.current.isDate($0.start, inSameDayAs: now) }?.start ?? .distantFuture }
        let planned = w.all.filter { at($0) != .distantFuture }.sorted { at($0) < at($1) }, rest = w.all.filter { at($0) == .distantFuture }
        let all = planned + rest
        return all.filter(isOn) + all.filter { !isOn($0) }
    }
    private func about(_ t: WorkTask) -> some View {
        let sitting = t.sittings.first { $0.end > Date() && Calendar.current.isDateInToday($0.start) }, late = t.isOverdue(at: Date())
        return HStack(spacing: 6) { Dot(color: t.color, size: 8); Text(t.course).lineLimit(1); if let s = sitting { Text("\(Say.clock(s.start)) to \(Say.clock(s.end))") } else if let d = t.due { Text("\(late ? "Was due" : "Due") \(Say.day(d))").foregroundStyle(Color(late ? palette.danger : palette.secondary)) } }.font(.dm(13)).monospacedDigit().foregroundStyle(Color(palette.secondary))
    }
    /// Time counts for a course: a task without one asks which.
    private func focus(_ t: WorkTask) {
        guard let id = t.courseId else { pick(); return }
        Task { await timer.start(Course(id: id, name: t.course, color: t.color ?? "#42a5f5"), task: t.title) }; dismiss()
    }
}

private struct FocusInRoom: View {
    @Environment(AppModel.self) private var model
    @Environment(FocusTimer.self) private var timer
    @Environment(\.palette) private var palette
    @Environment(\.dismiss) private var dismiss
    var body: some View {
        let open = (model.today?.work ?? []).filter { !$0.done && $0.subjectId != nil }, courses = model.plan?.courses ?? []
        SheetFrame(title: "Focus on") {
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    if !open.isEmpty { Group2("Today’s plan") { ForEach(open) { b in if b.id != open.first?.id { Line(inset: 38) }; row(b.title, [b.start.map(model.clock), b.subject].compactMap { $0 }.joined(separator: " · "), b.color) { start(courses.first { $0.id == b.subjectId } ?? Course(id: b.subjectId ?? "", name: b.subject, color: b.color ?? "#42a5f5"), b.task) } } } }
                    Group2(open.isEmpty ? nil : "Or just a course") { ForEach(courses) { c in if c.id != courses.first?.id { Line(inset: 38) }; row(c.name, nil, c.color) { start(c, "") } } }
                }
                .padding(16)
            }
        }
        .presentationDetents([.medium, .large])
    }
    private func start(_ c: Course, _ task: String) { Task { await timer.start(c, task: task) }; dismiss() }
    private func row(_ title: String, _ detail: String?, _ color: String?, run: @escaping () -> Void) -> some View { Button(action: run) { Row(title: title, detail: detail, lead: { Dot(color: color) }, tail: { Image(systemName: "play.fill").font(.system(size: 13, weight: .semibold)).foregroundStyle(Color(palette.accent)) }) }.buttonStyle(RowPress()).accessibilityLabel("Start focus: \(title)") }
}

private struct PlaceInRoom: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    var body: some View {
        let room = model.room, scenes = model.together.wardrobe?.scenes ?? []
        SheetFrame(title: room.now?.led == true ? "Background for everyone" : "Background", leave: "Done") {
            ScrollView {
                LazyVGrid(columns: [GridItem(.flexible(), spacing: 12), GridItem(.flexible())], spacing: 14) {
                    ForEach(scenes) { s in
                        let on = room.now?.place == s.id
                        Button { Tap.light(); room.place(s.id) } label: {
                            VStack(spacing: 8) {
                                Color(palette.raised).aspectRatio(4 / 3, contentMode: .fit).overlay { if let p = Studio.shared.pictures["scene:\(s.id)"] { Image(uiImage: p).resizable().scaledToFill() } }.clipShape(.rect(cornerRadius: 14)).padding(3).overlay(RoundedRectangle(cornerRadius: 17).stroke(Color(palette.accent), lineWidth: 2.5).opacity(on ? 1 : 0))
                                Text(s.name).font(.dm(14, on ? .semibold : .medium))
                            }.contentShape(.rect)
                        }
                        .buttonStyle(.plain).accessibilityAddTraits(on ? .isSelected : []).task { Studio.shared.wantScene(s.id) }
                    }
                }
                .padding(16)
            }
        }
        .presentationDetents([.medium, .large])
    }
}

private struct SeesInRoom: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    @Environment(\.dismiss) private var dismiss
    var body: some View {
        let real = model.room.now?.real == .on, sharing = model.together.friends.value?.me?.sharing ?? true
        SheetFrame(title: "In this room", leave: "Done") {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    line("eye", "They can see", "\(real ? "you, through your real camera, and " : "")your name, username, school and character\(sharing ? ", and your subject and time while your timer runs." : ". Your subject and time are hidden, as you chose.")")
                    line("iphone", "With your camera on,", "your character does what you do: your face, and whether you’re on your laptop, a book or your phone. A red exclamation mark shows over your head when you’re on your phone. \(real ? "" : "The picture stays on this iPhone.")")
                    line("mic", "They can hear", "you only while your mic is on. It starts off, and nothing is recorded.")
                    line("eye.slash", "They can’t see", "\(real ? "" : "your face or your room, ")your tasks, your grades or your email.")
                    Button("Got it") { dismiss() }.buttonStyle(FillButton()).padding(.top, 6)
                }
                .padding(20)
            }
        }
        .presentationDetents([.medium, .large])
    }
    private func line(_ icon: String, _ lead: String, _ rest: String) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 14) { Image(systemName: icon).font(.system(size: 16, weight: .medium)).foregroundStyle(Color(palette.accent)).frame(width: 24).accessibilityHidden(true); Text("\(Text(lead).fontWeight(.semibold).foregroundStyle(Color(palette.text))) \(rest)").font(.dm(15)).foregroundStyle(Color(palette.secondary)).fixedSize(horizontal: false, vertical: true) }
    }
}
