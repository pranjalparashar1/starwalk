import Foundation
import StarwalkCore

/// The walks on this iPhone, one file each in Application Support (see WalkFile). Without a folder, as in the
/// example, nothing is written anywhere.
final class WalkStore {
    private let folder: URL?
    private var open: FileHandle?

    init(isKept: Bool) {
        guard isKept else { folder = nil; return }
        let url = URL.applicationSupportDirectory.appending(path: "Walks", directoryHint: .isDirectory)
        try? FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        folder = url
    }

    /// Every walk on the phone, in no order
    func load() -> [Walk] {
        guard let folder, let files = try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil) else { return [] }
        return files.filter { $0.pathExtension == "walk" }.compactMap { (try? String(contentsOf: $0, encoding: .utf8)).flatMap(WalkFile.read) }
    }

    func write(_ walk: Walk) throws {
        guard let url = url(walk.id) else { return }
        // Readable while the phone is locked, once it has been unlocked since it was turned on
        try Data(WalkFile.text(walk).utf8).write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    /// Opens a walk to add readings to. The line break ends a line that was cut short, if there is one.
    func begin(_ walk: Walk) throws {
        guard let url = url(walk.id) else { return }
        if !FileManager.default.fileExists(atPath: url.path) { try write(walk) }
        open = try FileHandle(forWritingTo: url)
        try open?.seekToEnd()
        if !walk.fixes.isEmpty { try open?.write(contentsOf: Data("\n".utf8)) }
    }
    func add(_ fix: Fix) throws { try open?.write(contentsOf: Data(WalkFile.line(fix).utf8)) }
    func finish(at time: Double) throws {
        try open?.write(contentsOf: Data(WalkFile.ending(time).utf8))
        try open?.synchronize()
        try open?.close()
        open = nil
    }

    func delete(_ id: String) {
        guard let url = url(id) else { return }
        try? FileManager.default.removeItem(at: url)
    }

    private func url(_ id: String) -> URL? { folder?.appending(path: "\(id).walk") }
}
