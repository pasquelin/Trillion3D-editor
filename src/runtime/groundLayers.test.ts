import { describe, expect, it } from 'vitest'
import type { LayerInfo } from '@/model/landscape'
import type { ReliefLayer } from '@/model/world'
import type { GroundPaint } from '@/shared/domain/groundPaint'
import { reliefLayer, terrainEditLayer } from '@/shared/domain/world'
import { dominantLayer, groundSurfaceAt, layerWeightsAt, softnessAt } from './groundLayers'
import { createTerrainFiles } from './terrainFiles'

/** A 10 m terrain at the origin with a red and a green paint layer. */
const terrain = (weights: string | null): ReliefLayer => ({
  ...reliefLayer(
    { assetId: 'Terrain/T/height.exr' },
    {
      id: 't',
      name: 'Hills',
      origin: { x: 0, z: 0 },
      size: { x: 10, z: 10 },
      elevation: { min: 0, max: 10 },
      edits: [terrainEditLayer({ id: 'e' })],
    },
  ),
  groundMaterials: [
    { albedo: { assetId: 'a.png' }, normal: null, channel: 'r' },
    { albedo: { assetId: 'b.png' }, normal: null, channel: 'g' },
  ],
  groundWeights: weights ? { assetId: weights } : null,
})

/** A 2 × 1 weights picture: the left texel 3/4 red, 1/4 green; the right all green. */
const paint: GroundPaint = {
  width: 2,
  height: 1,
  pixels: new Uint8ClampedArray([191, 64, 0, 0, 0, 255, 0, 0]),
}

const info = (channel: 'r' | 'g', patch: Partial<LayerInfo>): LayerInfo => ({
  terrainId: 't',
  channel,
  physicalMaterial: '',
  hardness: 0,
  minimumWeight: 0,
  ...patch,
})

describe('the ground of a terrain’s paint layers', () => {
  it('weighs the layers at a point, summed to 1, and the first alone without a picture', () => {
    const left = layerWeightsAt(terrain('w.png'), paint, 1, 5)
    expect(left[0]?.weight).toBeCloseTo(0.75, 2)
    expect(left[1]?.weight).toBeCloseTo(0.25, 2)
    expect(layerWeightsAt(terrain(null), null, 5, 5)).toEqual([{ channel: 'r', weight: 1 }])
    expect(layerWeightsAt(terrain(null), null, 11, 5)).toEqual([])
  })

  it('names the heaviest layer past its minimum weight, and its physical material', () => {
    const grass = info('g', { physicalMaterial: 'Grass' })
    const infos = [info('r', { physicalMaterial: 'Gravel' }), grass]
    expect(dominantLayer(terrain('w.png'), paint, infos, 1, 5)).toMatchObject({
      channel: 'r',
      physicalMaterial: 'Gravel',
    })
    expect(dominantLayer(terrain('w.png'), paint, infos, 9, 5)?.physicalMaterial).toBe('Grass')
    const picky = [info('r', { physicalMaterial: 'Gravel', minimumWeight: 0.8 }), grass]
    expect(dominantLayer(terrain('w.png'), paint, picky, 1, 5)?.physicalMaterial).toBe('Grass')
    expect(dominantLayer(terrain('w.png'), paint, [], 1, 5)?.physicalMaterial).toBeNull()
  })

  it('gives the Erosion tool less soil where hard layers are painted', () => {
    const infos = [info('r', { hardness: 1 }), info('g', { hardness: 0 })]
    expect(softnessAt(terrain('w.png'), paint, infos, 1, 5)).toBeCloseTo(0.25, 2)
    expect(softnessAt(terrain('w.png'), paint, infos, 9, 5)).toBeCloseTo(1, 5)
    expect(softnessAt(terrain('w.png'), paint, [], 1, 5)).toBe(1)
  })

  it('answers game.surfaceAt from decoded files: terrain, height, layer and material', () => {
    const files = createTerrainFiles(() => Promise.reject(new Error('unused')))
    files.putHeightmap('Terrain/T/height.exr', {
      width: 2,
      height: 2,
      values: new Float32Array([0.5, 0.5, 0.5, 0.5]),
    })
    files.putGroundPaint('w.png', paint)
    const infos = [info('g', { physicalMaterial: 'Grass' })]
    expect(groundSurfaceAt([terrain('w.png')], files, infos, 9, 5)).toEqual({
      terrain: 'Hills',
      height: 5,
      layer: 'g',
      weight: 1,
      physicalMaterial: 'Grass',
    })
    expect(groundSurfaceAt([terrain('w.png')], files, infos, -1, 5)).toBeNull()
  })
})
