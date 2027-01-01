import XCTest

/// Uses the app as a person does, with real servers on this Mac (scripts/ios.sh starts them), and keeps a picture of every
/// screen: a demo with its walls, and one nobody has set up.
final class Walks: XCTestCase {
    private var app: XCUIApplication!
    private var look: String { ProcessInfo.processInfo.environment["WALL_LOOK"] ?? "light" }

    override func setUp() {
        continueAfterFailure = false
        app = XCUIApplication()
        app.launchArguments = ["-afresh", "-AppleLanguages", "(en)", "-AppleLocale", "en_GB"]
        XCUIDevice.shared.appearance = look == "dark" ? .dark : .light
    }

    private func shot(_ name: String) {
        let a = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        a.name = "\(name)-\(look)"
        a.lifetime = .keepAlways
        add(a)
    }
    /// The same in light and dark.
    private func both(_ name: String) {
        shot(name)
        XCUIDevice.shared.appearance = look == "dark" ? .light : .dark
        wait(0.8)
        let a = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        a.name = "\(name)-\(look == "dark" ? "light" : "dark")"
        a.lifetime = .keepAlways
        add(a)
        XCUIDevice.shared.appearance = look == "dark" ? .dark : .light
        wait(0.4)
    }
    private func wait(_ s: Double) { Thread.sleep(forTimeInterval: s) }
    private func see(_ e: XCUIElement, _ seconds: Double = 15, file: StaticString = #filePath, line: UInt = #line) -> XCUIElement {
        if !e.waitForExistence(timeout: seconds) {
            shot("missing")
            XCTFail("not there: \(e)\n\(app.debugDescription)", file: file, line: line)
        }
        return e
    }

    /// The demo, with a wall of it open. A server lets one person in three times.
    private func demo() {
        app.launchEnvironment["WALL_SERVER"] = ProcessInfo.processInfo.environment["WALL_DEMO"]
        app.launch()
        _ = see(app.buttons["Try the demo"])
        shot("01-setup")
        app.buttons["Try the demo"].tap()
        _ = see(app.navigationBars["Walls"])
        wait(4)
        both("02-walls")
        let tile = app.scrollViews.buttons.firstMatch
        see(tile).tap()
        _ = see(app.buttons["note"])
        wait(3)
    }
    private var board: XCUIElement { app.windows.firstMatch }

    func testWriting() {
        demo()
        both("03-wall")
        board.pinch(withScale: 2.4, velocity: 2)
        wait(1.5)
        shot("04-closer")
        board.swipeLeft()
        wait(1)
        shot("05-moved")

        // A note, written and moved.
        app.buttons["note"].tap()
        let field = see(app.textViews.firstMatch)
        field.typeText("# From my phone\nA **bold** word, one that *leans*, ~~one less~~ and [a link](https://example.com)\n")
        wait(0.6)
        shot("06-writing")
        app.buttons["Done"].firstMatch.tap()
        wait(1)
        both("07-chosen")
        app.buttons["More"].firstMatch.tap()
        wait(0.5)
        shot("15-more")
        see(app.buttons["Cut"]).tap()
        app.buttons["add"].tap()
        see(app.buttons["Paste"]).tap()
        wait(1)
        shot("16-pasted")
        app.buttons["delete"].tap()
        wait(0.5)

        app.buttons["Draw"].tap()
        app.buttons["Blue"].firstMatch.tap()
        let middle = board.coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0.5))
        middle.press(forDuration: 0, thenDragTo: board.coordinate(withNormalizedOffset: CGVector(dx: 0.7, dy: 0.6)))
        wait(0.6)
        shot("13-pens")
        app.buttons["Done"].firstMatch.tap()
        wait(0.6)
        app.buttons["delete"].tap()
    }

    func testColumnsAndLooks() {
        demo()
        app.buttons["add"].tap()
        see(app.buttons["Column"]).tap()
        let title = see(app.alerts.textFields.firstMatch)
        title.typeText("To do")
        app.alerts.buttons["Save"].tap()
        wait(1)
        app.buttons["add here"].tap()
        see(app.textViews.firstMatch).typeText("The first one")
        app.buttons["Done"].firstMatch.tap()
        wait(0.6)
        both("14-column")
        app.buttons["delete"].tap()
        wait(0.5)

        app.buttons["add"].tap()
        wait(0.6)
        shot("08-add")
        board.coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0.2)).tap()
        wait(0.6)

        app.buttons["wall menu"].tap()
        wait(0.6)
        shot("09-menu")
        app.buttons["Colour and symbol"].tap()
        see(app.buttons["Plane"]).tap()
        app.buttons["Teal"].tap()
        wait(0.5)
        both("17-look")
        app.navigationBars.buttons["Done"].firstMatch.tap()
        wait(0.8)
        XCTAssertTrue(app.buttons["wall menu"].exists)
    }

    func testPageAndCapture() {
        demo()
        app.buttons["wall menu"].tap()
        wait(0.6)
        app.buttons["See as a page"].tap()
        wait(2)
        both("10-page")
        app.buttons["back"].tap()
        _ = see(app.navigationBars["Walls"])

        app.buttons["capture"].tap()
        let words = see(app.descendants(matching: .any)["capture text"].firstMatch)
        words.typeText("Remember the light in this room")
        wait(0.5)
        both("11-capture")
        app.buttons["Add"].firstMatch.tap()
        wait(1.5)

        let search = app.searchFields.firstMatch
        if !search.exists { app.swipeDown() }
        see(search).tap()
        search.typeText("light")
        wait(1.5)
        both("12-search")
    }

    func testFirstOwner() {
        app.launchEnvironment["WALL_SERVER"] = ProcessInfo.processInfo.environment["WALL_FRESH"]
        app.launch()
        see(app.buttons["Continue"]).tap()
        let code = see(app.textFields["code"])
        code.tap()
        code.typeText(ProcessInfo.processInfo.environment["WALL_CODE"] ?? "")
        shot("20-first")
        app.textFields["name"].tap()
        app.textFields["name"].typeText("Ada")
        app.textFields["email"].tap()
        app.textFields["email"].typeText("ada@example.com")
        app.secureTextFields["password"].tap()
        app.secureTextFields["password"].typeText("correct horse battery\n")
        _ = see(app.navigationBars["Walls"], 25)
        // The system asks to keep the password.
        if app.buttons["Not Now"].waitForExistence(timeout: 8) { app.buttons["Not Now"].tap() }
        wait(1)
        shot("21-first-walls")
        see(app.buttons["new wall"]).tap()
        let name = see(app.alerts.textFields.firstMatch)
        name.typeText("Kitchen")
        app.alerts.buttons["Create"].tap()
        _ = see(app.buttons["note"])
        wait(1)
        shot("22-empty")
    }
}
