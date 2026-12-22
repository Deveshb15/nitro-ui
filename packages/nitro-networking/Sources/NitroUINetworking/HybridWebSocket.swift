internal import Darwin
internal import Foundation
internal import NitroModules
internal import NitroModulesCxx

final class HybridWebSocket: HybridWebSocketSpec, @unchecked Sendable {
  private let task: URLSessionWebSocketTask
  private let delegate = WebSocketTaskDelegate()
  private let queue = DispatchQueue(label: "com.margelo.nitro.websocket")
  private let openedListeners: WebSocketListeners<Void>
  private let messageListeners: WebSocketListeners<Variant_ArrayBuffer_String>
  private let closedListeners: WebSocketListeners<Void>
  private let errorListeners: WebSocketListeners<Error>

  // Accessed only on queue.
  private var isClosed = false
  private var receiveTask: Task<Void, Never>?
  private var hasMessageListener = false
  private var pendingMessages: [URLSessionWebSocketTask.Message] = []
  private var pendingByteCount = 0

  convenience init(url: String) throws {
    try self.init(session: HybridNetworking.session, url: try WebSocketURL.parse(url))
  }

  init(session: URLSession, url: URL) throws {
    task = session.webSocketTask(with: url)
    // URLSession closes the socket when a message is over 1 MiB. This is the limit on Android.
    task.maximumMessageSize = 16 * 1024 * 1024
    openedListeners = WebSocketListeners(queue: queue)
    messageListeners = WebSocketListeners(queue: queue)
    closedListeners = WebSocketListeners(queue: queue)
    errorListeners = WebSocketListeners(queue: queue)
    try super.init()
    delegate.socket = self
    task.delegate = delegate
    task.resume()
    queue.async { self.startReceiving() }
  }

  deinit {
    receiveTask?.cancel()
    task.cancel(with: .goingAway, reason: nil)
  }

  func send(data: Variant_ArrayBuffer_String) throws -> any Promise<Void> {
    let message: URLSessionWebSocketTask.Message
    switch data {
    case .first(let buffer):
      message = .data(buffer.toData(copyIfNeeded: true))
    case .second(let text):
      message = .string(text)
    }
    return .async { [task] in
      try await task.send(message)
    }
  }

  func close() {
    queue.async { self.finish() }
    // Cancel before returning so a subsequent send cannot race local shutdown.
    // The queued finish runs before any delegate notification caused by cancellation.
    task.cancel(with: .normalClosure, reason: nil)
  }

  func dispose() {
    close()
  }

  func addOnOpenedListener(listener: any Callback<(), Void>) -> ListenerSubscription {
    return openedListeners.add(listener)
  }

  func addOnMessageReceivedListener(
    listener: any Callback<(Variant_ArrayBuffer_String), Void>
  ) -> ListenerSubscription {
    return messageListeners.add(
      listener,
      onAdded: { [weak self] in
        guard let self, !self.hasMessageListener else { return }
        self.hasMessageListener = true
        for message in self.pendingMessages {
          self.emitMessage(message)
        }
        self.pendingMessages.removeAll()
        self.pendingByteCount = 0
      })
  }

  func addOnClosedListener(listener: any Callback<(), Void>) -> ListenerSubscription {
    return closedListeners.add(listener)
  }

  func addOnErrorListener(listener: any Callback<(Error), Void>) -> ListenerSubscription {
    return errorListeners.add(listener)
  }

  func didOpen() {
    queue.async {
      guard !self.isClosed else { return }
      self.openedListeners.finish(replaying: ())
    }
  }

  func didComplete(error: Error?) {
    queue.async {
      // Once receiving, let the receive loop deliver preceding messages before closing.
      if self.receiveTask == nil {
        self.finish(error: error)
      }
    }
  }

  private func startReceiving() {
    guard !isClosed, receiveTask == nil else { return }
    receiveTask = Task { [weak self, task] in
      do {
        while !Task.isCancelled {
          let message = try await task.receive()
          self?.didReceive(message)
        }
      } catch {
        // A peer close can also end receive() with an error. Its close code distinguishes
        // a received close frame from a transport failure.
        let failure = task.closeCode == .invalid || task.closeCode == .abnormalClosure ? error : nil
        self?.queue.async { [weak self] in self?.finish(error: failure) }
      }
    }
  }

  private func didReceive(_ message: URLSessionWebSocketTask.Message) {
    queue.async {
      guard !self.isClosed else { return }
      if !self.hasMessageListener {
        let byteCount: Int
        switch message {
        case .string(let text): byteCount = text.utf8.count
        case .data(let data): byteCount = data.count
        @unknown default:
          self.finish(error: RuntimeError("Unsupported WebSocket message type"))
          return
        }
        guard self.pendingMessages.count < 64, self.pendingByteCount + byteCount <= 1_048_576 else {
          self.finish(
            error: RuntimeError(
              "WebSocket receive buffer is full. Register a message listener before receiving more messages."
            ))
          return
        }
        self.pendingMessages.append(message)
        self.pendingByteCount += byteCount
      } else {
        self.emitMessage(message)
      }
    }
  }

  private func emitMessage(_ message: URLSessionWebSocketTask.Message) {
    guard !isClosed else { return }
    do {
      let value: Variant_ArrayBuffer_String
      switch message {
      case .string(let text):
        value = .second(text)
      case .data(let data):
        let buffer = data.isEmpty ? ArrayBuffer.allocate(0) : try ArrayBuffer.copy(data: data)
        value = .first(buffer)
      @unknown default:
        throw RuntimeError("Unsupported WebSocket message type")
      }
      messageListeners.emit(value)
    } catch {
      finish(error: error)
    }
  }

  private func finish(error: Error? = nil) {
    guard !isClosed else { return }
    isClosed = true
    receiveTask?.cancel()
    receiveTask = nil
    pendingMessages.removeAll()
    pendingByteCount = 0
    task.cancel(with: .normalClosure, reason: nil)
    openedListeners.finish()
    messageListeners.finish()
    errorListeners.finish(replaying: error)
    closedListeners.finish(replaying: ())
  }
}
