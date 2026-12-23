import {Networking, RequestMethod, type RequestBody, type RequestOptions, type Response as NativeResponse} from './index'
import {abortReason, fetchCancellation, type FetchAbortSignal, type FetchCancellationGroup} from './AbortController'
import {Headers, requestHeaderFields, type HeadersInit} from './Headers'
import {ReadableStream} from 'web-streams-polyfill'

type FetchMethod = NonNullable<RequestOptions['method']> | keyof typeof RequestMethod | Lowercase<keyof typeof RequestMethod>

export interface FetchOptions {
  signal?: FetchAbortSignal | null
  method?: FetchMethod
  headers?: HeadersInit
  body?: RequestBody
  credentials?: 'omit' | 'same-origin' | 'include'
}

function requestMethod(value: FetchMethod): RequestMethod {
  if (typeof value === 'number') return value
  const name = value.toUpperCase()
  const method: unknown = Reflect.get(RequestMethod, name)
  if (typeof method === 'number') return method
  throw new TypeError(`Unsupported HTTP method: ${value}`)
}

function requestOptions(init: FetchOptions): RequestOptions {
  const options: RequestOptions = {}
  if (init.method !== undefined) options.method = requestMethod(init.method)
  if (init.headers !== undefined) options.headers = requestHeaderFields(init.headers)
  options.body = init.body
  if (init.credentials === 'omit') options.handleCookies = false
  return options
}

interface SharedBody {
  /** Clones share one native body, so they read it whole instead of streaming it. */
  cloned: boolean
}

export class FetchResponse {
  private responseHeaders?: Headers
  private stream?: ReadableStream<Uint8Array>
  private consumed?: 'bulk' | 'stream'
  private removeAbortListener?: () => void

  constructor(
    private readonly response: NativeResponse,
    private readonly hasBody: boolean,
    private readonly cancellation?: FetchCancellationGroup,
    private readonly shared: SharedBody = {cloned: false},
  ) {}

  get headers(): Headers {
    if (!this.responseHeaders) this.responseHeaders = Headers.fromResponse(this.response.headerEntries)
    return this.responseHeaders
  }
  get ok() { return this.response.ok }
  get status() { return this.response.status }
  get statusText() { return this.response.statusText }
  get url() { return this.response.url }
  get redirected() { return this.response.redirected }
  get type() { return this.response.type }
  get bodyUsed() { return this.consumed !== undefined }

  /** Streams the body in the chunks it arrives in. Reading it consumes the body. */
  get body(): ReadableStream<Uint8Array> | null {
    if (!this.hasBody) return null
    if (this.stream === undefined) this.stream = this.createStream()
    return this.stream
  }

  clone(): FetchResponse {
    if (this.consumed !== undefined || this.stream?.locked) throw new TypeError('Response body has already been consumed.')
    this.shared.cloned = true
    return new FetchResponse(this.response, this.hasBody, this.cancellation, this.shared)
  }

  arrayBuffer() {
    return this.read(() => this.response.arrayBuffer())
  }

  text() {
    return this.read(() => this.response.text())
  }

  json() {
    return this.read(() => this.response.json())
  }

  private createStream(): ReadableStream<Uint8Array> {
    const observe = <T>(operation: Promise<T>) => this.cancellation ? this.cancellation.observe(operation) : operation
    return new ReadableStream<Uint8Array>({
      start: (controller) => {
        if (this.consumed !== 'bulk') this.removeAbortListener = this.cancellation?.onAbort((reason) => controller.error(reason))
      },
      pull: async (controller) => {
        try {
          if (this.consumed === 'bulk') throw new TypeError('Response body has already been consumed.')
          this.consumed = 'stream'
          this.cancellation?.throwIfAborted()
          let chunk: ArrayBuffer | undefined
          if (this.shared.cloned) {
            const whole = await observe(this.response.arrayBuffer())
            if (whole.byteLength > 0) controller.enqueue(new Uint8Array(whole))
          } else {
            chunk = await observe(this.response.readBodyChunk())
          }
          if (chunk === undefined) {
            this.removeAbortListener?.()
            controller.close()
          } else {
            controller.enqueue(new Uint8Array(chunk))
          }
        } catch (error) {
          // An errored stream never calls cancel, so the listener would keep this response alive until an abort.
          this.removeAbortListener?.()
          throw error
        }
      },
      cancel: () => {
        this.removeAbortListener?.()
        if (this.consumed === 'bulk') return
        this.consumed = 'stream'
        if (!this.shared.cloned) this.response.cancelBody()
      },
    }, {highWaterMark: 0})
  }

  private read<T>(readBody: () => Promise<T>): Promise<T> {
    try {
      if (this.consumed !== undefined || this.stream?.locked) throw new TypeError('Response body has already been consumed.')
      if (this.hasBody) this.consumed = 'bulk'
      // A bulk read skips the stream's close and cancel, so the listener would keep this response alive until an abort.
      this.removeAbortListener?.()
      this.cancellation?.throwIfAborted()
      const body = readBody()
      return this.cancellation ? this.cancellation.observe(body) : body
    } catch (error) {
      return Promise.reject(error)
    }
  }
}

export async function fetch(input: string | {readonly href: string}, init?: FetchOptions | null): Promise<FetchResponse> {
  const signal = init?.signal
  if (signal?.aborted) throw abortReason(signal)
  const url = typeof input === 'string' ? input : input.href
  const options = init != null ? requestOptions(init) : undefined
  const cancellation = signal == null ? undefined : fetchCancellation(signal)
  const operation = Networking.fetch(url, options, cancellation?.native)
  const response = cancellation ? await cancellation.observe(operation) : await operation
  cancellation?.throwIfAborted()
  const status = response.status
  const hasBody = options?.method !== RequestMethod.HEAD && status !== 101 && status !== 103 &&
    status !== 204 && status !== 205 && status !== 304
  return new FetchResponse(response, hasBody, cancellation)
}
