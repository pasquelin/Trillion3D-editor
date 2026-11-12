import { describe, expect, it } from 'vitest'
import { lerp } from './numeric'

describe('lerp', () => {
  it('goes from the first number to the second, and past them', () => {
    expect(lerp(2, 6, 0)).toBe(2)
    expect(lerp(2, 6, 1)).toBe(6)
    expect(lerp(2, 6, 0.25)).toBe(3)
    expect(lerp(2, 6, 2)).toBe(10)
  })
})
