import XCTest
@testable import StarwalkCore

final class WalkTests: XCTestCase {
    let fixes = [
        Fix(time: 1000.25, lat: 0.4001234, lon: -28.0000001, accuracy: 4.7, speed: 1.31, course: 271.5, altitude: 12),
        Fix(time: 1001.25, lat: 0.4001334, lon: -28.0000101, accuracy: 5),
    ]
    func testAWalkSurvivesItsFile() {
        let walk = Walk(id: "a-1", start: 999, end: 1002, fixes: fixes)
        XCTAssertEqual(WalkFile.read(WalkFile.text(walk)), walk)
    }
    /// The app can be stopped in the middle of writing any line
    func testAFileCutAnywhereKeepsWhatWasWhole() {
        let text = WalkFile.text(Walk(id: "a-1", start: 999, end: 1002, fixes: fixes))
        for cut in 0...text.count {
            let part = String(text.prefix(cut))
            let whole = part.split(separator: "\n", omittingEmptySubsequences: false).count - 1
            let read = WalkFile.read(part)
            XCTAssertEqual(read == nil, whole == 0)
            XCTAssertEqual(read?.fixes ?? [], Array(fixes.prefix(max(0, whole - 1))))
        }
    }
    /// The next line lands right behind a cut one when a walk goes on
    func testAWalkGoesOnAfterACut() {
        let walk = Walk(id: "a", start: 1, fixes: [fixes[0]])
        let text = WalkFile.text(walk) + "1001.2 0.40" + "\n" + WalkFile.line(fixes[1])
        XCTAssertEqual(WalkFile.read(text)?.fixes, fixes)
    }
    func testBackup() throws {
        let walks = [Walk(id: "a", start: 1, end: 2, fixes: fixes), Walk(id: "b", start: 3, end: 4)]
        XCTAssertEqual(try Backup.read(Backup.write(walks)), walks)
        XCTAssertThrowsError(try Backup.read(Data("{}".utf8))) { XCTAssertEqual($0 as? Backup.Trouble, .notABackup) }
        XCTAssertThrowsError(try Backup.read(Data(#"{"app":"starwalk","format":9,"walks":[]}"#.utf8))) { XCTAssertEqual($0 as? Backup.Trouble, .newer) }
        XCTAssertTrue(try Backup.read(Backup.write([Walk(id: "../x", start: 1)])).isEmpty)
    }
    func testDays() {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "Asia/Calcutta")!
        let walks = MadeUpWalk.example(city: MadeUpCity(), now: 1_800_000_000).map(DrawnWalk.init)
        let days = Day.all(walks, calendar: calendar)
        XCTAssertEqual(days.reduce(0) { $0 + $1.walks.count }, walks.count)
        XCTAssertEqual(days.map(\.date), days.map(\.date).sorted(by: >))
        let day = days[0].shape
        XCTAssertGreaterThanOrEqual(pulledBack(from: day, over: walks)!.span, day.bounds!.span * 2.5)
    }
    func testNumbers() {
        let us = Locale(identifier: "en_US")
        XCTAssertEqual(Say.meters(0, locale: us), "0 m")
        XCTAssertEqual(Say.meters(994, locale: us), "990 m")
        XCTAssertEqual(Say.meters(996, locale: us), "1.0 km")
        XCTAssertEqual(Say.meters(2449, locale: us), "2.4 km")
        XCTAssertEqual(Say.time(59), "0 min")
        XCTAssertEqual(Say.time(3725), "1 h 2 min")
    }
}
