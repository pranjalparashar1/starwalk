import Foundation

/// A walk as it is stored: when it began, when it ended, and every raw reading
public struct Walk: Equatable, Identifiable, Sendable {
    public let id: String
    public var start: Double
    public var end: Double? // nil while it's being recorded, or when the app went away meanwhile
    public var fixes: [Fix]

    public init(id: String, start: Double, end: Double? = nil, fixes: [Fix] = []) {
        self.id = id
        self.start = start
        self.end = end
        self.fixes = fixes
    }
    /// The end of a walk that was never ended is its last reading
    public var lastSeen: Double { fixes.last?.time ?? start }
}

/// The file of one walk. Lines are only ever added, one a reading, so that a walk survives the app being
/// stopped at any moment: at worst its last line is cut short, and that one is skipped.
///
///     starwalk 1 <id> <start>
///     <time> <lat> <lon> <accuracy> <speed> <course> <altitude>
///     end <time>
public enum WalkFile {
    public static func header(_ walk: Walk) -> String { "starwalk 1 \(walk.id) \(number(walk.start, 3))\n" }
    public static func line(_ f: Fix) -> String {
        [number(f.time, 3), number(f.lat, 7), number(f.lon, 7), number(f.accuracy, 1), number(f.speed, 2), number(f.course, 1), number(f.altitude, 1)]
            .joined(separator: " ") + "\n"
    }
    public static func ending(_ time: Double) -> String { "end \(number(time, 3))\n" }
    public static func text(_ walk: Walk) -> String {
        header(walk) + walk.fixes.map(line).joined() + (walk.end.map(ending) ?? "")
    }

    public static func read(_ text: String) -> Walk? {
        // Without its line break the last line may be cut in the middle of a number
        let lines = text.split(separator: "\n", omittingEmptySubsequences: false).dropLast()
        guard let first = lines.first?.split(separator: " "), first.count == 4, first[0] == "starwalk", first[1] == "1",
              let start = Double(first[3]), start.isFinite else { return nil }
        var walk = Walk(id: String(first[2]), start: start)
        for line in lines.dropFirst() {
            let parts = line.split(separator: " ")
            if parts.count == 2, parts[0] == "end" { walk.end = Double(parts[1]); continue }
            let n = parts.compactMap { Double($0) }.filter(\.isFinite)
            guard parts.count == 7, n.count == 7, abs(n[1]) <= 90, abs(n[2]) <= 180 else { continue }
            walk.end = nil // it went on after all
            walk.fixes.append(Fix(time: n[0], lat: n[1], lon: n[2], accuracy: n[3], speed: n[4], course: n[5], altitude: n[6]))
        }
        return walk
    }

    /// Always with a point, whatever the phone's language
    private static func number(_ value: Double, _ places: Int) -> String {
        String(format: "%.\(places)f", locale: Locale(identifier: "en_US_POSIX"), value)
    }
}

/// All walks in one file, to keep somewhere else
public enum Backup {
    static let format = 1
    struct File: Codable {
        var app: String
        var format: Int
        var walks: [String]
    }
    public enum Trouble: Error, Equatable { case notABackup, newer }

    public static func write(_ walks: [Walk]) -> Data {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        return (try? encoder.encode(File(app: "starwalk", format: format, walks: walks.map(WalkFile.text)))) ?? Data()
    }
    public static func read(_ data: Data) throws -> [Walk] {
        guard let file = try? JSONDecoder().decode(File.self, from: data), file.app == "starwalk" else { throw Trouble.notABackup }
        if file.format > format { throw Trouble.newer }
        return file.walks.compactMap(WalkFile.read).filter { isSafe($0.id) }
    }
    /// An id becomes a file's name
    static func isSafe(_ id: String) -> Bool {
        !id.isEmpty && id.count <= 64 && id.allSatisfy { $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "-") }
    }
}
