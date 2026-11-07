import { describe, expect, it } from 'vitest'
import { curveAt } from './curve'

describe('a float curve', () => {
  it('is linear between its keys, held past its ends, and 1 with none', () => {
    const rising = [
      { t: 0.25, value: 0 },
      { t: 0.75, value: 2 },
    ]
    expect(curveAt(rising, 0.5)).toBe(1)
    expect(curveAt(rising, 0)).toBe(0)
    expect(curveAt(rising, 1)).toBe(2)
    expect(curveAt([], 0.5)).toBe(1)
  })

  it('reads keys out of order as their order by t, and leaves them as they were given', () => {
    const shuffled = [
      { t: 1, value: 2 },
      { t: 0.5, value: 2 },
      { t: 0, value: 0 },
    ]
    expect(curveAt(shuffled, 0.25)).toBe(1)
    expect(curveAt(shuffled, 0.9)).toBe(2)
    expect(shuffled[0]?.t).toBe(1)
  })
})
