import Foundation

/// A small generator, so that the same seed always makes the same city and the same walk
public struct Chance: RandomNumberGenerator, Sendable {
    var state: UInt64
    public init(_ seed: UInt64) { state = seed &+ 0x9E37_79B9_7F4A_7C15 }
    public mutating func next() -> UInt64 {
        state = state &+ 0x9E37_79B9_7F4A_7C15
        var z = state
        z = (z ^ (z >> 30)) &* 0xBF58_476D_1CE4_E5B9
        z = (z ^ (z >> 27)) &* 0x94D0_49BB_1331_11EB
        return z ^ (z >> 31)
    }
    mutating func share() -> Double { Double(next() >> 11) / Double(1 << 53) }
    /// The bell curve, 1 wide
    mutating func bell() -> Double { (-2 * log(max(1e-12, share()))).squareRoot() * cos(2 * .pi * share()) }
}

/// A city that doesn't exist, in the middle of the Atlantic, for the example and the tests
public struct MadeUpCity: Sendable {
    public static let origin = Coordinate(lat: 0.4, lon: -28)
    public let plane = Plane(origin: MadeUpCity.origin)
    let nodes: [Point]
    let ways: [[Int]] // the nodes each node leads to
    /// Its streets, wide ones first
    public let streets: [(places: [Coordinate], isWide: Bool)]

    static let side = 34, block = 105.0

    public init() {
        var chance = Chance(7)
        let n = MadeUpCity.side
        var nodes: [Point] = []
        for row in 0..<n {
            for col in 0..<n {
                let x = Double(col - n / 2) * MadeUpCity.block, y = Double(row - n / 2) * MadeUpCity.block
                // Bent as cities are that grew, more so away from the middle
                let bend = Point(70 * sin(y / 520) + 45 * sin((x + y) / 700), 80 * sin(x / 610 + 1) + 30 * cos(y / 300))
                nodes.append(Point(x, y) + bend + Point(chance.bell() * 13, chance.bell() * 13))
            }
        }
        var ways = [[Int]](repeating: [], count: nodes.count)
        var wide: [[Point]] = [], small: [[Point]] = []
        func isWater(_ p: Point) -> Bool { abs(p.y + 620 - 190 * sin(p.x / 640)) < 75 }
        func line(_ index: (Int) -> Int, _ isWide: Bool) {
            var run: [Point] = []
            for k in 0..<n {
                let here = index(k)
                if k > 0 {
                    let before = index(k - 1)
                    let isMissing = !isWide && (chance.share() < 0.17 || isWater(nodes[here]) || isWater(nodes[before]))
                    if isMissing {
                        if run.count > 1 { small.append(run) }
                        run = []
                    } else {
                        ways[here].append(before)
                        ways[before].append(here)
                    }
                }
                run.append(nodes[here])
            }
            if run.count > 1 { if isWide { wide.append(run) } else { small.append(run) } }
        }
        for row in 0..<n { line({ row * n + $0 }, row % 8 == 3) }
        for col in 0..<n { line({ $0 * n + col }, col % 9 == 4) }
        self.nodes = nodes
        self.ways = ways
        let plane = self.plane
        streets = wide.map { ($0.map(plane.coordinate), true) } + small.map { ($0.map(plane.coordinate), false) }
    }

    /// A walk along its streets of about this many meters, from the block nearest to `from`
    func route(meters: Double, from: Point, chance: inout Chance) -> [Point] {
        var here = nodes.indices.filter { !ways[$0].isEmpty }.min { distance(nodes[$0], from) < distance(nodes[$1], from) }!
        var line = [nodes[here]], before = -1, walked = 0.0
        var aim = chance.share() * 2 * .pi
        let turn = (chance.share() < 0.5 ? -1 : 1) * 2 * .pi / meters // about once around
        while walked < meters {
            let choices = ways[here].filter { $0 != before }
            guard let next = (choices.isEmpty ? ways[here] : choices).max(by: { score($0) < score($1) }) else { break }
            func score(_ node: Int) -> Double {
                let d = nodes[node] - nodes[here]
                return (d.x * cos(aim) + d.y * sin(aim)) / max(1, d.length)
            }
            let step = distance(nodes[here], nodes[next])
            walked += step
            aim += turn * step + chance.bell() * 0.12
            (before, here) = (here, next)
            line.append(nodes[here])
        }
        return line
    }
}

/// A made-up walk: where the walker truly was, and what a phone's GPS would have said
public struct MadeUpWalk: Sendable {
    public enum Trouble: String, CaseIterable, Sendable { case none, tallBuildings, jumps, gap, ride, standing }
    public var fixes: [Fix] = []
    public var truth: [Coordinate] = [] // the line that was walked
    public var trueMeters = 0.0 // without what was walked unseen, or ridden

    public init(city: MadeUpCity, start: Double, meters: Double, from: Point = Point(0, 0), seed: UInt64, trouble: Trouble = .none) {
        var chance = Chance(seed)
        let line = city.route(meters: meters, from: from, chance: &chance)
        truth = line.map(city.plane.coordinate)
        let total = zip(line, line.dropFirst()).reduce(0) { $0 + distance($1.0, $1.1) }
        let accuracy = trouble == .tallBuildings ? 24.0 : 6.0
        var time = start, walked = 0.0, stood = 0.0
        // GPS wanders: each error is mostly the one before
        var off = Point(chance.bell(), chance.bell()) * (accuracy / 1.5)
        let keep = 0.96
        while walked < total {
            let share = walked / total
            let isRiding = trouble == .ride && share > 0.35 && share < 0.75
            let isUnseen = trouble == .gap && share > 0.4 && share < 0.6
            let isStanding = trouble == .standing && share > 0.5 && stood < 420
            let speed = isStanding ? 0 : isRiding ? 11 : 1.35 + 0.15 * sin(time / 40)
            walked += speed
            if isStanding { stood += 1 }
            if !isUnseen, !isRiding { trueMeters += speed }
            time += 1
            let near = accuracy * (0.8 + 0.4 * chance.share())
            off = off * keep + Point(chance.bell(), chance.bell()) * ((1 - keep * keep).squareRoot() * accuracy / 1.5)
            if isUnseen { continue }
            var seen = MadeUpWalk.place(on: line, at: walked) + off
            if trouble == .jumps, Int(time - start) % 97 < 3 { seen = seen + Point(180, -140) }
            let c = city.plane.coordinate(seen)
            fixes.append(Fix(time: time, lat: c.lat, lon: c.lon, accuracy: near, speed: speed))
        }
    }

    static func place(on line: [Point], at meters: Double) -> Point {
        var left = meters
        for (a, b) in zip(line, line.dropFirst()) {
            let d = distance(a, b)
            if left <= d { return a + (b - a) * (d == 0 ? 0 : left / d) }
            left -= d
        }
        return line[line.count - 1]
    }

    /// How far a drawn track is from what was truly walked: meters off at every 5 m along it, sorted
    public func metersOff(_ track: Track) -> [Double] {
        let plane = Plane(origin: MadeUpCity.origin)
        let true_ = truth.map(plane.point)
        var off: [Double] = []
        for piece in track.pieces {
            let points = piece.map { plane.point($0.place) }
            for (a, b) in zip(points, points.dropFirst()) {
                for k in 0...max(1, Int(distance(a, b) / 5)) {
                    let p = a + (b - a) * (Double(k) / Double(max(1, Int(distance(a, b) / 5))))
                    off.append(zip(true_, true_.dropFirst()).map { distance(p, from: $0, to: $1) }.min() ?? 0)
                }
            }
        }
        return off.sorted()
    }

    /// The walks of the example: a few weeks of them, all from around the same place
    public static func example(city: MadeUpCity, now: Double) -> [Walk] {
        let home = Point(120, 60)
        let plan: [(daysAgo: Double, hour: Double, meters: Double, trouble: Trouble)] = [
            (0, -1.5, 2600, .none), (1, -3, 1500, .none), (1, 9, 900, .none), (2, -1, 4200, .none), (4, 2, 1900, .gap),
            (5, 0, 3100, .none), (7, -2, 5200, .none), (8, 1, 1200, .none), (10, 0, 2700, .standing), (12, -4, 3600, .none),
            (15, 1, 2100, .none), (19, 0, 4600, .none), (24, 2, 1700, .none), (33, 0, 3300, .none), (36, -2, 2400, .none),
        ]
        return plan.enumerated().map { index, item in
            let length = item.meters / 1.35
            let start = now - item.daysAgo * 86_400 - length - 600 + (item.daysAgo == 0 ? 0 : item.hour * 3600)
            let made = MadeUpWalk(city: city, start: start, meters: item.meters, from: home, seed: UInt64(100 + index), trouble: item.trouble)
            return Walk(id: "example-\(index)", start: start, end: made.fixes.last!.time, fixes: made.fixes)
        }
    }
}
