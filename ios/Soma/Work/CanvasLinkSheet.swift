import SafariServices
import SomaKit
import SwiftUI

struct CanvasState: Codable, Equatable, Sendable {
    struct Site: Codable, Equatable, Sendable { var host: String, readAt: Date }
    var linked: Bool, name: String, site: URL?, readAt: Date?, problem: String?, ahead: Int, courses: [Course2], leftOut: [String], sites: [Site]
    struct Course2: Codable, Equatable, Identifiable, Sendable { var id: String, name: String, color: String? }
}

/// Bringing in Canvas: one pasted link, and the courses and their due dates are in.
struct CanvasLinkSheet: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(AppModel.self) private var model
    var body: some View {
        SheetFrame(title: "Canvas", leave: "Close") { ScrollView { CanvasSetup(university: nil).padding(20) } }
            .onDisappear { Task { await model.work.loadDeadlines(); await model.load() } }
    }
}

struct CanvasSetup: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    let university: String?
    var connected: () -> Void = {}
    @State private var state: CanvasState?
    @State private var link = ""
    @State private var busy = false
    @State private var problem: String?
    @State private var wrong = 0
    @State private var browsing = false
    @State private var leaving = false

    var body: some View {
        VStack(alignment: .leading, spacing: 24) {
            if let problem = problem ?? state?.problem { Problem(words: problem) }
            if let s = state { if s.linked { done(s) } else { steps(s) } } else { ProgressView().frame(maxWidth: .infinity).padding(40) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .task { state = try? await model.core.ask("canvas", university) }
        .sheet(isPresented: $browsing) { if let url = state?.site { SafariPage(url: url).ignoresSafeArea() } }
    }

    private func steps(_ s: CanvasState) -> some View {
        VStack(alignment: .leading, spacing: 24) {
            step(1, "Open your \(s.name) calendar", s.site == nil ? "Sign in to Canvas in a browser and choose Calendar. The Canvas app doesn’t show the link." : "Sign in here. The Canvas app doesn’t show the link, so it has to be the web page.") { if s.site != nil { Button { browsing = true } label: { Label("Open \(s.name)", image: "external-link") }.buttonStyle(SoftButton()) } }
            step(2, "Copy the Calendar Feed link", "Scroll all the way down, press Calendar Feed, then hold the link it shows and copy it.") { EmptyView() }
            step(3, "Paste it here", nil) {
                PasteButton(payloadType: String.self) { words in if let w = words.first { Task { @MainActor in link = w; connect() } } }.labelStyle(.titleAndIcon).buttonBorderShape(.roundedRectangle(radius: 12)).tint(Color(palette.fill))
                HStack(spacing: 8) {
                    TextField("https://…/feeds/calendars/….ics", text: $link).textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.URL).submitLabel(.go).onSubmit(connect).modifier(InputBox()).modifier(Shake(times: wrong))
                    if busy { ProgressView().frame(width: 44) }
                }
                if !link.isEmpty { Button(busy ? "Reading Canvas…" : "Connect", action: connect).buttonStyle(SolidButton()).disabled(busy) }
            }
            Text("Soma reads what’s due from this link and nothing else. It can’t see your Canvas password, and you can disconnect it any time.").font(.dm(13)).foregroundStyle(Color(palette.muted))
        }
    }
    private func step(_ n: Int, _ title: String, _ words: String?, @ViewBuilder more: () -> some View) -> some View {
        HStack(alignment: .top, spacing: 14) {
            Text("\(n)").font(.dm(15, .semibold)).foregroundStyle(Color(palette.onFill)).frame(width: 28, height: 28).background(Color(palette.fill), in: .circle).accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 10) {
                Text(title).font(.dm(17, .semibold)).frame(minHeight: 28)
                if let words { Text(words).font(.dm(15)).foregroundStyle(Color(palette.secondary)).fixedSize(horizontal: false, vertical: true) }
                more()
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private func done(_ s: CanvasState) -> some View {
        VStack(alignment: .leading, spacing: 20) {
            VStack(alignment: .leading, spacing: 6) {
                Label { Text("Canvas is connected") } icon: { Icon("circle-check-fill").foregroundStyle(Color(palette.success)) }.font(.dm(20, .semibold))
                Text(s.courses.isEmpty ? "Nothing is due yet. Soma checks every two hours and adds your courses when your teachers post work." : "\(s.courses.count) course\(s.courses.count == 1 ? "" : "s"), \(s.ahead) thing\(s.ahead == 1 ? "" : "s") due ahead.").font(.dm(15)).foregroundStyle(Color(palette.secondary))
            }
            if !s.courses.isEmpty { Group2 { ForEach(s.courses) { c in if c.id != s.courses.first?.id { Line() }; Row(title: c.name) { Dot(color: c.color) } tail: { EmptyView() } } } }
            if !s.leftOut.isEmpty {
                VStack(alignment: .leading, spacing: 0) {
                    Text("Left out because \(s.leftOut.count == 1 ? "it looks" : "they look") like orientation or training: \(s.leftOut.formatted(.list(type: .and))).").font(.dm(14)).foregroundStyle(Color(palette.secondary))
                    Button(s.leftOut.count == 1 ? "Add it anyway" : "Add them anyway") { run("canvasExtras") }.buttonStyle(TextButton()).disabled(busy)
                }
            }
            HStack(spacing: 18) {
                Button(busy ? "Reading…" : "Read it again") { Task { busy = true; await model.work.readCanvas(); state = try? await model.core.ask("canvas", university); busy = false } }.buttonStyle(TextButton())
                Button("Disconnect") { leaving = true }.buttonStyle(TextButton(danger: true))
            }
            .disabled(busy)
            .confirmationDialog("Disconnect Canvas from Soma?", isPresented: $leaving, titleVisibility: .visible) { Button("Disconnect", role: .destructive) { run("disconnectCanvas") } } message: { Text("Its assignments leave Deadlines. Your courses and tasks stay, and you can connect it again.") }
        }
    }

    private func connect() {
        guard !busy, !link.isEmpty else { return }
        busy = true; problem = nil
        Task {
            do { state = try await model.core.ask("connectCanvas", link.trimmingCharacters(in: .whitespacesAndNewlines)); link = ""; Tap.good(); connected() }
            catch { problem = (error as? SomaError ?? .failed("")).errorDescription; if Shake.fits(error) { wrong += 1 } }
            busy = false
        }
    }
    private func run(_ what: String) {
        busy = true; problem = nil
        Task { do { state = try await model.core.ask(what) } catch { problem = (error as? SomaError ?? .failed("")).errorDescription }; busy = false }
    }
}

/// A web page that isn't Soma's (their school's Canvas, an assignment), without leaving the app.
struct SafariPage: UIViewControllerRepresentable {
    let url: URL
    func makeUIViewController(context: Context) -> SFSafariViewController { SFSafariViewController(url: url) }
    func updateUIViewController(_ view: SFSafariViewController, context: Context) {}
}
