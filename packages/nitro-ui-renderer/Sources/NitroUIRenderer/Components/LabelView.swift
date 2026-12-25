internal import NitroModules
internal import NitroModulesCxx
internal import NitroUIErrorReporting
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
      if let lineLayer { fit(lineLayer) }
      setNeedsDisplay()
    }
  }

  /// The line the `core-text` renderer draws. The label itself has no text while it is set.
  var line: TextLine? {
    didSet {
      guard let line else {
        lineLayer?.removeFromSuperlayer()
        lineLayer = nil
        return
      }
      let target = lineLayer ?? addLineLayer()
      target.line = line
      fit(target)
    }
  }

  private var lineLayer: TextLineLayer?

  var displayScale: CGFloat {
    let scale = traitCollection.displayScale
    return scale > 0 ? scale : UIScreen.main.scale
  }

  /// The size the text needs with the active renderer.
  func textSize(fitting availableSize: CGSize) -> CGSize {
    if let line {
      return line.size(displayScale: displayScale)
    }
    return sizeThatFits(availableSize)
  }

  // The label reads its own text to VoiceOver. A drawn line needs to supply it.
  override var accessibilityLabel: String? {
    get { line?.text ?? super.accessibilityLabel }
    set { super.accessibilityLabel = newValue }
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    let alignment = resolvedParagraphAlignment
    if textAlignment != alignment { textAlignment = alignment }
    if let lineLayer { fit(lineLayer) }
  }

  override func drawText(in rect: CGRect) {
    let contentRect = rect.inset(by: contentInsets)
    super.drawText(in: contentRect)
  }

  /// The number of lines UILabel laid the text out in, up to `numberOfLines`.
  /// It reads a private UILabel property, so only Debug builds have it. Release builds return 0.
  /// UILabel measures its full bounds, so the count does not account for `contentInsets`.
  func countLines() -> Int {
    #if DEBUG
      // The `core-text` renderer draws one line and leaves the label without text.
      if line != nil { return 1 }
      guard let attributedText, attributedText.length > 0 else { return 0 }
      let key = "_measuredNumberOfLines"
      guard responds(to: NSSelectorFromString(key)) else { return 0 }
      return (value(forKey: key) as? Int) ?? 0
    #else
      return 0
    #endif
  }

  private func addLineLayer() -> TextLineLayer {
    let added = TextLineLayer()
    added.needsDisplayOnBoundsChange = true
    layer.addSublayer(added)
    lineLayer = added
    return added
  }

  /// Sizes the line layer to cover the label and the part of its line that reaches past the label.
  private func fit(_ lineLayer: TextLineLayer) {
    let scale = displayScale
    let textRect = bounds.inset(by: contentInsets)
    let overhang = lineLayer.line?.overhang(beyond: bounds, drawnIn: textRect, displayScale: scale) ?? .zero
    let covered = CGRect(x: bounds.minX,
                         y: bounds.minY - overhang.top,
                         width: bounds.width,
                         height: bounds.height + overhang.top + overhang.bottom)
    lineLayer.contentsScale = scale
    lineLayer.isRightToLeft = effectiveUserInterfaceLayoutDirection == .rightToLeft
    lineLayer.textRect = textRect
    if lineLayer.bounds != covered {
      // The layer keeps the label's coordinates, so its bounds start above the label when the line reaches there.
      lineLayer.bounds = covered
      lineLayer.position = CGPoint(x: covered.midX, y: covered.midY)
    }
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
      UIAccessibilityCustomAction(name: run.text) { [weak self] _ in
        guard let self, self.isUserInteractionEnabled else { return false }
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
      UncaughtErrorReporter.report(.uiCallback, error)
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
    // usedRect only covers text that is already laid out.
    layoutManager.ensureLayout(for: container)
    let usedRect = layoutManager.usedRect(for: container)
    let top = textRect.minY + max(0, (textRect.height - usedRect.height) / 2)
    let location = CGPoint(x: point.x - textRect.minX, y: point.y - top)
    let glyphIndex = layoutManager.glyphIndex(for: location, in: container)
    let glyphRect = layoutManager.boundingRect(forGlyphRange: NSRange(location: glyphIndex, length: 1), in: container)
    guard glyphRect.contains(location) else { return nil }
    return layoutManager.characterIndexForGlyph(at: glyphIndex)
  }
}
