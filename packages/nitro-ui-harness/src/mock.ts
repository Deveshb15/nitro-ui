/** One call's outcome. */
export type MockResult<Return> = { type: 'return'; value: Return } | { type: 'throw'; value: unknown }

/** What a mock recorded since it was created or last cleared. */
export interface MockState<Args extends unknown[], Return> {
  /** The arguments of each call, in order. */
  calls: Args[]
  /** The outcome of each call, in order. */
  results: MockResult<Return>[]
  /** The arguments of the most recent call. */
  lastCall: Args | undefined
}

export interface MockControls<Args extends unknown[], Return> {
  mock: MockState<Args, Return>
  /** Replaces the implementation for every later call. */
  mockImplementation(implementation: (...args: Args) => Return): Mock<Args, Return>
  /** Uses an implementation for the next call only. Queued implementations run before the default. */
  mockImplementationOnce(implementation: (...args: Args) => Return): Mock<Args, Return>
  /** Returns a value from every later call. */
  mockReturnValue(value: Return): Mock<Args, Return>
  /** Returns a value from the next call only. */
  mockReturnValueOnce(value: Return): Mock<Args, Return>
  /** Forgets recorded calls and results. */
  mockClear(): Mock<Args, Return>
  /** Forgets recorded calls and restores the implementation the mock was created with. */
  mockReset(): Mock<Args, Return>
  /** Resets the mock. A spy also puts the original method back on its object. */
  mockRestore(): void
}

/** A function that records its calls, created by {@linkcode fn} or {@linkcode spyOn}. */
export type Mock<Args extends unknown[] = unknown[], Return = unknown> = ((...args: Args) => Return) & MockControls<Args, Return>

const mocks = new WeakSet<object>()

/** Whether a value is a mock from {@linkcode fn} or {@linkcode spyOn}. */
export function isMock(value: unknown): value is Mock {
  return typeof value === 'function' && mocks.has(value)
}

function createMock<Args extends unknown[], Return>(initial: (...args: Args) => Return, restore: () => void): Mock<Args, Return> {
  let implementation = initial
  let once: ((...args: Args) => Return)[] = []
  const state: MockState<Args, Return> = { calls: [], results: [], lastCall: undefined }

  function call(this: unknown, ...args: Args): Return {
    state.calls.push(args)
    state.lastCall = args
    const next = once.shift() ?? implementation
    try {
      const value = next.apply(this, args)
      state.results.push({ type: 'return', value: value })
      return value
    } catch (error) {
      state.results.push({ type: 'throw', value: error })
      throw error
    }
  }

  const controls: MockControls<Args, Return> = {
    mock: state,
    mockImplementation(next) {
      implementation = next
      return mock
    },
    mockImplementationOnce(next) {
      once.push(next)
      return mock
    },
    mockReturnValue(value) {
      implementation = () => value
      return mock
    },
    mockReturnValueOnce(value) {
      once.push(() => value)
      return mock
    },
    mockClear() {
      state.calls = []
      state.results = []
      state.lastCall = undefined
      return mock
    },
    mockReset() {
      controls.mockClear()
      once = []
      implementation = initial
      return mock
    },
    mockRestore() {
      controls.mockReset()
      restore()
    },
  }
  const mock: Mock<Args, Return> = Object.assign(call, controls)
  mocks.add(mock)
  return mock
}

/**
 * Creates a mock function.
 * @example
 * const onPress = fn()
 * onPress('a')
 * expect(onPress).toHaveBeenCalledWith('a')
 */
export function fn(): Mock<unknown[], undefined>
export function fn<Args extends unknown[], Return>(implementation: (...args: Args) => Return): Mock<Args, Return>
export function fn(implementation: (...args: unknown[]) => unknown = () => undefined): Mock<unknown[], unknown> {
  return createMock(implementation, () => {})
}

type MethodKeys<T> = { [K in keyof T]-?: T[K] extends (...args: never[]) => unknown ? K : never }[keyof T]
type SpyOf<Method> = Method extends (...args: infer Args) => infer Return ? Mock<Args, Return> : never

const spies: Mock[] = []

function isCallable(value: unknown): value is (...args: unknown[]) => unknown {
  return typeof value === 'function'
}

/**
 * Replaces a method with a mock that calls the original and records its calls.
 * The harness restores every spy after each test.
 * @example
 * const log = spyOn(console, 'log')
 */
export function spyOn<T extends object, K extends MethodKeys<T>>(object: T, key: K): SpyOf<T[K]>
export function spyOn(object: object, key: PropertyKey): Mock {
  const original: unknown = Reflect.get(object, key)
  if (isCallable(original) === false) throw new TypeError(`Cannot spy on ${String(key)}: it is not a function.`)
  const owned = Object.hasOwn(object, key)
  const spy = createMock(function (this: unknown, ...args: unknown[]): unknown {
    return original.apply(this, args)
  }, () => {
    if (owned) Reflect.set(object, key, original)
    else Reflect.deleteProperty(object, key)
  })
  Reflect.set(object, key, spy)
  spies.push(spy)
  return spy
}

/** Restores every spy. The runner calls it after each test. */
export function restoreAllMocks(): void {
  // Newest first, so a spy on a spy puts back the earlier spy, which then puts back the original.
  for (const spy of spies.splice(0).reverse()) spy.mockRestore()
}
