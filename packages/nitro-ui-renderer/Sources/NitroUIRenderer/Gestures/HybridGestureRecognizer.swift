//
//  HybridGestureRecognizer.swift
//  NitroUIRenderer
//
//  Created by Hanno Gödecke on 19.10.2026.
//

public import UIKit

/// UIKit takes touch and tap counts as `Int`, and `Int(_:)` traps on the NaN, infinite or huge numbers JS can pass.
/// Clamp those to the `Int` range instead. NaN counts as the largest value.
func gestureCount(_ value: Double) -> Int {
  return Int(exactly: value.rounded(.towardZero)) ?? (value < 0 ? Int.min : Int.max)
}

public protocol HybridGestureRecognizer: AnyObject {
  associatedtype Recognizer: UIGestureRecognizer
  var gestureRecognizer: Recognizer { get }
  var owner: (any HybridViewSpec)? { get set }
  
  var numberOfTouches: Double { get }
  var isEnabled: Bool { get set }
  var state: GestureRecognizerState { get }
}

extension HybridGestureRecognizer {
  var numberOfTouches: Double {
    get {
      return Double(gestureRecognizer.numberOfTouches)
    }
  }
  
  var isEnabled: Bool {
    get {
      return gestureRecognizer.isEnabled
    }
    set {
      gestureRecognizer.isEnabled = newValue
    }
  }
  
  var state: GestureRecognizerState {
    get {
      return GestureRecognizerState(gestureRecognizer.state)
    }
  }
}
