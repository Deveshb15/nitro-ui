//
//  HybridTapGestureRecorgnizer.swift
//  NitroUIRenderer
//
//  Created by Hanno Gödecke on 19.10.2026.
//

internal import NitroModules
internal import UIKit

final class HybridTapGestureRecognizer : HybridTapGestureRecognizerSpec, HybridGestureRecognizer {
  var gestureRecognizer: UITapGestureRecognizer = UITapGestureRecognizer()
  private lazy var recognitionDelegate = GestureRecognizerDelegate(self) { recognizer, view in
    try recognizer.gestureRecognizerShouldBegin?.callSync((recognizer, view)) ?? true
  }
  weak var owner: (any HybridViewSpec)?
  var gestureRecognizerShouldBegin: (any Callback<(any HybridTapGestureRecognizerSpec, any HybridViewSpec), Bool>)?
  var onTap: any Callback<(any HybridTapGestureRecognizerSpec, any HybridViewSpec), Void>?
  
  override init() throws {
    try super.init()
    gestureRecognizer.delegate = recognitionDelegate
    let action = #selector(handleTap(_:))
    self.gestureRecognizer.addTarget(self, action: action)
  }

  func dispose() {
    gestureRecognizerShouldBegin = nil
    onTap = nil
    disposeGestureRecognizer()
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
  
  @objc private func handleTap(_ recognizer: UITapGestureRecognizer) throws {
    guard let owner else { return }
    try onTap?.callSync((self, owner))
  }
}
