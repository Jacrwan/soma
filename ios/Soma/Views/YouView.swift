import SomaKit
import SwiftUI

struct YouView: View {
    @Environment(AppModel.self) private var model
    @Environment(FocusTimer.self) private var timer
    @Environment(\.palette) private var palette
    @State private var leaving = false

    var body: some View {
        @Bindable var model = model
        ScrollView {
            VStack(alignment: .leading, spacing: 28) {
                VStack(alignment: .leading, spacing: 4) {
                    Text("You").font(.dm(28, .semibold, relativeTo: .largeTitle)).tracking(-0.5).accessibilityAddTraits(.isHeader)
                    Text(model.email).font(.dm(15)).foregroundStyle(Color(palette.secondary))
                }
                if let words = model.problem { Problem(words: words) }
                group("Colors", note: model.ownSchool != nil && model.school == model.ownSchool ? "Your school’s, until you pick others." : nil) {
                    choice("Soma blue", OKLCH(55, 0.22, 266), on: model.school == nil) { Task { await model.pick(colors: nil) } }
                    ForEach(ColorSchool.allCases, id: \.self) { s in
                        choice(s.name, Palette(school: s, dark: false).fill, on: model.school == s) { Task { await model.pick(colors: s) } }
                    }
                }
                group("Light or dark") {
                    ForEach(AppModel.Appearance.allCases, id: \.self) { a in choice(a.name, nil, on: model.appearance == a) { model.appearance = a } }
                }
                group("Everything else", note: "Courses, study hours, Canvas and your plan’s details are on the website.") {
                    Link(destination: URL(string: "https://somastudy.app/settings")!) { line("Open somastudy.app", mark: "arrow.up.right") }.buttonStyle(.plain)
                }
                Button { leaving = true } label: { Text("Log out").font(.dm(16, .medium)).foregroundStyle(Color(palette.danger)).frame(minWidth: 88, minHeight: 44, alignment: .leading).contentShape(.rect) }
                    .confirmationDialog(timer.session != nil || !timer.unsaved.isEmpty ? "Your timer hasn’t been saved. Log out and lose it?" : "Log out of Soma on this phone?", isPresented: $leaving, titleVisibility: .visible) {
                        Button("Log out", role: .destructive) { Task { await model.signOut() } }
                    }
            }
            .padding(.horizontal, 20).padding(.vertical, 16)
        }
        .background(Color(palette.background).ignoresSafeArea())
    }

    private func group(_ title: String, note: String? = nil, @ViewBuilder rows: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(title).font(.dm(16, .semibold)).accessibilityAddTraits(.isHeader)
            VStack(spacing: 0) { rows() }.background(Color(palette.card)).clipShape(.rect(cornerRadius: 16)).overlay(RoundedRectangle(cornerRadius: 16).stroke(Color(palette.border)))
            if let note { Text(note).font(.dm(13)).foregroundStyle(Color(palette.muted)) }
        }
    }
    private func choice(_ name: String, _ color: OKLCH?, on: Bool, pick: @escaping () -> Void) -> some View {
        Button(action: pick) { line(name, color: color, mark: on ? "checkmark" : nil) }.buttonStyle(.plain).accessibilityAddTraits(on ? [.isSelected] : [])
    }
    private func line(_ name: String, color: OKLCH? = nil, mark: String?) -> some View {
        HStack(spacing: 12) {
            if let color { Circle().fill(Color(color)).frame(width: 14, height: 14).overlay(Circle().stroke(Color(palette.text).opacity(0.25), lineWidth: 1)) }
            Text(name).font(.dm(16)); Spacer(minLength: 8)
            if let mark { Image(systemName: mark).font(.system(size: 14, weight: .semibold)).foregroundStyle(Color(palette.accent)) }
        }
        .padding(.horizontal, 16).frame(minHeight: 50).contentShape(.rect)
    }
}
