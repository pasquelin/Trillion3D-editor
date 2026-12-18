import { describe, expect, it } from 'vitest'
import { DEFAULT_LAYER_INFO, type LayerInfo } from '@/model/landscape'
import type { ReliefLayer } from '@/model/world'
import { settledWeightsAt, type GroundPaint } from '@/shared/domain/groundPaint'
import { reliefLayer, terrainEditLayer } from '@/shared/domain/world'
import {
  dominantLayer,
  engineGround,
  groundSurfaceAt,
  groundWeightReader,
  paintLayersFor,
  softnessReader,
} from './groundLayers'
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

/** The terrain's own samples: a quad a metre. */
const SAMPLES = { width: 11, height: 11 }

/** A 2 × 1 weights picture: the left texel 3/4 red, 1/4 green; the right all green. */
const paint: GroundPaint = {
  width: 2,
  height: 1,
  pixels: new Uint8ClampedArray([191, 64, 0, 0, 0, 255, 0, 0]),
}

const info = (channel: 'r' | 'g', patch: Partial<LayerInfo>): LayerInfo => ({
  terrainId: 't',
  channel,
  ...DEFAULT_LAYER_INFO,
  ...patch,
})

/** The weights of the layers at a point, as the drawing shows them. */
const weightsAt = (
  ground: ReliefLayer,
  picture: GroundPaint | null,
  infos: LayerInfo[],
  x: number,
  z: number,
) => {
  const layers = paintLayersFor(ground, infos)
  const weights = settledWeightsAt(picture, ground, layers, x, z)
  return layers.channels.map((channel, index) => ({ channel, weight: weights[index] ?? 0 }))
}

/** A terrain's own samples at a quad a metre, all at half height. */
const flatSamples = () => ({ width: 11, height: 11, values: new Float32Array(121).fill(0.5) })

describe('the ground of a terrain’s paint layers', () => {
  it('weighs the layers at a point, summed to 1, and the first alone without a picture', () => {
    const left = weightsAt(terrain('w.png'), paint, [], 0, 5)
    expect(left[0]?.weight).toBeCloseTo(0.75, 2)
    expect(left[1]?.weight).toBeCloseTo(0.25, 2)
    // Between the two pixels: read between them, as the drawn weights are.
    const middle = weightsAt(terrain('w.png'), paint, [], 5, 5)
    expect(middle[0]?.weight).toBeCloseTo(0.375 / (0.375 + 0.625), 2)
    expect(weightsAt(terrain(null), null, [], 5, 5)).toEqual([
      { channel: 'r', weight: 1 },
      { channel: 'g', weight: 0 },
    ])
  })

  it('names the heaviest layer past its minimum weight, and its physical material', () => {
    const grass = info('g', { physicalMaterial: 'Grass' })
    const infos = [info('r', { physicalMaterial: 'Gravel' }), grass]
    expect(dominantLayer(terrain('w.png'), paint, infos, SAMPLES, 0, 5)).toMatchObject({
      channel: 'r',
      physicalMaterial: 'Gravel',
    })
    const east = dominantLayer(terrain('w.png'), paint, infos, SAMPLES, 10, 5)
    expect(east?.physicalMaterial).toBe('Grass')
    const picky = [info('r', { physicalMaterial: 'Gravel', minimumWeight: 0.8 }), grass]
    const west = dominantLayer(terrain('w.png'), paint, picky, SAMPLES, 0, 5)
    expect(west?.physicalMaterial).toBe('Grass')
    expect(dominantLayer(terrain('w.png'), paint, [], SAMPLES, 0, 5)?.physicalMaterial).toBeNull()
  })

  it('gives the Erosion tool less soil where hard layers are painted', () => {
    const infos = [info('r', { hardness: 1 }), info('g', { hardness: 0 })]
    expect(softnessReader(terrain('w.png'), paint, infos)(0, 5)).toBeCloseTo(0.25, 2)
    expect(softnessReader(terrain('w.png'), paint, infos)(10, 5)).toBeCloseTo(1, 5)
    expect(softnessReader(terrain('w.png'), paint, [])(0, 5)).toBe(1)
  })

  it('answers game.surfaceAt from decoded files: terrain, height, layer and material', () => {
    const files = createTerrainFiles(() => Promise.reject(new Error('unused')))
    files.putHeightmap('Terrain/T/height.exr', flatSamples())
    files.putGroundPaint('w.png', paint)
    const infos = [info('g', { physicalMaterial: 'Grass' })]
    expect(groundSurfaceAt([terrain('w.png')], files, infos, 10, 5)).toEqual({
      terrain: 'Hills',
      height: 5,
      layer: 'g',
      weight: 1,
      physicalMaterial: 'Grass',
    })
    expect(groundSurfaceAt([terrain('w.png')], files, infos, -1, 5)).toBeNull()
  })

  it('reads the layer by the engine’s rule: weights summed over the quad’s four corners', () => {
    const files = createTerrainFiles(() => Promise.reject(new Error('unused')))
    files.putHeightmap('Terrain/T/height.exr', flatSamples())
    files.putGroundPaint('w.png', paint)
    const ground = [terrain('w.png')]
    const infos = [info('r', { physicalMaterial: 'Sand', minimumWeight: 0.5 })]
    const at = groundSurfaceAt(ground, files, infos, 0, 5)
    expect(at).toMatchObject({ layer: 'r', physicalMaterial: 'Sand' })
    expect(at?.weight).toBeCloseTo(0.75, 2)
    // A minimum weight the quad’s four corners do not sum to: the layer does not count.
    const picky = [info('r', { minimumWeight: 0.9 })]
    expect(groundSurfaceAt(ground, files, picky, 0, 5)?.layer).toBe('g')
  })
})

describe('terrains over one another', () => {
  it('answers with the topmost one at the point', () => {
    const files = createTerrainFiles(() => Promise.reject(new Error('unused')))
    files.putHeightmap('Terrain/T/height.exr', flatSamples())
    const low: ReliefLayer = {
      ...terrain(null),
      id: 'u',
      name: 'Under',
      elevation: { min: 0, max: 4 },
    }
    const surface = groundSurfaceAt([low, terrain(null)], files, [], 5, 5)
    expect(surface?.terrain).toBe('Hills')
    expect(surface?.height).toBe(5)
  })

  it('leaves out a terrain whose heightmap is not decoded', () => {
    const files = createTerrainFiles(() => Promise.reject(new Error('unused')))
    expect(groundSurfaceAt([terrain(null)], files, [], 5, 5)).toBeNull()
  })
})

describe('the ground as the engine’s layers', () => {
  it('names a layer a channel with its blend, and for a body its weight and material', () => {
    const grass = info('g', {
      physicalMaterial: 'Grass',
      friction: 0.4,
      restitution: 0.2,
      rubber: 0.1,
      print: 0.3,
    })
    const infos = [grass, info('r', { blend: 'alpha' })]
    // What the editor draws with: the blend and nothing a Layer Info slider moves.
    expect(engineGround(terrain(null), infos, false).layers).toEqual([
      { name: 'r', blend: 'alpha' },
      { name: 'g', blend: 'weight' },
    ])
    const { layers } = engineGround(terrain(null), infos, true)
    expect(layers[0]).toEqual({ name: 'r', blend: 'alpha', minimumWeight: 0 })
    // And what a tyre leaves on it, which the tyre marks read at a wheel's terrain rank.
    expect(layers[1]?.physicalMaterial).toEqual({
      name: 'Grass',
      friction: 0.4,
      restitution: 0.2,
      rubber: 0.1,
      print: 0.3,
    })
  })

  it('reads weights between pixels, summed to 1, the first layer where nothing is painted', () => {
    const ground = engineGround(terrain('w.png'), [], false)
    const read = groundWeightReader(paint, { width: 3, height: 1 }, ground.reading)
    const out = new Float32Array(2)
    read(0, 0, out)
    expect(out[0]).toBeCloseTo(0.75, 2)
    expect(out[1]).toBeCloseTo(0.25, 2)
    read(2, 0, out)
    expect([...out]).toEqual([0, 1])
    // Half way: the mean of the two pixels, summed to 1.
    read(1, 0, out)
    expect(out[0]).toBeCloseTo(0.375 / (0.375 + 0.625), 2)
    groundWeightReader(null, { width: 3, height: 1 }, ground.reading)(1, 0, out)
    expect([...out]).toEqual([1, 0])
  })

  it('keeps an alpha layer as painted and settles the others without it', () => {
    const infos = [info('g', { blend: 'alpha' })]
    const ground = engineGround(terrain('w.png'), infos, false)
    const read = groundWeightReader(paint, { width: 3, height: 1 }, ground.reading)
    const out = new Float32Array(2)
    // The left pixel: red 191, green (alpha) 64. Red alone is the weight layer: 1; green stays.
    read(0, 0, out)
    expect(out[0]).toBeCloseTo(1, 5)
    expect(out[1]).toBeCloseTo(64 / 255, 5)
    // Nothing painted in a weight layer: the first of them takes all.
    const none = { width: 1, height: 1, pixels: new Uint8ClampedArray([0, 255, 0, 0]) }
    groundWeightReader(none, { width: 3, height: 1 }, ground.reading)(1, 0, out)
    expect(out[0]).toBe(1)
    expect(out[1]).toBeCloseTo(1, 5)
    // And the document reads the same.
    const at = weightsAt(terrain('w.png'), paint, infos, 0, 5)
    expect(at[1]?.weight).toBeCloseTo(64 / 255, 5)
  })

  it('takes a mask by its word alone: never drawn, never the ground, read as painted', () => {
    // Its drawn fields kept in the scene, sent to nothing while it is a mask.
    const mown = info('g', {
      mask: true,
      blend: 'height',
      physicalMaterial: 'Grass',
      minimumWeight: 0.1,
      hardness: 1,
    })
    const infos = [info('r', { physicalMaterial: 'Gravel' }), mown]
    for (const physics of [false, true])
      expect(engineGround(terrain('w.png'), infos, physics).layers[1]).toEqual({
        name: 'g',
        mask: true,
      })
    // Out of the sum: red alone is drawn, 1 wherever it is; the mask keeps its painted weight.
    const at = weightsAt(terrain('w.png'), paint, infos, 0, 5)
    expect(at[0]?.weight).toBeCloseTo(1, 5)
    expect(at[1]?.weight).toBeCloseTo(64 / 255, 5)
    const read = groundWeightReader(
      paint,
      { width: 3, height: 1 },
      engineGround(terrain('w.png'), infos, false).reading,
    )
    const out = new Float32Array(2)
    read(2, 0, out)
    expect([out[0], out[1]]).toEqual([1, 1])
    // Painted all over the east, it still dominates nothing, and softens nothing.
    expect(dominantLayer(terrain('w.png'), paint, infos, SAMPLES, 10, 5)?.channel).toBe('r')
    expect(softnessReader(terrain('w.png'), paint, infos)(10, 5)).toBe(1)
  })
})
