internal import NitroModules
internal import UIKit

/// A text run with a press handler, located by its UTF-16 range in the label's text.
struct PressableRun {
  let range: NSRange
  let text: String
  let onPress: any Callback<(), Void>
}

final class LabelView: UILabel {
  private var runTap: UITapGestureRecognizer?

  var pressableRuns: [PressableRun] = [] {
    didSet { updateRunPressing() }
  }

  var paragraphAlignment: TextAlignment?
  var resolvedParagraphAlignment: NSTextAlignment {
    switch paragraphAlignment {
    case .center: return .center
    case .start: return effectiveUserInterfaceLayoutDirection == .rightToLeft ? .right : .left
    case .end: return effectiveUserInterfaceLayoutDirection == .rightToLeft ? .left : .right
    case .justify: return .justified
    case nil: return .natural
    }
  }

  var contentInsets: UIEdgeInsets = .zero {
    didSet {
      guard contentInsets != oldValue else { return }
      setNeedsDisplay()
    }
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    let alignment = resolvedParagraphAlignment
    if textAlignment != alignment { textAlignment = alignment }
  }

  override func drawText(in rect: CGRect) {
    let contentRect = rect.inset(by: contentInsets)
    super.drawText(in: contentRect)
  }

  private func updateRunPressing() {
    if pressableRuns.isEmpty {
      if let runTap { removeGestureRecognizer(runTap) }
      runTap = nil
      accessibilityCustomActions = nil
      return
    }
    if runTap == nil {
      let tap = UITapGestureRecognizer(target: self, action: #selector(didTapRun(_:)))
      addGestureRecognizer(tap)
      runTap = tap
    }
    accessibilityCustomActions = pressableRuns.map { run in
      UIAccessibilityCustomAction(name: run.text) { _ in
        Self.press(run)
        return true
      }
    }
  }

  override func gestureRecognizerShouldBegin(_ gestureRecognizer: UIGestureRecognizer) -> Bool {
    // Taps outside pressable runs stay available to recognizers on parent views.
    guard gestureRecognizer === runTap else { return super.gestureRecognizerShouldBegin(gestureRecognizer) }
    return pressableRun(at: gestureRecognizer.location(in: self)) != nil
  }

  @objc private func didTapRun(_ recognizer: UITapGestureRecognizer) {
    guard let run = pressableRun(at: recognizer.location(in: self)) else { return }
    Self.press(run)
  }

  private static func press(_ run: PressableRun) {
    do {
      try run.onPress.callSync()
    } catch {
      UIErrorHandler.report(error)
    }
  }

  private func pressableRun(at point: CGPoint) -> PressableRun? {
    guard let index = characterIndex(at: point) else { return nil }
    return pressableRuns.first { NSLocationInRange(index, $0.range) }
  }

  /// Lays the text out with TextKit the way UILabel draws it: inside contentInsets, centered vertically.
  private func characterIndex(at point: CGPoint) -> Int? {
    guard let attributedText, attributedText.length > 0 else { return nil }
    let textRect = bounds.inset(by: contentInsets)
    let container = NSTextContainer(size: CGSize(width: textRect.width, height: .greatestFiniteMagnitude))
    container.lineFragmentPadding = 0
    container.maximumNumberOfLines = numberOfLines
    container.lineBreakMode = lineBreakMode
    let layoutManager = NSLayoutManager()
    layoutManager.addTextContainer(container)
    let storage = NSTextStorage(attributedString: attributedText)
    // TextKit lays out a paragraph with a truncating line break mode as one line, but UILabel wraps it.
    // Wrap here and let the container truncate the last line, like UILabel.
    storage.enumerateAttribute(.paragraphStyle, in: NSRange(location: 0, length: storage.length)) { value, range, _ in
      guard let style = value as? NSParagraphStyle, let wrapping = style.mutableCopy() as? NSMutableParagraphStyle else { return }
      wrapping.lineBreakMode = .byWordWrapping
      storage.addAttribute(.paragraphStyle, value: wrapping, range: range)
    }
    storage.addLayoutManager(layoutManager)
    let usedRect = layoutManager.usedRect(for: container)
    let top = textRect.minY + max(0, (textRect.height - usedRect.height) / 2)
    let location = CGPoint(x: point.x - textRect.minX, y: point.y - top)
    let glyphIndex = layoutManager.glyphIndex(for: location, in: container)
    let glyphRect = layoutManager.boundingRect(forGlyphRange: NSRange(location: glyphIndex, length: 1), in: container)
    guard glyphRect.contains(location) else { return nil }
    return layoutManager.characterIndexForGlyph(at: glyphIndex)
  }
}
