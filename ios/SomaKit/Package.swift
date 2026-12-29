// swift-tools-version: 6.0
import PackageDescription

/// Everything in the iPhone app that isn't a screen: `swift test` runs it on the Mac, no simulator needed.
let package = Package(
    name: "SomaKit",
    platforms: [.iOS(.v17), .macOS(.v14)],
    products: [.library(name: "SomaKit", targets: ["SomaKit"])],
    targets: [
        .target(name: "SomaKit"),
        .testTarget(name: "SomaKitTests", dependencies: ["SomaKit"]),
    ]
)
