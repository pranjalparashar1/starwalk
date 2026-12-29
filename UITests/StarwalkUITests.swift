import XCTest

/// Walks through the app as a person would, and keeps a picture of every screen
final class StarwalkUITests: XCTestCase {
    let app = XCUIApplication()

    override func setUp() { continueAfterFailure = true }

    private func picture(_ name: String) {
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    func testAnExample() {
        app.launch()
        XCTAssertTrue(app.buttons["See an example"].waitForExistence(timeout: 20))
        picture("01-first-open")
        app.buttons["See an example"].tap()
        XCTAssertTrue(app.buttons["Every walk"].waitForExistence(timeout: 10))
        sleep(4)
        picture("02-today")
        app.buttons["Every walk"].tap()
        sleep(3)
        picture("03-every-walk")
        app.buttons["Back to the walk"].tap()
        sleep(2)
        app.buttons["Calendar"].tap()
        sleep(2)
        picture("04-calendar")
        app.buttons.matching(identifier: "Day with a walk").element(boundBy: 0).tap()
        sleep(4)
        picture("05-another-day")
        app.buttons["More"].tap()
        sleep(1)
        picture("06-menu")
        app.buttons["Delete"].tap()
        sleep(1)
        picture("07-delete")
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Walk at'")).firstMatch.tap()
        XCTAssertTrue(app.buttons["Undo"].waitForExistence(timeout: 3))
        picture("08-undo")
        app.buttons["Undo"].tap()

        app.buttons["Main"].tap()
        sleep(12)
        picture("09-walking")
        sleep(30)
        app.buttons["Main"].tap()
        picture("10-tap-again")
        app.buttons["Main"].tap()
        for n in 1...5 { picture("11-aurora-\(n)"); usleep(700_000) }
        sleep(5)
        picture("12-after-the-walk")
        app.buttons["More"].tap()
        app.buttons["Close the example"].tap()
        XCTAssertTrue(app.buttons["See an example"].waitForExistence(timeout: 10))
    }

    /// The simulator walks through Paris (the workflow sets that up). Recording has to go on with the app away.
    func testARealRecording() {
        app.launch()
        XCTAssertTrue(app.buttons["Main"].waitForExistence(timeout: 20))
        sleep(1)
        app.buttons["Main"].tap()
        let allow = XCUIApplication(bundleIdentifier: "com.apple.springboard").buttons["Allow While Using App"]
        if allow.waitForExistence(timeout: 5) { picture("20-permission"); allow.tap() }
        sleep(25)
        picture("21-recording")
        let before = meters()
        XCUIDevice.shared.press(.home)
        sleep(40)
        app.activate()
        sleep(3)
        let after = meters()
        picture("22-back-after-40-seconds-away")
        XCTAssertGreaterThan(after, before + 100, "nothing was recorded while the app was away")
        // iOS ends the app in the middle of the walk: it has to go on where it was
        app.terminate()
        sleep(3)
        app.launch()
        sleep(8)
        picture("23-after-being-closed")
        XCTAssertGreaterThanOrEqual(meters(), after)
        app.buttons["Main"].tap()
        app.buttons["Main"].tap()
        sleep(9)
        picture("24-real-walk")
        app.buttons["Every walk"].tap()
        sleep(10)
        picture("25-real-streets")
    }

    private func meters() -> Double {
        let words = app.descendants(matching: .any)["Title"].firstMatch.label.split(whereSeparator: { " ,\n".contains($0) }).map(String.init)
        guard let i = words.firstIndex(where: { $0 == "m" || $0 == "km" }), i > 0, let n = Double(words[i - 1]) else { return 0 }
        return words[i] == "km" ? n * 1000 : n
    }
}
