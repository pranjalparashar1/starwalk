import Foundation

/// A walk as stars: its line, with a star at each corner that gives it its shape
public struct Constellation: Equatable, Sendable {
    public struct Star: Equatable, Sendable {
        public var place: Coordinate
        public var size: Double // 0 for the smallest, 1 for the largest
        public var isLast: Bool
        public var at: Double // how far along the walk it lies, 0 to 1
    }
    public struct Line: Equatable, Sendable {
        public var places: [Coordinate]
        public var from, to: Double // how far along the walk it starts and ends, 0 to 1
    }
    public private(set) var stars: [Star] = []
    public private(set) var lines: [Line] = []
    public private(set) var bounds: Bounds?

    /// The walks of a day, in order
    public init(_ tracks: [Track]) {
        let pieces = tracks.flatMap { $0.pieces.map { $0.map(\.place) } }.filter { $0.count > 1 }
        guard let bounds = Bounds(pieces.joined()) else { return }
        self.bounds = bounds
        let plane = Plane(origin: bounds.center)
        let drawn = pieces.map { $0.map(plane.point) }
        let total = max(1, drawn.reduce(0) { $0 + zip($1, $1.dropFirst()).reduce(0) { $0 + distance($1.0, $1.1) } })
        let tolerance = max(8, bounds.span * 0.035)
        var walked = 0.0
        for (piece, points) in zip(pieces, drawn) {
            var along = [walked / total]
            for (a, b) in zip(points, points.dropFirst()) {
                walked += distance(a, b)
                along.append(walked / total)
            }
            lines.append(Line(places: piece, from: along[0], to: along[along.count - 1]))
            for (index, off) in corners(of: points, tolerance: tolerance) {
                let size = off.isInfinite ? 0.7 : min(1, off / (bounds.span * 0.4 + 1))
                stars.append(Star(place: piece[index], size: size, isLast: false, at: along[index]))
            }
        }
        stars[stars.count - 1].isLast = true
        stars[stars.count - 1].size = 1
    }
}
