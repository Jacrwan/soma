import SomaKit
import SwiftUI

@main struct SomaApp: App {
    @State private var model = AppModel.launch()
    var body: some Scene { WindowGroup { RootView().environment(model).environment(model.timer) } }
}
