import Foundation

/// The line that is drawn for a walk, worked out from its raw readings. Everything here can change without
/// losing a walk, since the readings are what is stored.
///
/// 1. Readings that say nothing (too inaccurate, out of order) are left out.
/// 2. A Kalman filter follows the walker, and doesn't believe a reading that jumps away. Readings that keep
///    agreeing with each other somewhere else are where the walker is by then: a new piece starts there.
/// 3. The filter is run backwards too, so each place also knows what came after it.
/// 4. A stretch faster than anyone walks or runs is a ride, and is left out.
/// 5. Standing still becomes one place, not a scribble.
/// A piece ends where nothing was recorded, and the next one starts where it goes on. Nothing is drawn between.
public struct Track: Equatable, Sendable {
    public struct Spot: Equatable, Sendable {
        public var place: Coordinate
        public var time: Double
    }
    public private(set) var pieces: [[Spot]] = []
    /// Meters along the pieces; what lies between them isn't counted
    public private(set) var length = 0.0

    enum Limit {
        static let accuracy = 65.0 // worse than this places nobody on a street
        static let silence = 30.0 // seconds without a reading, after which ...
        static let blind = 45.0 // ... this many meters are a gap
        static let jump = 25.0
        static let agreeing = 5
        static let ride = 7.0 // meters a second, 25 km/h
        static let rideTime = 15.0
        static let stay = 15.0 // within this many meters ...
        static let stayTime = 50.0 // ... for this many seconds is standing still
        static let tolerance = 2.5
        static let shortest = 15.0 // a piece shorter than this is noise, unless it's all there is
    }

    struct State {
        var time: Double
        var p, v: Point
        // The same for east and north: how unsure it is of the place, of the speed, and of both together
        var pp, pv, vv: Double
    }

    public init(_ fixes: [Fix]) {
        guard let first = fixes.first(where: { $0.accuracy > 0 && $0.accuracy <= Limit.accuracy }) else { return }
        let plane = Plane(origin: Coordinate(lat: first.lat, lon: first.lon))
        var found: [[(p: Point, time: Double)]] = []
        for run in Track.follow(fixes, plane) {
            for part in Track.withoutRides(Track.smooth(run)) { found.append(Track.withoutStays(part)) }
        }
        var lines = found.map { line -> [(p: Point, time: Double)] in
            corners(of: line.map(\.p), tolerance: Limit.tolerance).map { line[$0.index] }
        }
        func meters(_ line: [(p: Point, time: Double)]) -> Double {
            zip(line, line.dropFirst()).reduce(0) { $0 + distance($1.0.p, $1.1.p) }
        }
        let long = lines.filter { meters($0) >= Limit.shortest }
        if !long.isEmpty { lines = long } else { lines = lines.max { meters($0) < meters($1) }.map { [$0] } ?? [] }
        lines.removeAll { $0.count < 2 }
        length = lines.reduce(0) { $0 + meters($1) }
        pieces = lines.map { $0.map { Spot(place: plane.coordinate($0.p), time: $0.time) } }
    }

    private static func follow(_ fixes: [Fix], _ plane: Plane) -> [[(predicted: State, state: State)]] {
        var runs: [[(predicted: State, state: State)]] = []
        var run: [(predicted: State, state: State)] = []
        var odd: [(p: Point, fix: Fix)] = []

        func start(_ p: Point, _ fix: Fix) {
            if !run.isEmpty { runs.append(run) }
            let r = variance(fix)
            let s = State(time: fix.time, p: p, v: Point(0, 0), pp: r, pv: 0, vv: 2)
            run = [(s, s)]
        }
        func take(_ p: Point, _ fix: Fix, _ ahead: State) {
            let r = variance(fix), s = ahead.pp + r
            let (kp, kv) = (ahead.pp / s, ahead.pv / s)
            let off = p - ahead.p
            run.append((ahead, State(
                time: fix.time, p: ahead.p + off * kp, v: ahead.v + off * kv,
                pp: (1 - kp) * ahead.pp, pv: (1 - kp) * ahead.pv, vv: ahead.vv - kv * ahead.pv)))
        }

        for fix in fixes where fix.accuracy > 0 && fix.accuracy <= Limit.accuracy && abs(fix.lat) <= 90 {
            let p = plane.point(Coordinate(lat: fix.lat, lon: fix.lon))
            guard let last = run.last?.state else { start(p, fix); continue }
            let dt = fix.time - last.time
            guard dt > 0.05 else { continue }
            if dt > Limit.silence, odd.isEmpty {
                if distance(p, last.p) > Limit.blind + fix.accuracy {
                    start(p, fix)
                } else {
                    var still = last
                    (still.time, still.v, still.pv, still.vv) = (fix.time, Point(0, 0), 0, 2)
                    still.pp = last.pp + 100
                    take(p, fix, still)
                }
                continue
            }
            let ahead = predict(last, dt)
            let off = distance(p, ahead.p)
            if off > Limit.jump, off * off > 12 * (ahead.pp + variance(fix)) {
                // Not where they can be. Unless it goes on like this
                if let before = odd.last {
                    let went = distance(p, before.p), took = fix.time - before.fix.time
                    if went > 4 * max(1, took) + fix.accuracy { odd.removeAll() }
                }
                odd.append((p, fix))
                if odd.count >= Limit.agreeing {
                    let there = odd
                    odd.removeAll()
                    start(there[0].p, there[0].fix)
                    for (p, fix) in there.dropFirst() { take(p, fix, predict(run.last!.state, fix.time - run.last!.state.time)) }
                }
                continue
            }
            odd.removeAll()
            take(p, fix, ahead)
        }
        if !run.isEmpty { runs.append(run) }
        return runs
    }

    /// GPS is off by much the same for many readings in a row, so each one is worth less than it says
    private static func variance(_ fix: Fix) -> Double {
        let sigma = max(3, fix.accuracy)
        return sigma * sigma * 1.5
    }

    private static func predict(_ s: State, _ dt: Double) -> State {
        let q = 0.12 // how quickly walkers change their speed and direction
        return State(
            time: s.time + dt, p: s.p + s.v * dt, v: s.v,
            pp: s.pp + 2 * dt * s.pv + dt * dt * s.vv + q * dt * dt * dt / 3,
            pv: s.pv + dt * s.vv + q * dt * dt / 2,
            vv: s.vv + q * dt)
    }

    /// Rauch-Tung-Striebel: back from the last reading to the first
    private static func smooth(_ run: [(predicted: State, state: State)]) -> [State] {
        var out = run.map(\.state)
        guard out.count > 1 else { return out }
        for i in stride(from: out.count - 2, through: 0, by: -1) {
            let s = run[i].state, n = run[i + 1].predicted, later = out[i + 1]
            let dt = n.time - s.time
            let det = n.pp * n.vv - n.pv * n.pv
            guard det > 1e-9, dt <= Limit.silence else { continue }
            // C = P Fᵀ N⁻¹
            let a = s.pp + dt * s.pv, b = s.pv, c = s.pv + dt * s.vv, d = s.vv
            let c00 = (a * n.vv - b * n.pv) / det, c01 = (b * n.pp - a * n.pv) / det
            let c10 = (c * n.vv - d * n.pv) / det, c11 = (d * n.pp - c * n.pv) / det
            let dp = later.p - n.p, dv = later.v - n.v
            out[i].p = s.p + dp * c00 + dv * c01
            out[i].v = s.v + dp * c10 + dv * c11
        }
        return out
    }

    private static func withoutRides(_ states: [State]) -> [[(p: Point, time: Double)]] {
        var fast = [Bool](repeating: false, count: states.count)
        var i = 0
        while i < states.count {
            guard states[i].v.length > Limit.ride else { i += 1; continue }
            var end = i
            while end + 1 < states.count, states[end + 1].v.length > Limit.ride { end += 1 }
            if states[end].time - states[i].time >= Limit.rideTime {
                // Pulling away and slowing down belong to the ride too
                var (from, to) = (i, end)
                while from > 0, states[from - 1].v.length > 3 { from -= 1 }
                while to + 1 < states.count, states[to + 1].v.length > 3 { to += 1 }
                for k in from...to { fast[k] = true }
                i = to + 1
            } else { i = end + 1 }
        }
        var parts: [[(p: Point, time: Double)]] = [[]]
        for (k, s) in states.enumerated() {
            if fast[k] {
                if !parts[parts.count - 1].isEmpty { parts.append([]) }
            } else { parts[parts.count - 1].append((s.p, s.time)) }
        }
        return parts.filter { !$0.isEmpty }
    }

    private static func withoutStays(_ line: [(p: Point, time: Double)]) -> [(p: Point, time: Double)] {
        var out: [(p: Point, time: Double)] = []
        var i = 0
        while i < line.count {
            var j = i
            while j + 1 < line.count, distance(line[j + 1].p, line[i].p) < Limit.stay { j += 1 }
            if line[j].time - line[i].time >= Limit.stayTime {
                let n = Double(j - i + 1)
                let sum = line[i...j].reduce(Point(0, 0)) { $0 + $1.p }
                out.append((sum * (1 / n), line[j].time))
                i = j + 1
            } else {
                out.append(line[i])
                i += 1
            }
        }
        return out
    }
}
