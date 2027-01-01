// swift-tools-version: 5.9
import PackageDescription

// What the iPhone app knows without its screen: the walls, how changes merge, how words and cards are laid out, and how all
// that meets the server. Only Foundation and SQLite, so `swift test` runs on Linux too.
#if os(Linux)
let sqlite: [Target] = [.systemLibrary(name: "CSQLite")]
let needs: [Target.Dependency] = ["CSQLite"]
#else
let sqlite: [Target] = []
let needs: [Target.Dependency] = []
#endif

let package = Package(
    name: "WallCore",
    platforms: [.iOS(.v17), .macOS(.v14)],
    products: [.library(name: "WallCore", targets: ["WallCore"])],
    targets: sqlite + [
        .target(name: "WallCore", dependencies: needs),
        .testTarget(name: "WallCoreTests", dependencies: ["WallCore"]),
    ]
)
