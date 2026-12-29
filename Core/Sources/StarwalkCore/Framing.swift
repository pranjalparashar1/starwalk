import Foundation

/// Where the map looks: its middle and its zoom, worked out the way MapLibre does (a world of 512 points at zoom 0).
/// With it a place can be put on the screen without asking the map, which the drawing over the map relies on.
public struct Framing: Equatable, Sendable {
    public var center: Coordinate
    public var zoom: Double

    public init(center: Coordinate, zoom: Double) {
        self.center = center
        self.zoom = zoom
    }

    /// Shows all of `bounds` in the part of a `width` by `height` screen that `top`, `bottom` and `side` leave free
    public init(_ bounds: Bounds, width: Double, height: Double, top: Double, bottom: Double, side: Double) {
        let a = Framing.world(Coordinate(lat: bounds.north, lon: bounds.west)), b = Framing.world(Coordinate(lat: bounds.south, lon: bounds.east))
        let (w, h) = (max(1, width - 2 * side), max(1, height - top - bottom))
        let scale = min(w / max(1e-9, b.x - a.x), h / max(1e-9, b.y - a.y))
        zoom = max(1, min(17.5, log2(scale / 512)))
        let points = 512 * pow(2, zoom)
        // The middle of what is free lies below or above the middle of the screen
        let shift = (top - bottom) / 2 / points
        center = Framing.place(x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 - shift)
    }

    public func point(_ c: Coordinate, width: Double, height: Double) -> (x: Double, y: Double) {
        let points = 512 * pow(2, zoom), a = Framing.world(center), b = Framing.world(c)
        return (width / 2 + (b.x - a.x) * points, height / 2 + (b.y - a.y) * points)
    }

    private static func world(_ c: Coordinate) -> (x: Double, y: Double) {
        let lat = max(-85, min(85, c.lat)) * .pi / 180
        return ((c.lon + 180) / 360, (1 - log(tan(lat) + 1 / cos(lat)) / .pi) / 2)
    }
    private static func place(x: Double, y: Double) -> Coordinate {
        Coordinate(lat: atan(sinh(.pi * (1 - 2 * y))) * 180 / .pi, lon: x * 360 - 180)
    }
}

/// The walk whose line passes closest to a place, no further than `reach` meters away; the latest one of equals
public func walk(at place: Coordinate, within reach: Double, of walks: [DrawnWalk]) -> DrawnWalk? {
    let plane = Plane(origin: place), here = Point(0, 0)
    var best: (walk: DrawnWalk, off: Double)?
    for one in walks.sorted(by: { $0.walk.start > $1.walk.start }) {
        for piece in one.track.pieces {
            let points = piece.map { plane.point($0.place) }
            for (a, b) in zip(points, points.dropFirst()) {
                let off = distance(here, from: a, to: b)
                if off <= reach, off < (best?.off ?? .infinity) - 3 { best = (one, off) }
            }
        }
    }
    return best?.walk
}
