import { describe, expect, it } from 'vitest'
import { wholeRect } from './terrainGeometry'
import { engineGrid, heightsOver, paddingHoles } from './terrainGrid'

const ELEVATION = { min: -10, max: 30 }
/** Each sample's height its own x plus ten times its z, in sample space. */
const read = (sx: number, sz: number) => (sx + 10 * sz) / 1000

describe('a terrain as the engine cuts it', () => {
  it('keeps a terrain whose samples fit its grain, square samples a quad apart', () => {
    const grid = engineGrid({ width: 129, height: 65 }, { size: { x: 256, z: 128 } }, 64)
    expect(grid).toMatchObject({ components: [2, 1], grain: 64, quad: 2, scaleX: 1, scaleZ: 1 })
    expect([grid.samplesX, grid.samplesZ]).toEqual([129, 65])
    expect(paddingHoles(grid)).toEqual([])
  })

  it('cuts by a grain of the engine’s that divides its sides, where its own does not', () => {
    expect(engineGrid({ width: 33, height: 33 }, { size: { x: 32, z: 32 } }, 40).grain).toBe(32)
    expect(engineGrid({ width: 129, height: 65 }, { size: { x: 1, z: 1 } }, 128).grain).toBe(64)
    // Nothing divides 49 by 19: its own grain, padded, or the engine's default for one it refuses.
    expect(engineGrid({ width: 50, height: 20 }, { size: { x: 1, z: 1 } }, 16).grain).toBe(16)
    expect(engineGrid({ width: 50, height: 20 }, { size: { x: 1, z: 1 } }, 40).grain).toBe(64)
  })

  it('pads a terrain that does not fit, the padding repeating the edge and its quads holes', () => {
    const grid = engineGrid({ width: 50, height: 20 }, { size: { x: 49, z: 19 } }, 16)
    expect(grid).toMatchObject({ components: [4, 2], grain: 16, samplesX: 65, samplesZ: 33 })
    const { heights } = heightsOver(grid, wholeRect({ width: 50, height: 20 }), read, ELEVATION)
    expect(heights).toHaveLength(65 * 33)
    // Past the last column and row, the edge sample's height.
    expect(heights[64]).toBeCloseTo(heights[49] ?? 0)
    expect(heights[32 * 65]).toBeCloseTo(heights[19 * 65] ?? 0)
    const holes = paddingHoles(grid)
    expect(holes.map(one => one.region)).toEqual([
      { x: 49, z: 0, width: 15, depth: 32 },
      { x: 0, z: 19, width: 49, depth: 13 },
    ])
    expect(holes.every(one => one.holes.every(flag => flag === 1))).toBe(true)
  })

  it('stretches the longer step over the shorter where its samples are not square', () => {
    const tall = engineGrid({ width: 65, height: 65 }, { size: { x: 64, z: 128 } }, 64)
    expect(tall).toMatchObject({ quad: 1, scaleX: 1, scaleZ: 2 })
    const wide = engineGrid({ width: 65, height: 65 }, { size: { x: 128, z: 64 } }, 64)
    expect(wide).toMatchObject({ quad: 1, scaleX: 2, scaleZ: 1 })
  })

  it('writes a rect in metres, run on over the padding along its last column', () => {
    const grid = engineGrid({ width: 50, height: 20 }, { size: { x: 49, z: 19 } }, 16)
    const { region, heights } = heightsOver(
      grid,
      { minX: 47, maxX: 49, minZ: 2, maxZ: 3 },
      read,
      ELEVATION,
    )
    expect(region).toEqual({ x: 47, z: 2, width: 18, depth: 2 })
    expect(heights[0]).toBeCloseTo(-10 + (47 + 20) * 0.04)
    // The padding past the edge: the last sample's height again.
    expect(heights[17]).toBeCloseTo(heights[2] ?? 0)
  })
})
