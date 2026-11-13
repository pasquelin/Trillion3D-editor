import { describe, expect, it } from 'vitest'
import { bilinearAt, lerp } from './numeric'

describe('lerp', () => {
  it('goes from the first number to the second, and past them', () => {
    expect(lerp(2, 6, 0)).toBe(2)
    expect(lerp(2, 6, 1)).toBe(6)
    expect(lerp(2, 6, 0.25)).toBe(3)
    expect(lerp(2, 6, 2)).toBe(10)
  })
})

describe('bilinearAt', () => {
  /** A 2 × 2 grid holding 0 1 on its first row, 2 3 on its second. */
  const read = (column: number, row: number) => row * 2 + column

  it('blends the four cells around a point', () => {
    expect(bilinearAt(read, 2, 2, 0.5, 0.5)).toBe(1.5)
    expect(bilinearAt(read, 2, 2, 1, 0)).toBe(1)
  })

  it('holds the first column and row below the near edge', () => {
    expect(bilinearAt(read, 2, 2, -0.5, 0)).toBe(0)
    expect(bilinearAt(read, 2, 2, 0, -0.5)).toBe(0)
  })

  it('holds the last column and row past the far edge', () => {
    expect(bilinearAt(read, 2, 2, 5, 5)).toBe(3)
  })
})
