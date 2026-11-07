import { describe, expect, it } from 'vitest'
import { emptyLevel } from './factory'
import { parseLevel, type Level } from './level'
import { WorldLayer, type ReliefLayer } from './world'
import {
  addWorldLayer,
  paintTerrainEditMask,
  patchScatter,
  patchTerrain,
  patchTerrainEdit,
  removeTerrainEdit,
  reorderTerrainEdits,
  sculptRelief,
  terrainOf,
} from './worldEdits'
import { scatterLayer } from '@/shared/domain/scatter'
import { reliefLayer, terrainEditLayer } from '@/shared/domain/world'

/** A terrain exactly as AI Desktop Studio writes one into a scene's `world.layers`. */
const STUDIO_TERRAIN = {
  kind: 'relief',
  id: 'r1',
  name: 'Terrain',
  enabled: true,
  locked: { sculpt: false, placement: false },
  heightmap: { assetId: 'Terrain/height.exr' },
  origin: { x: 0, z: 0 },
  size: { x: 20, z: 20 },
  elevation: { min: 0, max: 1 },
  grain: 64,
  edits: [
    {
      id: 'sculpt',
      name: 'Sculpt',
      enabled: true,
      locked: false,
      alpha: 1,
      sculpt: { chunks: [{ column: 0, row: 0, payload: 'AAEAAAAAAAAAAIA/' }] },
      mask: { kind: 'height', min: 0.2, max: 0.8 },
    },
  ],
  groundMaterials: [{ albedo: { assetId: 'Images/grass.png' }, normal: null, channel: 'r' }],
  groundWeights: { assetId: 'Terrain/weights.png' },
}

const withTerrain = (
  layer: ReliefLayer = reliefLayer(
    { assetId: 'h.exr' },
    { id: 't', edits: [terrainEditLayer({ id: 'e' })] },
  ),
): Level => addWorldLayer(emptyLevel('Main'), layer)

describe('the world layers of a level', () => {
  it('read AI Desktop Studio’s terrain and scatter as the studio writes them', () => {
    const scatter = scatterLayer({
      id: 's1',
      assets: [{ assetId: 'Models/Tree/manifest.json', weight: 1 }],
    })
    const level = { ...emptyLevel('Main'), world: { layers: [STUDIO_TERRAIN, scatter] } }
    const parsed = parseLevel(JSON.parse(JSON.stringify(level)))
    expect(parsed.ok).toBe(true)
    expect(parsed.ok && parsed.level.world?.layers).toEqual([STUDIO_TERRAIN, scatter])
  })

  it('refuse a grass scatter that collides, and a fifth ground material', () => {
    const grass = { ...scatterLayer({ id: 's', category: 'grass' }), collision: true }
    expect(WorldLayer.safeParse(grass).success).toBe(false)
    const five = Array.from({ length: 5 }, () => STUDIO_TERRAIN.groundMaterials[0])
    expect(WorldLayer.safeParse({ ...STUDIO_TERRAIN, groundMaterials: five }).success).toBe(false)
  })

  it('a level written before terrains existed still reads', () => {
    expect(parseLevel(JSON.parse(JSON.stringify(emptyLevel('Old')))).ok).toBe(true)
  })
})

describe('terrain edits', () => {
  const chunk = { column: 0, row: 0, payload: 'AAEAAAAAAAAAAIA/' }

  it('write sculpted chunks into the edit layer, and refuse a locked one with its reason', () => {
    const level = sculptRelief(withTerrain(), 't', 'e', [chunk])
    expect(terrainOf(level, 't').edits[0]?.sculpt?.chunks).toEqual([chunk])

    const locked = patchTerrainEdit(level, 't', 'e', { locked: true })
    expect(() => sculptRelief(locked, 't', 'e', [chunk])).toThrow('is locked')
    expect(() => removeTerrainEdit(locked, 't', 'e')).toThrow('is locked')
    // Unlocking is the one change a locked edit takes.
    expect(
      terrainOf(patchTerrainEdit(locked, 't', 'e', { locked: false }), 't').edits[0]?.locked,
    ).toBe(false)
  })

  it('refuse to move a terrain whose placement is locked, and to sculpt one whose sculpt is', () => {
    const level = patchTerrain(withTerrain(), 't', { locked: { sculpt: true, placement: true } })
    expect(() => patchTerrain(level, 't', { origin: { x: 1, z: 1 } })).toThrow('placement locked')
    expect(() => sculptRelief(level, 't', 'e', [chunk])).toThrow('sculpting locked')
  })

  it('paint a mask only into a painted one', () => {
    const level = withTerrain()
    const painted = paintTerrainEditMask(level, 't', 'e', [chunk])
    expect(terrainOf(painted, 't').edits[0]?.mask).toEqual({
      kind: 'painted',
      weights: { chunks: [chunk] },
    })

    const height = withTerrain(
      reliefLayer(
        { assetId: 'h.exr' },
        {
          id: 't',
          edits: [terrainEditLayer({ id: 'e', mask: { kind: 'height', min: 0, max: 1 } })],
        },
      ),
    )
    expect(() => paintTerrainEditMask(height, 't', 'e', [chunk])).toThrow('height mask')
  })

  it('keep a locked edit in place when reordering', () => {
    const terrain = reliefLayer(
      { assetId: 'h.exr' },
      {
        id: 't',
        edits: [terrainEditLayer({ id: 'a', locked: true }), terrainEditLayer({ id: 'b' })],
      },
    )
    expect(() => reorderTerrainEdits(withTerrain(terrain), 't', ['b', 'a'])).toThrow('cannot move')
  })

  it('never let a grass scatter collide', () => {
    const level = addWorldLayer(emptyLevel('Main'), scatterLayer({ id: 's', category: 'grass' }))
    expect(() => patchScatter(level, 's', { collision: true })).toThrow('never collides')
  })
})
