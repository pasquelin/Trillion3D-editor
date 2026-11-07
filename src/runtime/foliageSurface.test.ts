import { describe, expect, it } from 'vitest'
import { densityScaleOf, drawnShare, shareAt, spreadIndex } from './foliageSurface'

describe('the density scaling by quality', () => {
  it('follows the View Distance quality levels, rank for rank', () => {
    expect(
      ['smooth', 'balanced', 'fine', 'max', 'cinematic', 'preset'].map(densityScaleOf),
    ).toEqual([0, 0.4, 0.8, 1, 1, 1])
  })

  it('thins only the sets that ask for it, after their cull distances', () => {
    const near = { enabled: true, cullDistance: { min: 20, max: 40 } }
    expect(drawnShare(near, 30, 0.4)).toBeCloseTo(0.5)
    expect(drawnShare({ ...near, densityScaling: true }, 30, 0.4)).toBeCloseTo(0.2)
    expect(drawnShare({ ...near, densityScaling: true }, 10, 0)).toBe(0)
    expect(drawnShare({ ...near, enabled: false }, 10, 1)).toBe(0)
  })
})

describe('the share of a cell drawn at a distance', () => {
  it('draws all before Start, thins to none at End, and never culls at 0', () => {
    expect(shareAt(10, 20, 40)).toBe(1)
    expect(shareAt(30, 20, 40)).toBeCloseTo(0.5)
    expect(shareAt(40, 20, 40)).toBe(0)
    expect(shareAt(5000, 0, 0)).toBe(1)
  })
})

describe('the order a cell’s models draw its instances in', () => {
  it('draws each instance once, the first ones spread over the whole cell', () => {
    for (const count of [1, 2, 99, 1000, 7919 * 2]) {
      const order = Array.from({ length: count }, (_, index) => spreadIndex(index, count))
      expect(new Set(order).size).toBe(count)
    }
    // A cell in rows thinned to a quarter keeps instances from all of it, not its first rows.
    const quarter = Array.from({ length: 250 }, (_, index) => spreadIndex(index, 1000))
    expect(quarter.filter(at => at >= 750).length).toBeGreaterThan(40)
  })
})
