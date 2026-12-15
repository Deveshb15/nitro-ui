import { describe, expect, it } from 'nitro-ui-harness'
import { LongPressGestureRecognizer, PanGestureRecognizer, TapGestureRecognizer } from 'nitro-ui-renderer'

// iOS used to convert these with `Int(_:)`, which crashes the app for NaN, infinite or huge numbers.
const invalidCounts = [NaN, Infinity, -Infinity, 1e300]

describe('gesture counts that are not whole numbers in range', () => {
  it('leave a tap recognizer usable', () => {
    const recognizer = new TapGestureRecognizer()
    for (const count of invalidCounts) {
      recognizer.numberOfTapsRequired = count
      recognizer.numberOfTouchesRequired = count
    }
    recognizer.numberOfTapsRequired = 2
    expect(recognizer.numberOfTapsRequired).toBe(2)
  })

  it('leave a long press recognizer usable', () => {
    const recognizer = new LongPressGestureRecognizer()
    for (const count of invalidCounts) {
      recognizer.numberOfTapsRequired = count
      recognizer.numberOfTouchesRequired = count
    }
    recognizer.numberOfTouchesRequired = 2
    expect(recognizer.numberOfTouchesRequired).toBe(2)
  })

  it('leave a pan recognizer usable', () => {
    const recognizer = new PanGestureRecognizer()
    for (const count of invalidCounts) {
      recognizer.minimumNumberOfTouches = count
      recognizer.maximumNumberOfTouches = count
    }
    recognizer.maximumNumberOfTouches = 3
    expect(recognizer.maximumNumberOfTouches).toBe(3)
  })
})
