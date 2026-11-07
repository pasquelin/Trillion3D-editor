import { describe, expect, it } from 'vitest'
import { treemap } from './treemap'

describe('a size map', () => {
  it('gives each item an area in proportion to its weight, the whole box covered', () => {
    const tiles = treemap([6, 6, 4, 3, 2, 2, 1], weight => weight)
    const area = (tile: { width: number; height: number }) => tile.width * tile.height

    expect(tiles).toHaveLength(7)
    expect(tiles.reduce((sum, tile) => sum + area(tile), 0)).toBeCloseTo(1)
    for (const tile of tiles) expect(area(tile)).toBeCloseTo(tile.item / 24)
    for (const tile of tiles) {
      expect(tile.x + tile.width).toBeLessThanOrEqual(1 + 1e-9)
      expect(tile.y + tile.height).toBeLessThanOrEqual(1 + 1e-9)
    }
  })

  it('leaves out what weighs nothing', () => {
    expect(treemap([0, 5], weight => weight)).toHaveLength(1)
    expect(treemap([0], weight => weight)).toEqual([])
  })
})
