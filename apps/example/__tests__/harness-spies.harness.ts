import { afterAll, describe, expect, isMock, it, spyOn } from 'nitro-ui-harness'

const greet = () => 'original'
const target = { greet: greet }

describe('a method spied on twice', () => {
  // The runner restores spies after each test, so this checks what that cleanup left behind.
  afterAll(() => {
    expect(isMock(target.greet)).toBe(false)
    expect(target.greet).toBe(greet)
  })

  it('gets the original function back after the test', () => {
    spyOn(target, 'greet').mockReturnValue('first')
    spyOn(target, 'greet').mockReturnValue('second')
    expect(target.greet()).toBe('second')
  })
})
