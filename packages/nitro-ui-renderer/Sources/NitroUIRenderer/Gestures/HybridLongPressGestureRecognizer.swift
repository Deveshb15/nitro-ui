internal import NitroModules
internal import UIKit

final class HybridLongPressGestureRecognizer: HybridLongPressGestureRecognizerSpec, HybridGestureRecognizer {
  var gestureRecognizer: UILongPressGestureRecognizer = UILongPressGestureRecognizer()
  private lazy var recognitionDelegate = GestureRecognizerDelegate(self) { recognizer, view in
    try recognizer.gestureRecognizerShouldBegin?.callSync((recognizer, view)) ?? true
  }
  weak var owner: (any HybridViewSpec)?
  var gestureRecognizerShouldBegin: (any Callback<(any HybridLongPressGestureRecognizerSpec, any HybridViewSpec), Bool>)?
  var onLongPress: any Callback<(any HybridLongPressGestureRecognizerSpec, any HybridViewSpec), Void>?

  override init() throws {
    try super.init()
    gestureRecognizer.delegate = recognitionDelegate
    let action = #selector(handleLongPress(_:))
    self.gestureRecognizer.addTarget(self, action: action)
  }

  func dispose() {
    gestureRecognizerShouldBegin = nil
    onLongPress = nil
    disposeGestureRecognizer()
  }

  var minimumPressDuration: Double {
    get {
      return gestureRecognizer.minimumPressDuration
    }
    set {
      gestureRecognizer.minimumPressDuration = newValue
    }
  }

  var allowableMovement: Double {
    get {
      return Double(gestureRecognizer.allowableMovement)
    }
    set {
      gestureRecognizer.allowableMovement = CGFloat(newValue)
    }
  }

  var numberOfTapsRequired: Double {
    get {
      return Double(gestureRecognizer.numberOfTapsRequired)
    }
    set {
      gestureRecognizer.numberOfTapsRequired = gestureCount(newValue)
    }
  }

  var numberOfTouchesRequired: Double {
    get {
      return Double(gestureRecognizer.numberOfTouchesRequired)
    }
    set {
      gestureRecognizer.numberOfTouchesRequired = gestureCount(newValue)
    }
  }

  @objc private func handleLongPress(_ recognizer: UILongPressGestureRecognizer) throws {
    guard let owner else { return }
    try onLongPress?.callSync((self, owner))
  }
}
