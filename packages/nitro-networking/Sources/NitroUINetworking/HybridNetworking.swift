internal import NitroModules
internal import Foundation

final class HybridNetworking: HybridNetworkingSpec {
  static let session = URLSession(configuration: .default)

  static func fetch(url: String, options: RequestOptions?, cancellation: (any HybridFetchCancellationSpec)?) throws -> any Promise<any HybridResponseSpec> {
    guard let url = URL(encoding: url) else {
      let error = RuntimeError("Invalid URL: \"\(url)\"")
      return .rejected(with: error)
    }
    var request = URLRequest(url: url)
    let method = options?.method ?? .get
    request.httpMethod = method.stringValue
    request.allHTTPHeaderFields = options?.headers
    request.httpShouldHandleCookies = options?.handleCookies ?? true
    let hasBody = options?.body != nil || options?.bodyFormData != nil
    if hasBody && (method == .get || method == .head) {
      let error = RuntimeError("GET and HEAD requests cannot have a body.")
      return .rejected(with: error)
    }
    if let body = options?.body {
      let contentType: String
      switch body {
      case .first(let buffer):
        request.httpBody = buffer.withUnsafeBytes { Data($0) }
        contentType = "application/octet-stream"
      case .second(let text):
        request.httpBody = Data(text.utf8)
        contentType = "text/plain;charset=UTF-8"
      }
      if request.value(forHTTPHeaderField: "Content-Type") == nil {
        request.setValue(contentType, forHTTPHeaderField: "Content-Type")
      }
    }
    let group: HybridFetchCancellation?
    if let cancellation {
      guard let native = cancellation as? HybridFetchCancellation else { throw RuntimeError("Invalid fetch cancellation object.") }
      group = native
    } else {
      group = nil
    }
    let multipart: [MultipartPart]?
    do {
      multipart = try options?.bodyFormData?.map(MultipartPart.init)
    } catch {
      return .rejected(with: error)
    }
    return .async { [session, request] in
      var request = request
      if let multipart {
        let (body, contentType) = try await MultipartPart.encode(multipart, session: session, cancellation: group)
        request.httpBody = body
        request.setValue(contentType, forHTTPHeaderField: "Content-Type")
      }
      let delegate = ResponseBodyDelegate(request: request, cancellation: group)
      let task = session.dataTask(with: request)
      let response = try await delegate.start(task)
      return try HybridResponse(task: task, body: delegate, response: response, redirected: delegate.redirected)
    }
  }
}
