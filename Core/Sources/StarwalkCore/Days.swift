import Foundation

/// A walk with the line worked out from it
public struct DrawnWalk: Equatable, Identifiable, Sendable {
    public var walk: Walk
    public var track: Track
    public var id: String { walk.id }
    public var seconds: Double { max(0, (walk.end ?? walk.lastSeen) - walk.start) }

    public init(_ walk: Walk) {
        self.walk = walk
        track = Track(walk.fixes)
    }
}

/// All walks that began on one day, earliest first
public struct Day: Equatable, Identifiable, Sendable {
    public var id: Date { date }
    public let date: Date // its midnight
    public let walks: [DrawnWalk]
    public let shape: Constellation
    public var meters: Double { walks.reduce(0) { $0 + $1.track.length } }
    public var seconds: Double { walks.reduce(0) { $0 + $1.seconds } }

    public init(date: Date, walks: [DrawnWalk]) {
        self.date = date
        self.walks = walks
        shape = Constellation(walks.map(\.track))
    }

    /// Latest first
    public static func all(_ walks: [DrawnWalk], calendar: Calendar) -> [Day] {
        Dictionary(grouping: walks) { calendar.startOfDay(for: Date(timeIntervalSince1970: $0.walk.start)) }
            .map { Day(date: $0.key, walks: $0.value.sorted { $0.walk.start < $1.walk.start }) }
            .sorted { $0.date > $1.date }
    }
}

/// What pulling back from a day shows: every walk in the same city, and always clearly more than the day
public func pulledBack(from day: Constellation, over walks: [DrawnWalk]) -> Bounds? {
    guard let here = day.bounds else { return Bounds(walks.first?.track.pieces.joined().map(\.place) ?? [])?.atLeast(1500) }
    let plane = Plane(origin: here.center)
    let near = walks.flatMap { $0.track.pieces.joined().map(\.place) }.filter { plane.point($0).length < 30_000 }
    return Bounds(near + [Coordinate(lat: here.south, lon: here.west), Coordinate(lat: here.north, lon: here.east)])?
        .atLeast(max(1500, here.span * 2.6))
}
