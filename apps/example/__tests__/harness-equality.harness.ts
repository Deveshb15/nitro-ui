import { describe, expect, it } from 'nitro-ui-harness'

const bytes = (...values: number[]) => new Uint8Array(values).buffer

describe('toStrictEqual compares the bytes of binary data', () => {
  it('fails for ArrayBuffers with different bytes', () => {
    expect(bytes(1, 2)).not.toStrictEqual(bytes(1, 3))
  })

  it('fails for DataViews with different bytes', () => {
    expect(new DataView(bytes(1, 2))).not.toStrictEqual(new DataView(bytes(1, 3)))
  })

  it('passes for ArrayBuffers with the same bytes', () => {
    expect(bytes(1, 2)).toStrictEqual(bytes(1, 2))
  })

  it('compares only the bytes a DataView covers', () => {
    expect(new DataView(bytes(9, 1, 2, 7), 1, 2)).toStrictEqual(new DataView(bytes(8, 1, 2, 6), 1, 2))
    expect(new DataView(bytes(9, 1, 2, 7), 1, 2)).not.toStrictEqual(new DataView(bytes(9, 1, 3, 7), 1, 2))
  })
})

describe('toEqual compares Map keys by value', () => {
  it('passes for Maps with equal object keys', () => {
    expect(new Map([[{ id: 1 }, 'a']])).toEqual(new Map([[{ id: 1 }, 'a']]))
  })

  it('fails for Maps whose equal keys have different values', () => {
    expect(new Map([[{ id: 1 }, 'a']])).not.toEqual(new Map([[{ id: 1 }, 'b']]))
  })
})
