import XCTest
@testable import StarwalkCore

final class FramingTests: XCTestCase {
    func testEverythingFitsInTheFreePart() {
        let bounds = Bounds([Coordinate(lat: 48.85, lon: 2.29), Coordinate(lat: 48.87, lon: 2.31)])!
        let f = Framing(bounds, width: 400, height: 860, top: 160, bottom: 140, side: 30)
        let a = f.point(Coordinate(lat: 48.87, lon: 2.29), width: 400, height: 860), b = f.point(Coordinate(lat: 48.85, lon: 2.31), width: 400, height: 860)
        XCTAssertEqual(a.x, 30, accuracy: 0.01)
        XCTAssertEqual(b.x, 370, accuracy: 0.01)
        XCTAssertGreaterThanOrEqual(a.y, 160)
        XCTAssertLessThanOrEqual(b.y, 720)
        XCTAssertEqual((a.y + b.y) / 2, 440, accuracy: 0.5) // the middle of what is free
    }
    func testFindsTheWalkUnderAFinger() {
        let walks = MadeUpWalk.example(city: MadeUpCity(), now: 1_800_000_000).map(DrawnWalk.init)
        let spot = walks[3].track.pieces[0][walks[3].track.pieces[0].count / 2].place
        XCTAssertNotNil(walk(at: spot, within: 20, of: walks))
        XCTAssertNil(walk(at: Coordinate(lat: 1, lon: -28), within: 20, of: walks))
    }
}
