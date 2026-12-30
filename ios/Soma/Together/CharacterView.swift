import SomaKit
import SwiftUI

/// Your character, big, and everything about it you can change. Saved as you go.
struct CharacterView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    @Environment(\.accessibilityReduceMotion) private var still
    enum Tab: String, CaseIterable { case kind = "Character", face = "Face", outfit = "Outfit", place = "Place" }
    @State private var tab: Tab = .kind

    var body: some View {
        SheetFrame(title: "Your character", leave: "Done") {
            if let w = model.together.wardrobe, let look = Look(w.look) {
                VStack(spacing: 0) {
                    stage(w, look)
                    if let p = model.together.dressProblem { Problem(words: p, action: ("Try again", { model.together.dress(look) })).padding(.horizontal, 16).padding(.top, 12) }
                    tabs.padding(.horizontal, 16).padding(.top, 14).padding(.bottom, 6)
                    ScrollView { VStack(alignment: .leading, spacing: 22) { choices(w, look) }.padding(16) }.id(tab)
                }
            } else { ProgressView().task { await model.together.loadWardrobe() } }
        }
        .presentationDetents([.large])
        #if DEBUG
        .onAppear { if let t = ProcessInfo.processInfo.arguments.last.flatMap(Tab.init) { tab = t } }
        #endif
    }

    private func stage(_ w: Wardrobe, _ look: Look) -> some View {
        ZStack {
            Color(OKLCH(78, 0.04, 70))
            if let wall = Studio.shared.pictures["scene:\(look[.scene])"] { Color.clear.overlay { Image(uiImage: wall).resizable().scaledToFill().blur(radius: 2) }.clipped().transition(.opacity) }
            LiveCharacter(look: w.look, top: w.top)
            GeometryReader { box in
                Color.clear.contentShape(.rect).gesture(DragGesture(minimumDistance: 0).onChanged { d in Studio.shared.turn(max(-1, min(1, (d.location.x / box.size.width - 0.5) * 2)), max(-1, min(1, (d.location.y / box.size.height - 0.45) * 2))) })
            }
        }
        .frame(height: 280).clipped()
        .overlay(alignment: .bottomTrailing) {
            Button { surprise(w) } label: { Label("Surprise me", systemImage: "dice").font(.dm(14, .semibold)).padding(.horizontal, 14).frame(minHeight: 40).background(Color(palette.card), in: .capsule).frame(minHeight: 44).contentShape(.rect) }.buttonStyle(.plain).padding(12)
        }
        .task(id: look[.scene]) { Studio.shared.wantScene(look[.scene]) }
        .accessibilityElement(children: .contain).accessibilityLabel("Your character: \(w.kinds.first { $0.id == look[.kind] }?.name ?? "")")
    }

    private var tabs: some View {
        HStack(spacing: 4) {
            ForEach(Tab.allCases, id: \.self) { t in
                Button { tab = t } label: { Text(t.rawValue).font(.dm(14, t == tab ? .semibold : .medium)).lineLimit(1).minimumScaleFactor(0.8).foregroundStyle(Color(t == tab ? palette.text : palette.secondary)).frame(maxWidth: .infinity, minHeight: 38).background(Color(palette.card).opacity(t == tab ? 1 : 0), in: .rect(cornerRadius: 9)).padding(3).contentShape(.rect) }
                    .buttonStyle(.plain).accessibilityAddTraits(t == tab ? .isSelected : [])
            }
        }
        .background(Color(palette.raised), in: .rect(cornerRadius: 12))
    }

    @ViewBuilder private func choices(_ w: Wardrobe, _ look: Look) -> some View {
        switch tab {
        case .kind:
            // A new creature comes in its own colors.
            grid(w, w.kinds.map { k in (k.name, look.with(.kind, k.id).with(.color, k.color).with(.eyes, k.eyes), look[.kind] == k.id) })
            swatches("Color", w.colors, look[.color]) { change(look.with(.color, $0)) }
        case .face:
            chips("Eyes", w.eyes, look[.eyes]) { change(look.with(.eyes, $0)) }
            Labeled(title: "Glasses and more") { grid(w, w.extras.map { (o: Wardrobe.Choice) in (o.name, look.with(.extra, o.id), look[.extra] == o.id) }) }
            Labeled(title: "On your head") { grid(w, w.hats.map { (o: Wardrobe.Choice) in (o.name, look.with(.hat, o.id), look[.hat] == o.id) }) }
        case .outfit:
            grid(w, w.outfits.map { (o: Wardrobe.Choice) in (o.name, look.with(.outfit, o.id), look[.outfit] == o.id) })
            swatches("Color", [Wardrobe.Swatch(id: "school", name: w.topName, css: w.top)] + w.colors, look[.cloth]) { change(look.with(.cloth, $0)) }
        case .place:
            LazyVGrid(columns: [GridItem(.flexible(), spacing: 12), GridItem(.flexible())], spacing: 14) {
                ForEach(w.scenes) { s in
                    let on = look[.scene] == s.id
                    Button { change(look.with(.scene, s.id)) } label: {
                        VStack(spacing: 8) {
                            Color(palette.raised).aspectRatio(4 / 3, contentMode: .fit).overlay { if let p = Studio.shared.pictures["scene:\(s.id)"] { Image(uiImage: p).resizable().scaledToFill() } }.clipShape(.rect(cornerRadius: 14)).modifier(Ring(on: on))
                            Text(s.name).font(.dm(14, on ? .semibold : .medium))
                        }.contentShape(.rect)
                    }
                    .buttonStyle(.plain).accessibilityAddTraits(on ? .isSelected : []).task { Studio.shared.wantScene(s.id) }
                }
            }
        }
    }

    private func grid(_ w: Wardrobe, _ list: [(name: String, look: Look, on: Bool)]) -> some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 98), spacing: 12)], spacing: 14) {
            ForEach(list, id: \.name) { c in
                Button { change(c.look) } label: {
                    VStack(spacing: 6) { Thumb(look: c.look.text, top: w.top).modifier(Ring(on: c.on)); Text(c.name).font(.dm(13, c.on ? .semibold : .medium)).lineLimit(1).minimumScaleFactor(0.8) }.contentShape(.rect)
                }
                .buttonStyle(.plain).accessibilityAddTraits(c.on ? .isSelected : [])
            }
        }
    }
    private func chips(_ title: String, _ list: [Wardrobe.Choice], _ now: String, _ pick: @escaping (String) -> Void) -> some View {
        Labeled(title: title) { ScrollView(.horizontal) { HStack(spacing: 8) { ForEach(list) { c in Chip(name: c.name, on: c.id == now) { pick(c.id) } } } }.scrollIndicators(.hidden).scrollClipDisabled() }
    }
    private func swatches(_ title: String, _ list: [Wardrobe.Swatch], _ now: String, _ pick: @escaping (String) -> Void) -> some View {
        Labeled(title: title) {
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 48), spacing: 6)], spacing: 6) {
                ForEach(list) { c in
                    let on = c.id == now
                    Button { pick(c.id) } label: { Circle().fill(Color(OKLCH(css: c.css) ?? OKLCH(60, 0, 0))).frame(width: 36, height: 36).overlay(Circle().stroke(Color(palette.border))).padding(5).overlay(Circle().stroke(Color(palette.accent), lineWidth: 2.5).opacity(on ? 1 : 0)).frame(width: 48, height: 48).contentShape(.rect) }
                        .buttonStyle(.plain).accessibilityLabel(c.name).accessibilityAddTraits(on ? .isSelected : [])
                }
            }
        }
    }
    private func change(_ look: Look) { UISelectionFeedbackGenerator().selectionChanged(); model.together.dress(look) }
    private func surprise(_ w: Wardrobe) {
        guard let k = w.kinds.randomElement(), var l = Look(w.look) else { return }
        l[.kind] = k.id; l[.color] = w.colors.randomElement()?.id ?? k.color; l[.eyes] = w.eyes.randomElement()?.id ?? k.eyes; l[.hat] = w.hats.randomElement()?.id ?? "none"; l[.extra] = w.extras.randomElement()?.id ?? "none"; l[.outfit] = w.outfits.randomElement()?.id ?? l[.outfit]; l[.cloth] = (["school"] + w.colors.map(\.id)).randomElement()!
        Tap.done(); model.together.dress(l)
    }

    private struct Ring: ViewModifier {
        @Environment(\.palette) private var palette
        let on: Bool
        func body(content: Content) -> some View { content.padding(3).overlay(RoundedRectangle(cornerRadius: 17).stroke(Color(palette.accent), lineWidth: 2.5).opacity(on ? 1 : 0)) }
    }
    /// The whole character wearing the choice, once it's drawn.
    private struct Thumb: View {
        @Environment(\.palette) private var palette
        let look: String, top: String
        var body: some View {
            Color(palette.raised).aspectRatio(1, contentMode: .fit)
                .overlay { if let p = Studio.shared.pictures[Studio.key(look, top, 240)] { Image(uiImage: p).resizable().scaledToFit().transition(.opacity) } }
                .clipShape(.rect(cornerRadius: 14)).task(id: look) { Studio.shared.want(look, top, 240) }
        }
    }
}
