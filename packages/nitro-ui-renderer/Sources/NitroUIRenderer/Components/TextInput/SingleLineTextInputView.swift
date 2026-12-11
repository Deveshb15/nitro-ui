internal import UIKit

final class SingleLineTextInputView: UITextField, NativeTextInput, UITextFieldDelegate {
  var contentInsets: UIEdgeInsets = .zero
  var onBeforeTextChange: ((NSRange, String) -> Bool)?
  private var onChange: (() -> Void)?

  var inputText: String {
    get { return text ?? "" }
    set { text = newValue }
  }

  func observeChanges(_ listener: @escaping () -> Void) {
    onChange = listener
    delegate = self
    let action = UIAction { [weak self] _ in self?.onChange?() }
    addAction(action, for: .editingChanged)
  }

  func updatePlaceholder() {}

  func textField(_ textField: UITextField, shouldChangeCharactersIn range: NSRange, replacementString string: String) -> Bool {
    return onBeforeTextChange?(range, string) ?? true
  }

  func textFieldDidChangeSelection(_ textField: UITextField) {
    onChange?()
  }

  func textFieldShouldReturn(_ textField: UITextField) -> Bool {
    textField.resignFirstResponder()
    return false
  }

  override func textRect(forBounds bounds: CGRect) -> CGRect {
    return bounds.inset(by: contentInsets)
  }

  override func editingRect(forBounds bounds: CGRect) -> CGRect {
    return bounds.inset(by: contentInsets)
  }

  override func placeholderRect(forBounds bounds: CGRect) -> CGRect {
    return bounds.inset(by: contentInsets)
  }
}
