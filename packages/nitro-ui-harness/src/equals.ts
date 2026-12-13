import { AsymmetricMatcher } from './asymmetric'

export function property(object: object, key: PropertyKey): unknown {
  return Reflect.get(object, key)
}

function definedKeys(object: object, strict: boolean) {
  return Object.keys(object).filter((key) => strict || property(object, key) !== undefined)
}

function bytes(value: ArrayBuffer | DataView) {
  return value instanceof DataView ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength) : new Uint8Array(value)
}

function equalsInner(a: unknown, b: unknown, strict: boolean, seen: [object, object][]): boolean {
  if (b instanceof AsymmetricMatcher) return b.asymmetricMatch(a)
  if (a instanceof AsymmetricMatcher) return a.asymmetricMatch(b)
  if (Object.is(a, b)) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (seen.some(([left, right]) => left === a && right === b)) return true
  const nested: [object, object][] = [...seen, [a, b]]
  if (strict && Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false
  if (strict && (a instanceof ArrayBuffer || a instanceof DataView) && (b instanceof ArrayBuffer || b instanceof DataView)) {
    const left = bytes(a)
    const right = bytes(b)
    return left.length === right.length && left.every((byte, index) => byte === right[index])
  }
  if (a instanceof Date || b instanceof Date) {
    return a instanceof Date && b instanceof Date && Object.is(a.getTime(), b.getTime())
  }
  if (a instanceof RegExp || b instanceof RegExp) {
    return a instanceof RegExp && b instanceof RegExp && a.source === b.source && a.flags === b.flags
  }
  if (a instanceof Error || b instanceof Error) {
    return a instanceof Error && b instanceof Error && a.name === b.name && a.message === b.message
  }
  if (Array.isArray(a) !== Array.isArray(b)) return false
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false
    return a.every((item: unknown, index) => equalsInner(item, b[index], strict, nested))
  }
  if (a instanceof Map || b instanceof Map) {
    if (!(a instanceof Map && b instanceof Map) || a.size !== b.size) return false
    for (const [key, value] of a) {
      if (b.has(key) && equalsInner(value, b.get(key), strict, nested)) continue
      const found = [...b].some(([otherKey, other]: [unknown, unknown]) =>
        equalsInner(key, otherKey, strict, nested) && equalsInner(value, other, strict, nested))
      if (found === false) return false
    }
    return true
  }
  if (a instanceof Set || b instanceof Set) {
    if (!(a instanceof Set && b instanceof Set) || a.size !== b.size) return false
    for (const value of a) {
      if (b.has(value)) continue
      if ([...b].some((other: unknown) => equalsInner(value, other, strict, nested)) === false) return false
    }
    return true
  }
  const keysA = definedKeys(a, strict)
  const keysB = definedKeys(b, strict)
  if (keysA.length !== keysB.length) return false
  return keysA.every((key) => Object.hasOwn(b, key) && equalsInner(property(a, key), property(b, key), strict, nested))
}

/**
 * Compares values recursively, like Jest's `toEqual`.
 * Strict mode also compares prototypes and treats `undefined` properties as present, like `toStrictEqual`.
 */
export function equals(a: unknown, b: unknown, strict = false): boolean {
  return equalsInner(a, b, strict, [])
}

function isPlainComparable(value: unknown): value is object {
  return typeof value === 'object' && value !== null && !(value instanceof Date) && !(value instanceof RegExp) &&
    !(value instanceof Map) && !(value instanceof Set) && !(value instanceof Error)
}

/** Whether `received` has every property of `expected`, recursively, like Jest's `toMatchObject`. */
export function matchesObject(received: unknown, expected: unknown): boolean {
  if (expected instanceof AsymmetricMatcher) return expected.asymmetricMatch(received)
  if (Array.isArray(expected)) {
    return Array.isArray(received) && received.length === expected.length &&
      expected.every((item: unknown, index) => matchesObject(received[index], item))
  }
  if (isPlainComparable(expected)) {
    if (typeof received !== 'object' || received === null) return false
    return Object.keys(expected).every((key) => key in received && matchesObject(property(received, key), property(expected, key)))
  }
  return equals(received, expected)
}
