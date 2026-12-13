import { AsymmetricMatcher } from './asymmetric'
import { equals, matchesObject, property } from './equals'
import { diffLines, format } from './format'
import { isMock, type Mock } from './mock'

/** Thrown when an assertion fails. */
export class AssertionError extends Error {
  override name = 'AssertionError'
}

type Constructor = abstract new (...args: never[]) => unknown
type PromiseMode = 'resolves' | 'rejects' | undefined
type MatcherContext = { name: string; isNot: boolean; promise: PromiseMode }
type MatchResult = { pass: boolean; message: () => string }
type Check = (received: unknown, context: MatcherContext) => MatchResult
type Runner<R> = (name: string, isNot: boolean, check: Check) => R

const assertions: { count: number; expected: number | undefined; required: boolean } = { count: 0, expected: undefined, required: false }

/** Resets assertion counting before a test. */
export function resetAssertionCount(): void {
  assertions.count = 0
  assertions.expected = undefined
  assertions.required = false
}

/** Checks `expect.assertions` and `expect.hasAssertions` after a test. */
export function verifyAssertionCount(): AssertionError | undefined {
  const { count, expected, required } = assertions
  if (expected !== undefined && count !== expected) {
    return new AssertionError(`Expected ${expected} assertion${expected === 1 ? '' : 's'} to be called but received ${count}.`)
  }
  if (required && count === 0) return new AssertionError('Expected at least one assertion to be called but received none.')
  return undefined
}

function hint(context: MatcherContext, args = 'expected') {
  const promise = context.promise === undefined ? '' : `.${context.promise}`
  const not = context.isNot ? '.not' : ''
  return `expect(received)${promise}${not}.${context.name}(${args})`
}

function expectedReceived(context: MatcherContext, expected: unknown, received: unknown) {
  const expectedText = format(expected)
  const receivedText = format(received)
  const not = context.isNot ? 'not ' : ''
  const diff = context.isNot ? undefined : diffLines(expectedText, receivedText)
  if (diff !== undefined) return `- Expected\n+ Received\n\n${diff}`
  return `Expected: ${not}${expectedText}\nReceived: ${receivedText}`
}

function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return (typeof value === 'object' || typeof value === 'function') && value !== null && typeof property(value, 'then') === 'function'
}

function requireMock(received: unknown, context: MatcherContext): Mock {
  if (isMock(received)) return received
  throw new AssertionError(`${hint(context)}\n\nReceived value must be a mock from fn() or spyOn().\nReceived: ${format(received)}`)
}

function formatCalls(mock: Mock) {
  if (mock.mock.calls.length === 0) return 'Number of calls: 0'
  return mock.mock.calls.map((call, index) => `${index + 1}: ${call.map(format).join(', ')}`).join('\n')
}

function propertyPath(path: string | readonly PropertyKey[]): PropertyKey[] {
  if (typeof path !== 'string') return [...path]
  return path.split(/\.|\[(\d+)\]/).filter((part) => part !== undefined && part !== '')
}

function compare(received: unknown, expected: number | bigint, test: (a: number | bigint, b: number | bigint) => boolean, context: MatcherContext, operator: string): MatchResult {
  if (typeof received !== 'number' && typeof received !== 'bigint') {
    throw new AssertionError(`${hint(context)}\n\nReceived value must be a number or bigint.\nReceived: ${format(received)}`)
  }
  return {
    pass: test(received, expected),
    message: () => `${hint(context)}\n\nExpected: ${context.isNot ? 'not ' : ''}${operator} ${format(expected)}\nReceived: ${context.isNot ? '    ' : ''}${' '.repeat(operator.length + 1)}${format(received)}`,
  }
}

function thrownMatches(thrown: unknown, expected: string | RegExp | Error | Constructor | undefined) {
  if (expected === undefined) return true
  const message = thrown instanceof Error ? thrown.message : String(thrown)
  if (typeof expected === 'string') return message.includes(expected)
  if (expected instanceof RegExp) return expected.test(message)
  if (expected instanceof Error) return message === expected.message
  return thrown instanceof expected
}

/** The matchers of {@linkcode expect}. Each returns a promise after `.resolves` or `.rejects`. */
export class Assertion<R> {
  constructor(
    private readonly received: unknown,
    private readonly runner: Runner<R>,
    private readonly isNot: boolean,
  ) {}

  /** Inverts the next matcher. */
  get not(): Assertion<R> {
    return new Assertion(this.received, this.runner, !this.isNot)
  }

  /** Awaits the received promise and matches its value. Fails if it rejects. */
  get resolves(): Assertion<Promise<void>> {
    return new Assertion(this.received, asyncRunner(this.received, 'resolves'), this.isNot)
  }

  /** Awaits the received promise and matches its rejection reason. Fails if it resolves. */
  get rejects(): Assertion<Promise<void>> {
    return new Assertion(this.received, asyncRunner(this.received, 'rejects'), this.isNot)
  }

  private check(name: string, check: Check): R {
    return this.runner(name, this.isNot, check)
  }

  /** Compares with `Object.is`. */
  toBe(expected: unknown): R {
    return this.check('toBe', (received, context) => ({
      pass: Object.is(received, expected),
      message: () => {
        const similar = context.isNot === false && equals(received, expected)
        const note = similar ? '\n\nThe values are equal but not the same object. Use toEqual to compare them recursively.' : ''
        return `${hint(context)} // Object.is equality\n\n${expectedReceived(context, expected, received)}${note}`
      },
    }))
  }

  /** Compares recursively, ignoring `undefined` properties. */
  toEqual(expected: unknown): R {
    return this.check('toEqual', (received, context) => ({
      pass: equals(received, expected),
      message: () => `${hint(context)} // deep equality\n\n${expectedReceived(context, expected, received)}`,
    }))
  }

  /** Compares recursively, including prototypes and `undefined` properties. */
  toStrictEqual(expected: unknown): R {
    return this.check('toStrictEqual', (received, context) => ({
      pass: equals(received, expected, true),
      message: () => `${hint(context)} // deep equality\n\n${expectedReceived(context, expected, received)}`,
    }))
  }

  /** Checks that the received object has every property of `expected`, recursively. */
  toMatchObject(expected: object): R {
    return this.check('toMatchObject', (received, context) => ({
      pass: matchesObject(received, expected),
      message: () => `${hint(context)}\n\n${expectedReceived(context, expected, received)}`,
    }))
  }

  toBeDefined(): R {
    return this.check('toBeDefined', (received, context) => ({
      pass: received !== undefined,
      message: () => `${hint(context, '')}\n\nReceived: ${format(received)}`,
    }))
  }

  toBeUndefined(): R {
    return this.check('toBeUndefined', (received, context) => ({
      pass: received === undefined,
      message: () => `${hint(context, '')}\n\nReceived: ${format(received)}`,
    }))
  }

  toBeNull(): R {
    return this.check('toBeNull', (received, context) => ({
      pass: received === null,
      message: () => `${hint(context, '')}\n\nReceived: ${format(received)}`,
    }))
  }

  toBeNaN(): R {
    return this.check('toBeNaN', (received, context) => ({
      pass: Number.isNaN(received),
      message: () => `${hint(context, '')}\n\nReceived: ${format(received)}`,
    }))
  }

  toBeTruthy(): R {
    return this.check('toBeTruthy', (received, context) => ({
      pass: Boolean(received),
      message: () => `${hint(context, '')}\n\nReceived: ${format(received)}`,
    }))
  }

  toBeFalsy(): R {
    return this.check('toBeFalsy', (received, context) => ({
      pass: !received,
      message: () => `${hint(context, '')}\n\nReceived: ${format(received)}`,
    }))
  }

  toBeGreaterThan(expected: number | bigint): R {
    return this.check('toBeGreaterThan', (received, context) => compare(received, expected, (a, b) => a > b, context, '>'))
  }

  toBeGreaterThanOrEqual(expected: number | bigint): R {
    return this.check('toBeGreaterThanOrEqual', (received, context) => compare(received, expected, (a, b) => a >= b, context, '>='))
  }

  toBeLessThan(expected: number | bigint): R {
    return this.check('toBeLessThan', (received, context) => compare(received, expected, (a, b) => a < b, context, '<'))
  }

  toBeLessThanOrEqual(expected: number | bigint): R {
    return this.check('toBeLessThanOrEqual', (received, context) => compare(received, expected, (a, b) => a <= b, context, '<='))
  }

  /** Checks that a number is within `10 ** -digits / 2` of `expected`. */
  toBeCloseTo(expected: number, digits = 2): R {
    return this.check('toBeCloseTo', (received, context) => {
      if (typeof received !== 'number') throw new AssertionError(`${hint(context)}\n\nReceived value must be a number.\nReceived: ${format(received)}`)
      const difference = Math.abs(expected - received)
      const precision = 10 ** -digits / 2
      return {
        pass: difference < precision || received === expected,
        message: () => `${hint(context, 'expected, precision')}\n\nExpected: ${context.isNot ? 'not ' : ''}${format(expected)}\nReceived: ${format(received)}\n\nExpected difference: < ${precision}\nReceived difference: ${difference}`,
      }
    })
  }

  toBeInstanceOf(expected: Constructor): R {
    return this.check('toBeInstanceOf', (received, context) => ({
      pass: received instanceof expected,
      message: () => `${hint(context)}\n\nExpected constructor: ${context.isNot ? 'not ' : ''}${expected.name}\nReceived value: ${format(received)}`,
    }))
  }

  /** Checks that a string contains a substring, or that an array or iterable contains an item by `===`. */
  toContain(expected: unknown): R {
    return this.check('toContain', (received, context) => {
      let pass: boolean
      if (typeof received === 'string') pass = typeof expected === 'string' && received.includes(expected)
      else if (isIterable(received)) pass = Array.from(received).includes(expected)
      else throw new AssertionError(`${hint(context)}\n\nReceived value must be a string or an iterable.\nReceived: ${format(received)}`)
      return { pass: pass, message: () => `${hint(context)}\n\nExpected: ${context.isNot ? 'not ' : ''}to contain ${format(expected)}\nReceived: ${format(received)}` }
    })
  }

  /** Checks that an array or iterable contains an item equal to `expected`. */
  toContainEqual(expected: unknown): R {
    return this.check('toContainEqual', (received, context) => {
      if (isIterable(received) === false) {
        throw new AssertionError(`${hint(context)}\n\nReceived value must be an iterable.\nReceived: ${format(received)}`)
      }
      return {
        pass: Array.from(received).some((item) => equals(item, expected)),
        message: () => `${hint(context)}\n\nExpected: ${context.isNot ? 'not ' : ''}to contain ${format(expected)}\nReceived: ${format(received)}`,
      }
    })
  }

  toHaveLength(expected: number): R {
    return this.check('toHaveLength', (received, context) => {
      const length = received === null || received === undefined ? undefined : property(new Object(received), 'length')
      if (typeof length !== 'number') throw new AssertionError(`${hint(context)}\n\nReceived value must have a length property.\nReceived: ${format(received)}`)
      return {
        pass: length === expected,
        message: () => `${hint(context)}\n\nExpected length: ${context.isNot ? 'not ' : ''}${expected}\nReceived length: ${length}\nReceived: ${format(received)}`,
      }
    })
  }

  /**
   * Checks that a property path exists, and when a value is given, that it equals it.
   * @example
   * expect(user).toHaveProperty('address.city', 'Paris')
   */
  toHaveProperty(path: string | readonly PropertyKey[], ...value: [] | [value: unknown]): R {
    return this.check('toHaveProperty', (received, context) => {
      let current: unknown = received
      let found = true
      for (const key of propertyPath(path)) {
        const box = current === null || current === undefined ? undefined : new Object(current)
        if (box === undefined || !(key in box)) {
          found = false
          break
        }
        current = property(box, key)
      }
      const [expected] = value
      const pass = found && (value.length === 0 || equals(current, expected))
      const label = typeof path === 'string' ? path : path.map(String).join('.')
      return {
        pass: pass,
        message: () => {
          const valueText = value.length === 0 ? '' : `\nExpected value: ${context.isNot ? 'not ' : ''}${format(expected)}\nReceived value: ${found ? format(current) : '(missing)'}`
          return `${hint(context, value.length === 0 ? 'path' : 'path, value')}\n\nExpected path: ${format(label)}${found ? '' : ' (not found)'}${valueText}\nReceived: ${format(received)}`
        },
      }
    })
  }

  toMatch(expected: string | RegExp): R {
    return this.check('toMatch', (received, context) => {
      if (typeof received !== 'string') throw new AssertionError(`${hint(context)}\n\nReceived value must be a string.\nReceived: ${format(received)}`)
      return {
        pass: typeof expected === 'string' ? received.includes(expected) : new RegExp(expected).test(received),
        message: () => `${hint(context)}\n\nExpected ${typeof expected === 'string' ? 'substring' : 'pattern'}: ${context.isNot ? 'not ' : ''}${format(expected)}\nReceived string: ${format(received)}`,
      }
    })
  }

  /**
   * Calls the received function and checks that it throws. After `.rejects`, checks the rejection reason instead.
   * A string matches part of the message, a regular expression tests it, an error compares messages, and a class checks `instanceof`.
   */
  toThrow(expected?: string | RegExp | Error | Constructor): R {
    return this.check('toThrow', (received, context) => {
      let threw = false
      let thrown: unknown
      if (context.promise === 'rejects') {
        threw = true
        thrown = received
      } else if (typeof received === 'function') {
        try {
          received()
        } catch (error) {
          threw = true
          thrown = error
        }
      } else {
        throw new AssertionError(`${hint(context)}\n\nReceived value must be a function.\nReceived: ${format(received)}`)
      }
      const pass = threw && thrownMatches(thrown, expected)
      return {
        pass: pass,
        message: () => {
          const expectedText = expected === undefined ? '' : `\nExpected: ${context.isNot ? 'not ' : ''}${typeof expected === 'function' ? expected.name : format(expected)}`
          const receivedText = threw ? `Received: ${format(thrown)}` : 'Received function did not throw'
          return `${hint(context)}\n${expectedText}\n${receivedText}`
        },
      }
    })
  }

  toHaveBeenCalled(): R {
    return this.check('toHaveBeenCalled', (received, context) => {
      const mock = requireMock(received, context)
      return { pass: mock.mock.calls.length > 0, message: () => `${hint(context, '')}\n\n${formatCalls(mock)}` }
    })
  }

  toHaveBeenCalledTimes(expected: number): R {
    return this.check('toHaveBeenCalledTimes', (received, context) => {
      const mock = requireMock(received, context)
      return {
        pass: mock.mock.calls.length === expected,
        message: () => `${hint(context)}\n\nExpected number of calls: ${context.isNot ? 'not ' : ''}${expected}\nReceived number of calls: ${mock.mock.calls.length}`,
      }
    })
  }

  toHaveBeenCalledWith(...expected: unknown[]): R {
    return this.check('toHaveBeenCalledWith', (received, context) => {
      const mock = requireMock(received, context)
      return {
        pass: mock.mock.calls.some((call) => equals(call, expected)),
        message: () => `${hint(context, '...expected')}\n\nExpected: ${context.isNot ? 'not ' : ''}${expected.map(format).join(', ')}\nReceived calls:\n${formatCalls(mock)}`,
      }
    })
  }

  toHaveBeenLastCalledWith(...expected: unknown[]): R {
    return this.check('toHaveBeenLastCalledWith', (received, context) => {
      const mock = requireMock(received, context)
      const last = mock.mock.lastCall
      return {
        pass: last !== undefined && equals(last, expected),
        message: () => `${hint(context, '...expected')}\n\nExpected: ${context.isNot ? 'not ' : ''}${expected.map(format).join(', ')}\nReceived calls:\n${formatCalls(mock)}`,
      }
    })
  }

  /** Checks the arguments of the call at a 1-based position. */
  toHaveBeenNthCalledWith(position: number, ...expected: unknown[]): R {
    return this.check('toHaveBeenNthCalledWith', (received, context) => {
      const mock = requireMock(received, context)
      const call = mock.mock.calls[position - 1]
      return {
        pass: call !== undefined && equals(call, expected),
        message: () => `${hint(context, 'n, ...expected')}\n\nExpected call ${position}: ${context.isNot ? 'not ' : ''}${expected.map(format).join(', ')}\nReceived calls:\n${formatCalls(mock)}`,
      }
    })
  }

  toHaveReturned(): R {
    return this.check('toHaveReturned', (received, context) => {
      const mock = requireMock(received, context)
      return {
        pass: mock.mock.results.some((result) => result.type === 'return'),
        message: () => `${hint(context, '')}\n\nReceived results: ${format(mock.mock.results)}`,
      }
    })
  }

  toHaveReturnedWith(expected: unknown): R {
    return this.check('toHaveReturnedWith', (received, context) => {
      const mock = requireMock(received, context)
      return {
        pass: mock.mock.results.some((result) => result.type === 'return' && equals(result.value, expected)),
        message: () => `${hint(context)}\n\nExpected: ${context.isNot ? 'not ' : ''}${format(expected)}\nReceived results: ${format(mock.mock.results)}`,
      }
    })
  }
}

function isIterable(value: unknown): value is Iterable<unknown> {
  return typeof value === 'object' && value !== null && typeof property(value, Symbol.iterator) === 'function'
}

function verify(result: MatchResult, isNot: boolean) {
  assertions.count++
  if (result.pass === isNot) throw new AssertionError(result.message())
}

function syncRunner(received: unknown): Runner<void> {
  return (name, isNot, check) => verify(check(received, { name: name, isNot: isNot, promise: undefined }), isNot)
}

function asyncRunner(received: unknown, mode: 'resolves' | 'rejects'): Runner<Promise<void>> {
  return (name, isNot, check) => {
    // The failure is thrown after an await, so keep the stack of the line that called the matcher.
    const callSite = new Error()
    return runAsync(received, mode, name, isNot, check).catch((error: unknown) => {
      if (error instanceof AssertionError && callSite.stack !== undefined) {
        const frames = callSite.stack.split('\n').filter((line) => /^\s+at /.test(line))
        error.stack = [`${error.name}: ${error.message}`, ...frames].join('\n')
      }
      throw error
    })
  }
}

async function runAsync(received: unknown, mode: 'resolves' | 'rejects', name: string, isNot: boolean, check: Check): Promise<void> {
  const context: MatcherContext = { name: name, isNot: isNot, promise: mode }
  if (isPromiseLike(received) === false) {
    throw new AssertionError(`${hint(context)}\n\nReceived value must be a promise.\nReceived: ${format(received)}`)
  }
  let value: unknown
  let rejected = false
  try {
    value = await received
  } catch (error) {
    rejected = true
    value = error
  }
  if (mode === 'resolves' && rejected) {
    throw new AssertionError(`${hint(context)}\n\nReceived promise rejected instead of resolved.\nRejected to value: ${format(value)}`)
  }
  if (mode === 'rejects' && rejected === false) {
    throw new AssertionError(`${hint(context)}\n\nReceived promise resolved instead of rejected.\nResolved to value: ${format(value)}`)
  }
  verify(check(value, context), isNot)
}

// Constructors whose primitives `expect.any` also matches.
const primitiveTypes = new Map<unknown, string>([
  [Number, 'number'], [String, 'string'], [Boolean, 'boolean'], [BigInt, 'bigint'], [Symbol, 'symbol'], [Function, 'function'],
])

function anyMatcher(expected: Constructor) {
  return new AsymmetricMatcher(`Any<${expected.name}>`, (received) => {
    if (primitiveTypes.get(expected) === typeof received) return true
    if (Object.is(expected, Object)) return typeof received === 'object' && received !== null
    return received instanceof expected
  })
}

/** Creates assertions about a value. */
export interface Expect {
  (received: unknown): Assertion<void>
  /** Matches any value created by a constructor, including primitives for `Number`, `String`, and similar. */
  any(constructor: Constructor): AsymmetricMatcher
  /** Matches anything except `null` and `undefined`. */
  anything(): AsymmetricMatcher
  /** Matches an object that has these properties, recursively. */
  objectContaining(expected: object): AsymmetricMatcher
  /** Matches an array that contains these items, in any order. */
  arrayContaining(expected: readonly unknown[]): AsymmetricMatcher
  stringContaining(expected: string): AsymmetricMatcher
  stringMatching(expected: string | RegExp): AsymmetricMatcher
  /** Matches a number within `10 ** -digits / 2` of `expected`. */
  closeTo(expected: number, digits?: number): AsymmetricMatcher
  /** Fails the test unless exactly this many assertions run. */
  assertions(count: number): void
  /** Fails the test unless at least one assertion runs. */
  hasAssertions(): void
}

/**
 * Creates assertions about a value.
 * @example
 * expect(sum(1, 2)).toBe(3)
 * await expect(load()).resolves.toEqual({ ok: true })
 */
export const expect: Expect = Object.assign((received: unknown) => new Assertion(received, syncRunner(received), false), {
  any: anyMatcher,
  anything: () => new AsymmetricMatcher('Anything', (received) => received !== null && received !== undefined),
  objectContaining: (expected: object) => new AsymmetricMatcher(`ObjectContaining ${format(expected)}`, (received) => matchesObject(received, expected)),
  arrayContaining: (expected: readonly unknown[]) => new AsymmetricMatcher(`ArrayContaining ${format(expected)}`, (received) => {
    return Array.isArray(received) && expected.every((item) => received.some((other: unknown) => equals(other, item)))
  }),
  stringContaining: (expected: string) => new AsymmetricMatcher(`StringContaining ${format(expected)}`, (received) => {
    return typeof received === 'string' && received.includes(expected)
  }),
  stringMatching: (expected: string | RegExp) => {
    const pattern = typeof expected === 'string' ? new RegExp(expected) : expected
    return new AsymmetricMatcher(`StringMatching ${pattern}`, (received) => typeof received === 'string' && pattern.test(received))
  },
  closeTo: (expected: number, digits = 2) => new AsymmetricMatcher(`NumberCloseTo ${expected} (${digits} digits)`, (received) => {
    return typeof received === 'number' && Math.abs(expected - received) < 10 ** -digits / 2
  }),
  assertions: (count: number) => {
    assertions.expected = count
  },
  hasAssertions: () => {
    assertions.required = true
  },
})
