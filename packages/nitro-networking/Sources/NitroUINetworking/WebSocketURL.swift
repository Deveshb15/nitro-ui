internal import Foundation
internal import NitroModules

enum WebSocketURL {
  static func parse(_ value: String) throws -> URL {
    guard let url = URL(encoding: value),
      let scheme = url.scheme?.lowercased(),
      scheme == "ws" || scheme == "wss",
      let host = url.host, !host.isEmpty,
      url.fragment == nil
    else {
      throw RuntimeError(
        "Invalid WebSocket URL: \"\(value)\". Expected an absolute ws:// or wss:// URL without a fragment."
      )
    }
    return url
  }
}
