internal import Foundation
internal import NitroModules

enum MultipartPart {
  case field(name: String, value: String)
  case file(name: String, filename: String, mimeType: String, source: FileSource)

  enum FileSource {
    case uri(String)
    case bytes(Data)
  }

  init(_ part: FormDataPart) throws {
    if let value = part.value {
      self = .field(name: part.name, value: value)
      return
    }

    let source: FileSource
    if let uri = part.fileUri {
      source = .uri(uri)
    } else if let bytes = part.bytes {
      // A JS-backed ArrayBuffer is valid only during the synchronous native call.
      let data = bytes.withUnsafeBytes { Data($0) }
      source = .bytes(data)
    } else {
      throw RuntimeError("Missing FormData file URI or bytes.")
    }
    let filename = part.fileName ?? "file"
    let mimeType = part.mimeType ?? "application/octet-stream"
    self = .file(name: part.name, filename: filename, mimeType: mimeType, source: source)
  }

  static func encode(_ parts: [Self], session: URLSession, cancellation: HybridFetchCancellation?) async throws -> (Data, String) {
    let id = UUID()
    let boundary = "NitroFetch-\(id.uuidString)"
    var body = Data()
    for part in parts {
      body.append(contentsOf: "--\(boundary)\r\n".utf8)
      switch part {
      case .field(let name, let value):
        body.append(contentsOf: "Content-Disposition: form-data; name=\"\(name)\"\r\n\r\n".utf8)
        body.append(contentsOf: value.utf8)
      case .file(let name, let filename, let mimeType, let source):
        body.append(contentsOf: "Content-Disposition: form-data; name=\"\(name)\"; filename=\"\(filename)\"\r\n".utf8)
        body.append(contentsOf: "Content-Type: \(mimeType)\r\n\r\n".utf8)
        switch source {
        case .bytes(let data):
          body.append(data)
        case .uri(let uri):
          let data = try await readFile(uri, session: session, cancellation: cancellation)
          body.append(data)
        }
      }
      body.append(contentsOf: "\r\n".utf8)
    }
    body.append(contentsOf: "--\(boundary)--\r\n".utf8)
    return (body, "multipart/form-data; boundary=\(boundary)")
  }

  private static func readFile(_ uri: String, session: URLSession, cancellation: HybridFetchCancellation?) async throws -> Data {
    if uri.hasPrefix("/") {
      let url = URL(fileURLWithPath: uri)
      return try Data(contentsOf: url)
    }
    guard let url = URL(encoding: uri) else { throw RuntimeError("Invalid FormData file URI: \(uri)") }
    if url.isFileURL { return try Data(contentsOf: url) }
    let scheme = url.scheme?.lowercased()
    guard scheme == "http" || scheme == "https" else { throw RuntimeError("Unsupported FormData file URI: \(uri)") }
    let request = URLRequest(url: url)
    let delegate = NetworkingTaskDelegate(request: request, cancellation: cancellation)
    let (data, response) = try await session.data(for: request, delegate: delegate)
    guard let http = response as? HTTPURLResponse else { throw RuntimeError("Missing HTTP response for FormData file: \(uri)") }
    guard (200..<300).contains(http.statusCode) else {
      throw RuntimeError("Could not read FormData file (HTTP \(http.statusCode)): \(uri)")
    }
    return data
  }
}
