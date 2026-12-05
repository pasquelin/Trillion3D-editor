import { describe, expect, it } from 'vitest'
import { sameValues } from './objects'

describe('sameValues', () => {
  it('reads nested values in any order of their fields', () => {
    expect(sameValues({ a: 1, b: { c: [1, 2] } }, { b: { c: [1, 2] }, a: 1 })).toBe(true)
    expect(sameValues({ a: 1, b: { c: [1, 2] } }, { a: 1, b: { c: [2, 1] } })).toBe(false)
    expect(sameValues([1, 2], { 0: 1, 1: 2 })).toBe(false)
  })

  it('reads a value as JSON writes it: a field set to undefined is none, -0 is 0', () => {
    expect(sameValues({ a: 1, b: undefined }, { a: 1 })).toBe(true)
    expect(sameValues({ a: 1 }, { a: 1, b: undefined })).toBe(true)
    expect(sameValues({ a: 1, b: undefined }, { a: 1, b: null })).toBe(false)
    expect(sameValues([0, 1], [-0, 1])).toBe(true)
    expect(sameValues(Number.NaN, Number.NaN)).toBe(true)
  })

  it('keeps a list’s holes: an item left undefined still counts', () => {
    expect(sameValues([undefined], [])).toBe(false)
    expect(sameValues([undefined, 1], [1])).toBe(false)
  })
})
