import SomaKit
import SwiftUI

/// Study rooms at your school: who's in them, invites, and making your own.
struct RoomsPage: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    @Binding var making: Bool
    let join: () -> Void
    @State private var problem: String?
    @State private var busy: String?
    @State private var dressing = false

    var body: some View {
        let together = model.together
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                if let problem { Problem(words: problem, action: ("Close", { self.problem = nil })) }
                ShelfView(shelf: together.rooms, loading: "Loading the rooms", closed: "Study rooms aren’t open yet.", again: { await together.loadRooms() }) { r in
                    if let mine = r.room { seat(mine) }
                    ForEach(r.removed, id: \.self) { Problem(words: "You were removed from \($0) by its leader.") }
                    if r.school == nil {
                        Nothing(icon: "door.left.hand.open", title: r.invites.first.map { "\($0.from) invited you to \($0.name)" } ?? "Which school are you at?", words: "Everyone in a room has a school email that was checked with a code. Join your school’s team to get in.", action: ("Join your school’s team", join))
                    } else if !r.named { NameForm(title: "What should people call you?", words: "People in a room with you see this name, not your email. It’s also how friends add you.") }
                    else { lobby(r) }
                }
            }
            .padding(.horizontal, 16).padding(.vertical, 18)
        }
        .refreshable { await together.loadRooms() }
        .sheet(isPresented: $making) { MakeRoom() }
        .sheet(isPresented: $dressing) { CharacterView() }
        #if DEBUG
        .onAppear { if model.place2 == "character" { model.place2 = nil; dressing = true } }
        #endif
    }

    /// They have a seat: back to it, or give it up.
    private func seat(_ mine: Rooms.Mine) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            VStack(alignment: .leading, spacing: 3) { Text("You’re in \(mine.name)").font(.dm(18, .semibold)); Text("Your seat is still yours.").font(.dm(14)).foregroundStyle(Color(palette.secondary)) }
            HStack(spacing: 8) {
                Button("Back to the room") { if model.room.here { model.room.back() } else { Task { await model.room.enter(id: mine.id, name: mine.name, open: true) } } }.buttonStyle(SolidButton())
                Button("Leave") { Task { if model.room.here { await model.room.leave() } else { problem = await model.together.room("roomLeave") } } }.buttonStyle(SoftButton())
            }
        }
        .padding(16).frame(maxWidth: .infinity, alignment: .leading).background(Color(palette.now), in: .rect(cornerRadius: 16))
    }

    @ViewBuilder private func lobby(_ r: Rooms) -> some View {
        ForEach(r.invites) { i in
            VStack(alignment: .leading, spacing: 12) {
                VStack(alignment: .leading, spacing: 3) {
                    Text("\(i.from) invited you to \(i.name)").font(.dm(18, .semibold))
                    Text("\(i.count) \(i.count == 1 ? "person is" : "people are") there now\(i.school.map { ", at \($0)" } ?? "").").font(.dm(14)).foregroundStyle(Color(palette.secondary))
                }
                HStack(spacing: 8) {
                    Button(i.count >= r.size ? "Full right now" : "Join") { act(i.id, "roomJoin") }.buttonStyle(SolidButton()).disabled(busy != nil || i.count >= r.size)
                    Button("No thanks") { act(i.id, "roomDecline") }.buttonStyle(SoftButton()).disabled(busy != nil)
                }
            }
            .padding(16).frame(maxWidth: .infinity, alignment: .leading).background(Color(palette.now), in: .rect(cornerRadius: 16)).overlay(RoundedRectangle(cornerRadius: 16).stroke(Color(palette.border)))
        }
        if r.rooms.isEmpty { Nothing(icon: "table.furniture", title: "Nobody has a room open", words: "Make one, and people at \(r.schoolName ?? "your school") can sit down with you.", action: ("Make a room", { making = true })) }
        else {
            VStack(alignment: .leading, spacing: 10) {
                Text("Open at \(r.schoolName ?? "your school")").font(.dm(16, .semibold)).padding(.horizontal, 4).accessibilityAddTraits(.isHeader)
                VStack(spacing: 14) { ForEach(r.rooms) { room in card(room, r) } }
            }
        }
        Button { dressing = true } label: {
            HStack(spacing: 14) {
                Face(name: model.name, look: model.look, top: model.together.top, size: 52)
                VStack(alignment: .leading, spacing: 2) { Text("Your character").font(.dm(16, .medium)); Text("This is what people see, not your camera").font(.dm(13)).foregroundStyle(Color(palette.secondary)) }
                Spacer(minLength: 0); Chevron()
            }
            .padding(.horizontal, 16).frame(minHeight: 76).contentShape(.rect)
        }
        .buttonStyle(RowPress()).modifier(Surface())
    }

    private func card(_ room: Rooms.Room, _ r: Rooms) -> some View {
        let full = room.count >= r.size
        return VStack(spacing: 0) {
            Portrait(looks: room.characters, top: r.top, scene: model.look.flatMap(Look.init)?[.scene] ?? "library").frame(height: 148)
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(room.name).font(.dm(17, .semibold)).lineLimit(1)
                    Text("\(room.count) of \(r.size) here\(room.friends.isEmpty ? "" : ", with \(Self.names(room.friends))")").font(.dm(14)).foregroundStyle(Color(palette.secondary)).lineLimit(2)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                Button { act(room.id, "roomJoin") } label: { if busy == room.id { ProgressView().tint(.white) } else { Text(full ? "Full" : "Join") } }.buttonStyle(SolidButton(small: true)).disabled(busy != nil || full).accessibilityLabel(full ? "\(room.name) is full" : "Join \(room.name)")
            }
            .padding(.leading, 16).padding(.trailing, 12).padding(.vertical, 10)
        }
        .modifier(Surface())
    }
    private static func names(_ l: [String]) -> String { l.count < 3 ? l.joined(separator: " and ") : "\(l.prefix(2).joined(separator: ", ")) and \(l.count - 2) more friends" }
    private func act(_ id: String, _ what: String) { busy = id; Task { problem = await model.together.room(what, id); busy = nil } }
}

private struct MakeRoom: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var open = true
    @State private var busy = false
    @State private var problem: String?
    @FocusState private var typing: Bool
    var body: some View {
        let r = model.together.rooms.value
        SheetFrame(title: "Make a room", act: (name: "Open", on: !name.trimmingCharacters(in: .whitespaces).isEmpty, busy: busy, run: { make() })) {
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    if let problem { Problem(words: problem) }
                    Labeled(title: "What are you studying?") {
                        TextField("CS 61A midterm", text: $name).focused($typing).submitLabel(.go).onSubmit(make).onChange(of: name) { name = String(name.prefix(40)) }.modifier(InputBox(on: typing))
                        ScrollView(.horizontal) { HStack(spacing: 8) { ForEach((model.plan?.courses ?? []).prefix(8)) { c in Chip(name: String(c.name.prefix(40)), color: c.color, on: name == c.name) { name = String(c.name.prefix(40)) } } } }.scrollIndicators(.hidden).scrollClipDisabled()
                    }
                    Group2("Who can join", note: "Up to \(r?.size ?? 6) people. It closes by itself once everyone has left.") {
                        Button { open = true } label: { Row(title: "Anyone at \(r?.schoolName ?? "your school")", lead: { EmptyView() }, tail: { Tick(on: open) }) }.buttonStyle(RowPress()).accessibilityAddTraits(open ? .isSelected : [])
                        Line()
                        Button { open = false } label: { Row(title: "Only people you invite", lead: { EmptyView() }, tail: { Tick(on: !open) }) }.buttonStyle(RowPress()).accessibilityAddTraits(open ? [] : .isSelected)
                    }
                }
                .padding(16)
            }
        }
        .presentationDetents([.medium, .large])
        .onAppear { typing = true }
    }
    private func make() {
        let n = name.trimmingCharacters(in: .whitespaces); guard !n.isEmpty, !busy else { return }
        busy = true
        Task { problem = await model.together.room("roomMake", n, open); busy = false; if problem == nil { dismiss() } }
    }
}
