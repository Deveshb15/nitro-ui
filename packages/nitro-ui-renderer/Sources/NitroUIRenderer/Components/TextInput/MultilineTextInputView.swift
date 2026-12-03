internal import UIKit

final class MultilineTextInputView: UITextView, NativeTextInput, UITextViewDelegate {
  var onBeforeTextChange: ((NSRange, String) -> Bool)?
  var onMoveToWindow: (() -> Void)?
  private let placeholderLabel = UILabel()
  private var onChange: (() -> Void)?

  var inputText: String {
    get { return text ?? "" }
    set { text = newValue }
  }

  var placeholder: String? {
    get { return placeholderLabel.text }
    set {
      placeholderLabel.text = newValue
      accessibilityLabel = newValue
    }
  }

  var contentInsets: UIEdgeInsets {
    get { return textContainerInset }
    set { textContainerInset = newValue }
  }

  func observeChanges(_ listener: @escaping () -> Void) {
    onChange = listener
    delegate = self
    textContainer.lineFragmentPadding = 0
    placeholderLabel.font = font
    placeholderLabel.textColor = .placeholderText
    placeholderLabel.isUserInteractionEnabled = false
    placeholderLabel.isAccessibilityElement = false
    addSubview(placeholderLabel)
    updatePlaceholder()
  }

  func updatePlaceholder() {
    placeholderLabel.isHidden = hasText
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    onMoveToWindow?()
  }

  override func sizeThatFits(_ size: CGSize) -> CGSize {
    let textSize = super.sizeThatFits(size)
    guard hasText == false else { return textSize }
    let horizontalInsets = contentInsets.left + contentInsets.right
    let verticalInsets = contentInsets.top + contentInsets.bottom
    let availableSize = CGSize(width: size.width - horizontalInsets, height: size.height - verticalInsets)
    let placeholderSize = placeholderLabel.sizeThatFits(availableSize)
    let width = max(textSize.width, placeholderSize.width + horizontalInsets)
    let height = max(textSize.height, placeholderSize.height + verticalInsets)
    return CGSize(width: width, height: height)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    placeholderLabel.font = font
    let width = bounds.width - contentInsets.left - contentInsets.right
    let height = font?.lineHeight ?? 0
    placeholderLabel.frame = CGRect(x: contentInsets.left, y: contentInsets.top,
                                    width: width, height: height)
  }

  func textViewDidChange(_ textView: UITextView) {
    onChange?()
  }

  func textView(_ textView: UITextView, shouldChangeTextIn range: NSRange, replacementText text: String) -> Bool {
    return onBeforeTextChange?(range, text) ?? true
  }

  func textViewDidChangeSelection(_ textView: UITextView) {
    onChange?()
  }
}
