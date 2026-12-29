import XCTest
@testable import StarwalkCore

/// Made-up walks, for which the true line is known, so what is drawn can be measured against it in meters
final class TrackTests: XCTestCase {
    static let city = MadeUpCity()

    func measure(_ trouble: MadeUpWalk.Trouble) -> (half: Double, most: Double, length: Double, pieces: Double) {
        var half = 0.0, most = 0.0, length = 0.0, pieces = 0.0
        let seeds: [UInt64] = [1, 2, 3, 4, 5, 6]
        for seed in seeds {
            let walk = MadeUpWalk(city: Self.city, start: 1_000_000, meters: 2500, seed: seed, trouble: trouble)
            let track = Track(walk.fixes)
            let off = walk.metersOff(track)
            half += off[off.count / 2] / Double(seeds.count)
            most = max(most, off[off.count * 95 / 100])
            length += track.length / walk.trueMeters / Double(seeds.count)
            pieces += Double(track.pieces.count) / Double(seeds.count)
        }
        print(String(format: "MEASURED %@: half within %.1f m, 95%% within %.1f m, length %.3f of true, %.1f pieces", trouble.rawValue, half, most, length, pieces))
        return (half, most, length, pieces)
    }

    func testClearSky() {
        let m = measure(.none)
        XCTAssertLessThan(m.half, 4)
        XCTAssertLessThan(m.most, 12)
        XCTAssertEqual(m.length, 1, accuracy: 0.05)
        XCTAssertEqual(m.pieces, 1, accuracy: 0.001)
    }
    func testTallBuildings() {
        let m = measure(.tallBuildings)
        XCTAssertLessThan(m.half, 14)
        XCTAssertEqual(m.length, 1, accuracy: 0.15)
    }
    func testJumpsAreNotBelieved() {
        let m = measure(.jumps)
        XCTAssertLessThan(m.most, 14)
        XCTAssertEqual(m.length, 1, accuracy: 0.06)
        XCTAssertEqual(m.pieces, 1, accuracy: 0.001)
    }
    func testAGapStaysAGap() {
        let m = measure(.gap)
        XCTAssertEqual(m.pieces, 2, accuracy: 0.001)
        XCTAssertEqual(m.length, 1, accuracy: 0.07)
    }
    func testARideIsNotWalked() {
        let m = measure(.ride)
        XCTAssertEqual(m.pieces, 2, accuracy: 0.001)
        XCTAssertEqual(m.length, 1, accuracy: 0.12)
    }
    func testStandingStillAddsNothing() {
        let m = measure(.standing)
        XCTAssertEqual(m.length, 1, accuracy: 0.06)
    }
    func testNothingToDraw() {
        XCTAssertEqual(Track([]).length, 0)
        XCTAssertTrue(Track([Fix(time: 1, lat: 0, lon: 0, accuracy: -1)]).pieces.isEmpty)
        XCTAssertTrue(Track([Fix(time: 1, lat: 0, lon: 0, accuracy: 5)]).pieces.isEmpty)
        XCTAssertTrue(Constellation([Track([])]).stars.isEmpty)
    }
    func testAFourHourWalkIsQuick() {
        let walk = MadeUpWalk(city: Self.city, start: 0, meters: 19_000, seed: 9)
        let began = Date()
        _ = Track(walk.fixes)
        print("MEASURED \(walk.fixes.count) readings in \(Date().timeIntervalSince(began)) s")
        XCTAssertLessThan(Date().timeIntervalSince(began), 1)
    }
    func testStars() {
        let walk = MadeUpWalk(city: Self.city, start: 0, meters: 2500, seed: 3, trouble: .gap)
        let shape = Constellation([Track(walk.fixes)])
        XCTAssertEqual(shape.lines.count, 2)
        XCTAssertEqual(shape.stars.filter(\.isLast).count, 1)
        XCTAssertEqual(shape.lines[0].to, shape.lines[1].from, accuracy: 1e-9)
        XCTAssertGreaterThan(shape.stars.count, 5)
        XCTAssertLessThan(shape.stars.count, 40)
    }
}
