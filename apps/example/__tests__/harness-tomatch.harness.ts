import { describe, expect, it } from 'nitro-ui-harness'

describe('toMatch with a stateful regex', () => {
  it('passes every time for a /g regex', () => {
    const pattern = /a/g
    expect('a').toMatch(pattern)
    expect('a').toMatch(pattern)
    expect('a').toMatch(pattern)
  })

  it('passes every time for a /y regex', () => {
    const pattern = /a/y
    expect('a').toMatch(pattern)
    expect('a').toMatch(pattern)
  })

  it('leaves the lastIndex of the regex alone', () => {
    const pattern = /a/g
    expect('a').toMatch(pattern)
    expect(pattern.lastIndex).toBe(0)
  })
})
