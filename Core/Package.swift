// swift-tools-version: 5.10
import PackageDescription

let package = Package(
    name: "StarwalkCore",
    platforms: [.iOS(.v17), .macOS(.v14)],
    products: [.library(name: "StarwalkCore", targets: ["StarwalkCore"])],
    targets: [
        .target(name: "StarwalkCore"),
        .testTarget(name: "StarwalkCoreTests", dependencies: ["StarwalkCore"]),
    ]
)
