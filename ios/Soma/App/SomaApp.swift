import SomaKit
import SwiftUI

@main struct SomaApp: App {
    @State private var model = AppModel.launch()
    @Environment(\.scenePhase) private var scene
    var body: some Scene {
        WindowGroup { RootView().environment(model).environment(model.timer) }
            .onChange(of: scene) {
                guard scene == .background else { return }
                model.reminders.arrange()
                #if DEBUG
                // The simulator never wakes an app by itself.
                if ProcessInfo.processInfo.arguments.contains("-glance") { model.reminders.fresh(); Task { await model.glance() } }
                #endif
            }
            .backgroundTask(.appRefresh(Reminders.look)) { await model.glance() }
    }
}
