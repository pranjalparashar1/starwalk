import Foundation

public struct Coordinate: Equatable, Hashable, Codable, Sendable {
    public var lat: Double
    public var lon: Double
    public init(lat: Double, lon: Double) {
        self.lat = lat
        self.lon = lon
    }
}

/// A place in meters east (x) and north (y) of a Plane's origin
public struct Point: Equatable, Hashable, Sendable {
    public var x: Double
    public var y: Double
    public init(_ x: Double, _ y: Double) {
        self.x = x
        self.y = y
    }
    static func + (a: Point, b: Point) -> Point { Point(a.x + b.x, a.y + b.y) }
    static func - (a: Point, b: Point) -> Point { Point(a.x - b.x, a.y - b.y) }
    static func * (a: Point, k: Double) -> Point { Point(a.x * k, a.y * k) }
    var length: Double { (x * x + y * y).squareRoot() }
}

func distance(_ a: Point, _ b: Point) -> Double { (a - b).length }

/// From `p` to the nearest place on the line between `a` and `b`
func distance(_ p: Point, from a: Point, to b: Point) -> Double {
    let d = b - a
    let l2 = d.x * d.x + d.y * d.y
    if l2 == 0 { return distance(p, a) }
    let t = max(0, min(1, ((p.x - a.x) * d.x + (p.y - a.y) * d.y) / l2))
    return distance(p, a + d * t)
}

/// A flat map of the ground around one place, good to a few meters over a city
public struct Plane: Sendable {
    public let origin: Coordinate
    let perLon: Double
    static let perLat = 111_195.0

    public init(origin: Coordinate) {
        self.origin = origin
        perLon = Plane.perLat * max(0.01, cos(origin.lat * .pi / 180))
    }
    public func point(_ c: Coordinate) -> Point {
        var dLon = c.lon - origin.lon
        if dLon > 180 { dLon -= 360 }
        if dLon < -180 { dLon += 360 }
        return Point(dLon * perLon, (c.lat - origin.lat) * Plane.perLat)
    }
    public func coordinate(_ p: Point) -> Coordinate {
        var lon = origin.lon + p.x / perLon
        if lon > 180 { lon -= 360 }
        if lon < -180 { lon += 360 }
        return Coordinate(lat: origin.lat + p.y / Plane.perLat, lon: lon)
    }
}

public struct Bounds: Equatable, Sendable {
    public var south, west, north, east: Double

    public init?(_ coordinates: some Sequence<Coordinate>) {
        var it = coordinates.makeIterator()
        guard let first = it.next() else { return nil }
        (south, north, west, east) = (first.lat, first.lat, first.lon, first.lon)
        while let c = it.next() {
            south = min(south, c.lat); north = max(north, c.lat)
            west = min(west, c.lon); east = max(east, c.lon)
        }
    }
    public var center: Coordinate { Coordinate(lat: (south + north) / 2, lon: (west + east) / 2) }
    /// Meters across, the longer way
    public var span: Double {
        let p = Plane(origin: center)
        let a = p.point(Coordinate(lat: south, lon: west)), b = p.point(Coordinate(lat: north, lon: east))
        return max(b.x - a.x, b.y - a.y)
    }
    /// The same middle, at least `meters` across both ways
    public func atLeast(_ meters: Double) -> Bounds {
        let p = Plane(origin: center)
        let a = p.point(Coordinate(lat: south, lon: west)), b = p.point(Coordinate(lat: north, lon: east))
        let halfX = max(b.x - a.x, meters) / 2, halfY = max(b.y - a.y, meters) / 2
        return Bounds([p.coordinate(Point(-halfX, -halfY)), p.coordinate(Point(halfX, halfY))])!
    }
}

/// The indexes of `points` that a line needs to stay within `tolerance` meters of all of them (Douglas-Peucker),
/// with how far the line would be off without each. The ends are always kept.
func corners(of points: [Point], tolerance: Double) -> [(index: Int, off: Double)] {
    guard points.count > 1 else { return points.isEmpty ? [] : [(0, .infinity)] }
    var kept = [(index: 0, off: Double.infinity), (index: points.count - 1, off: Double.infinity)]
    var open = [(0, points.count - 1)]
    while let (from, to) = open.popLast() {
        guard to - from > 1 else { continue }
        var worst = 0.0, at = from
        for i in (from + 1)..<to {
            let d = distance(points[i], from: points[from], to: points[to])
            if d > worst { (worst, at) = (d, i) }
        }
        guard worst > tolerance else { continue }
        kept.append((at, worst))
        open.append((from, at))
        open.append((at, to))
    }
    return kept.sorted { $0.index < $1.index }
}
