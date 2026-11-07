import { describe, expect, it } from 'vitest'
import { landscapePreviewLines, type LandscapeDraft } from './landscapePreview'

/** The segments as `[[x, z], [x, z]]`, the height read apart. */
const flat = (positions: number[]) => {
  const pairs: number[][][] = []
  for (let at = 0; at < positions.length; at += 6)
    pairs.push([
      [positions[at] ?? 0, positions[at + 2] ?? 0],
      [positions[at + 3] ?? 0, positions[at + 5] ?? 0],
    ])
  return pairs
}

/** A draft as the form makes it, from its three numbers. */
const draft = (grain: number, x: number, z: number, quad = 1, min = 0): LandscapeDraft => ({
  grain,
  components: { x, z },
  quad,
  min,
})

describe('the new landscape preview', () => {
  it('outlines the terrain centred on the origin, as terrain.create lays it', () => {
    const { outline } = landscapePreviewLines(draft(16, 4, 2))

    expect(flat(outline)).toEqual([
      [
        [-32, -16],
        [32, -16],
      ],
      [
        [32, -16],
        [32, 16],
      ],
      [
        [32, 16],
        [-32, 16],
      ],
      [
        [-32, 16],
        [-32, -16],
      ],
    ])
  })

  it('draws the borders between components, the outer edge left to the outline', () => {
    const { components } = landscapePreviewLines(draft(16, 4, 2))

    // Three borders across X, one across Z.
    expect(flat(components)).toHaveLength(4)
  })

  it('draws the quads inside the components, never twice on a border', () => {
    const { quads } = landscapePreviewLines(draft(16, 2, 2))

    // 32 quads a side: 31 inner lines each way, minus the one border each way.
    expect(flat(quads)).toHaveLength(2 * 30)
  })

  it('thins a fine grid so it still reads as squares', () => {
    const { quads } = landscapePreviewLines(draft(64, 32, 32))

    expect(flat(quads).length).toBeLessThanOrEqual(2 * 64)
  })

  it('lies on the floor height the terrain will start at, just over it', () => {
    const { outline } = landscapePreviewLines(draft(16, 1, 1, 1, 5))

    expect(outline[1]).toBeGreaterThan(5)
    expect(outline[1]).toBeLessThan(5.1)
  })
})
