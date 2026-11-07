import { describe, expect, it } from 'vitest'
import { sameMembers } from './collections'

describe('two sets with the same members', () => {
  it('are the same whatever order the members came in', () => {
    expect(sameMembers(new Set(['a', 'b']), new Set(['b', 'a']))).toBe(true)
  })

  it('differ by one member, or by one more', () => {
    expect(sameMembers(new Set(['a', 'b']), new Set(['a', 'c']))).toBe(false)
    expect(sameMembers(new Set(['a']), new Set(['a', 'b']))).toBe(false)
  })
})
