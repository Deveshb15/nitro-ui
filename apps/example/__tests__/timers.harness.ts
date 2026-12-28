import { describe, expect, it } from 'nitro-ui-harness'

describe('Timer globals', () => {
  it('ignore null and undefined IDs when clearing', () => {
    // A ref that holds a timer ID starts as null, and cleanups clear it unconditionally.
    expect(() => clearTimeout(null)).not.toThrow()
    expect(() => clearInterval(null)).not.toThrow()
    expect(() => cancelAnimationFrame(null)).not.toThrow()
    expect(() => clearTimeout(undefined)).not.toThrow()
    expect(() => clearInterval(undefined)).not.toThrow()
    expect(() => cancelAnimationFrame(undefined)).not.toThrow()
  })

  // Skipping null must not skip real IDs.
  it('still cancel a pending timeout', async () => {
    let fired = false
    const id = setTimeout(() => {
      fired = true
    }, 10)
    clearTimeout(id)
    await new Promise<void>((resolve) => setTimeout(resolve, 50))
    expect(fired).toBe(false)
  })
})
