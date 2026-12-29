import XCTest
@testable import StarwalkCore

final class FixTests: XCTestCase {
    func testKeepsWhatItWasGiven() {
        XCTAssertEqual(Fix(time: 1, lat: 0, lon: 0, accuracy: 5).speed, -1)
    }
}
