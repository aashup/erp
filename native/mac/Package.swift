// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "ERPX",
    platforms: [.macOS(.v14)],
    targets: [
        .target(name: "ERPCore", linkerSettings: [.linkedLibrary("sqlite3")]),
        .executableTarget(name: "ERPX", dependencies: ["ERPCore"]),
        .testTarget(name: "ERPCoreTests", dependencies: ["ERPCore"]),
    ]
)
