import Foundation

/// The streets one walk lights up, and the parts of it that ran along no street the map knows
public struct LitStreets: Equatable, Sendable, Codable {
    /// Raise it when the way streets are chosen changes, so that old walks are lit again
    public static let recipe = 1
    public var recipe = LitStreets.recipe
    public var streets: [[Coordinate]] = []
    public var offStreet: [[Coordinate]] = []

    static let step = 8.0 // meters
    static let reach = 16.0
    static let agree = cos(32.0 * .pi / 180)

    public init() {}

    /// A stretch of street is lit when the walk passes close by it going the same way, so that the streets
    /// that were only crossed stay dark
    public init(track: Track, streets map: [[Coordinate]]) {
        let pieces = track.pieces.map { $0.map(\.place) }
        guard let bounds = Bounds(pieces.joined()) else { return }
        let plane = Plane(origin: bounds.center)

        struct Sample { var p: Point; var along: Point; var piece: Int }
        var samples: [Sample] = []
        for (n, piece) in pieces.enumerated() {
            LitStreets.walk(piece.map(plane.point)) { samples.append(Sample(p: $0, along: $1, piece: n)) }
        }
        struct Cell: Hashable { var x, y: Int }
        func cell(_ p: Point) -> Cell { Cell(x: Int((p.x / LitStreets.reach).rounded(.down)), y: Int((p.y / LitStreets.reach).rounded(.down))) }
        var near: [Cell: [Int]] = [:]
        for (i, s) in samples.enumerated() { near[cell(s.p), default: []].append(i) }

        var onStreet = [Bool](repeating: false, count: samples.count)
        var runs: [[Point]] = []
        for street in map {
            let points = street.map(plane.point)
            var spots: [(p: Point, isLit: Bool)] = []
            LitStreets.walk(points) { p, along in
                let c = cell(p)
                var isLit = false
                for x in (c.x - 1)...(c.x + 1) {
                    for y in (c.y - 1)...(c.y + 1) {
                        for i in near[Cell(x: x, y: y)] ?? [] {
                            let s = samples[i]
                            guard distance(s.p, p) <= LitStreets.reach, abs(s.along.x * along.x + s.along.y * along.y) >= LitStreets.agree else { continue }
                            isLit = true
                            onStreet[i] = true
                        }
                    }
                }
                spots.append((p, isLit))
            }
            // Close the small holes, and drop what is lit for a few steps only
            var from: Int?, hole = 0
            func end(_ last: Int) {
                if let f = from, last - f >= 3 { runs.append(spots[f...last].map(\.p)) }
                from = nil
                hole = 0
            }
            for i in spots.indices {
                if spots[i].isLit { if from == nil { from = i }; hole = 0 } else if from != nil {
                    hole += 1
                    if hole > 3 { end(i - hole) }
                }
            }
            if from != nil { end(spots.count - 1 - hole) }
        }
        streets = runs.map { run in corners(of: run, tolerance: 0.7).map { plane.coordinate(run[$0.index]) } }

        var line: [Point] = [], away = 0
        func close() {
            if away >= 4 { offStreet.append(corners(of: line, tolerance: 1).map { plane.coordinate(line[$0.index]) }) }
            line = []
            away = 0
        }
        for (i, s) in samples.enumerated() {
            if i > 0, samples[i - 1].piece != s.piece { close() }
            if onStreet[i] {
                if !line.isEmpty { line.append(s.p); close() }
            } else {
                if line.isEmpty, i > 0, samples[i - 1].piece == s.piece { line.append(samples[i - 1].p) }
                line.append(s.p)
                away += 1
            }
        }
        close()
    }

    /// Every few meters along a line: the place, and the direction there
    private static func walk(_ points: [Point], _ visit: (Point, Point) -> Void) {
        for (a, b) in zip(points, points.dropFirst()) {
            let d = b - a, l = d.length
            guard l > 0 else { continue }
            let n = max(1, Int((l / step).rounded(.up))), along = d * (1 / l)
            for k in 0..<n { visit(a + d * (Double(k) / Double(n)), along) }
        }
        if points.count > 1 {
            let d = points[points.count - 1] - points[points.count - 2]
            if d.length > 0 { visit(points[points.count - 1], d * (1 / d.length)) }
        }
    }
}
