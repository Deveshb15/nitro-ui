internal import Foundation

extension URL {
  /// Parses a URL and encodes only the characters in its path, query and fragment that need it.
  ///
  /// `URL(string:)` encodes a whole query again if one of its characters needs encoding, so `?filter[name]=New%20York`
  /// turns into `?filter%5Bname%5D=New%2520York`. Before iOS 17, it returns nil instead.
  init?(encoding value: String) {
    let bytes = Array(value.utf8)
    let authorityStart = value.range(of: "://").map { value.utf8.distance(from: value.startIndex, to: $0.upperBound) } ?? 0
    // The host stays as it is, because `URL(string:)` converts international domain names.
    let pathStart = bytes[authorityStart...].firstIndex { "/?#".utf8.contains($0) } ?? bytes.endIndex
    let fragmentStart = bytes[pathStart...].firstIndex(of: UInt8(ascii: "#"))
    var encoded = String(decoding: bytes[..<pathStart], as: UTF8.self)
    for index in pathStart..<bytes.endIndex {
      let byte = bytes[index]
      let isEscape = byte == UInt8(ascii: "%") && bytes[(index + 1)...].prefix(2).filter(\.isHexDigit).count == 2
      if isEscape || index == fragmentStart || Self.allowedBytes.contains(byte) {
        encoded.unicodeScalars.append(Unicode.Scalar(byte))
      } else {
        encoded += String(format: "%%%02X", byte)
      }
    }
    self.init(string: encoded)
  }

  private static let allowedBytes = Set("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~:/?@!$&'()*+,;=".utf8)
}

private extension UInt8 {
  var isHexDigit: Bool { Character(Unicode.Scalar(self)).isHexDigit }
}
