import XCTest

// Presses Return through the system keyboard, which harness tests can't reach.
@MainActor
final class TextInputReturnTests: XCTestCase {
  override func setUp() {
    continueAfterFailure = false
  }

  func testReturnBlursSingleLineInputAndKeepsText() {
    let app = XCUIApplication()
    app.launch()
    let item = app.descendants(matching: .any).matching(NSPredicate(format: "label == 'Text Input'")).firstMatch
    XCTAssertTrue(item.waitForExistence(timeout: 10))
    XCTAssertTrue(item.isHittable)
    item.tap()

    let field = app.textFields.matching(NSPredicate(format: "placeholderValue == 'Name'")).firstMatch
    XCTAssertTrue(field.waitForExistence(timeout: 10))
    field.tap()
    XCTAssertTrue(field.hasKeyboardFocus)
    field.typeText("x")
    let text = field.value as? String

    field.typeText("\n")

    let blurred = XCTNSPredicateExpectation(predicate: NSPredicate(format: "hasKeyboardFocus == false"), object: field)
    XCTAssertEqual(XCTWaiter.wait(for: [blurred], timeout: 5), .completed, "Return left the input focused")
    XCTAssertEqual(field.value as? String, text)
  }
}

private extension XCUIElement {
  // XCUIElement has no public focus property, and the software keyboard is hidden while a hardware keyboard is connected.
  var hasKeyboardFocus: Bool { value(forKey: "hasKeyboardFocus") as? Bool ?? false }
}
