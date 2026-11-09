import type { ModelSourceFacts } from './modelSource'
import type { SceneMaterial } from 'trillion3d'
import { describe, expect, it } from 'vitest'
import { joinModelInfo, modelFactsOf } from './modelInfo'

const metadata = {
  sourceTriangles: 40,
  selectedTriangles: 30,
  primitives: [
    {
      pages: [
        { level: 0, geometry: { vertexCount: 24 } },
        // A level of detail: the same surface again, coarser.
        { level: 1, geometry: { vertexCount: 8 } },
      ],
    },
    { pages: [{ geometry: { vertexCount: 6 } }] },
  ],
  texturePreviews: [
    { texture: 0, image: 0, width: 64, height: 32 },
    // The same picture, held in a second atlas.
    { texture: 0, image: 0, width: 64, height: 32 },
    { texture: 1, image: 2, width: 16, height: 16 },
  ],
}
const LOOK: Omit<SceneMaterial, 'id' | 'name' | 'metalness' | 'roughness'> = {
  baseColor: [1, 1, 1],
  opacity: 1,
  emissive: [0, 0, 0],
  alphaMode: 'opaque',
  alphaCutoff: 0.5,
  tiling: [1, 1],
  side: 'front',
}
const wood: SceneMaterial = { ...LOOK, id: '0', name: 'Wood', metalness: 0, roughness: 0.8 }
const steel: SceneMaterial = { ...LOOK, id: '1', name: 'Steel', metalness: 1, roughness: 0.3 }

describe('what a model is made of', () => {
  it('counts the surface once, and every primitive as one draw', () => {
    const facts = modelFactsOf(metadata, [wood])

    expect(facts.triangles).toBe(40)
    expect(facts.vertices).toBe(30)
    expect(facts.draws).toBe(2)
  })

  it('counts the bones of its largest skin, and none where nothing deforms', () => {
    const skinned = {
      ...metadata,
      primitives: [
        { pages: [], deformation: { joints: Array<number>(8).fill(0) } },
        { pages: [], deformation: { joints: Array<number>(188).fill(0) } },
        { pages: [], deformation: null },
      ],
    }

    expect(modelFactsOf(skinned, []).bones).toBe(47)
    expect(modelFactsOf(metadata, []).bones).toBe(0)
  })

  it('counts a picture once, whatever atlases hold it', () => {
    const facts = modelFactsOf(metadata, [])

    expect(facts.textures).toEqual([
      { image: 0, width: 64, height: 32 },
      { image: 2, width: 16, height: 16 },
    ])
    expect(facts.imageBytes).toBe(Math.round(((64 * 32 + 16 * 16) * 4) / 3))
  })

  it('counts only what its own parts wear, not another model of the same world', () => {
    const facts = modelFactsOf(
      { sourceTriangles: 0, selectedTriangles: 0, primitives: [{ material: 1, pages: [] }] },
      [wood, steel],
    )

    expect(facts.materials).toEqual([steel])
  })

  it('says nothing but zeros of a model with no account of itself', () => {
    expect(modelFactsOf(undefined, [])).toEqual({
      bones: 0,
      triangles: 0,
      vertices: 0,
      draws: 0,
      imageBytes: 0,
      materials: [],
      textures: [],
    })
  })
})

describe('the same, with what its source file names', () => {
  const facts = modelFactsOf(metadata, [wood, steel])
  const picture = { bytes: new Uint8Array(1) }
  const source = {
    images: [
      {
        name: 'WoodBase',
        mime: 'image/png',
        picture,
        path: 'Crate.glb#images/0.png',
        refusal: null,
        size: null,
      },
      {
        name: 'Unused',
        mime: 'image/png',
        picture,
        path: 'Crate.glb#images/1.png',
        refusal: null,
        size: null,
      },
      {
        name: 'WoodNormal',
        mime: 'image/png',
        picture,
        path: 'Crate.glb#images/2.png',
        refusal: null,
        size: null,
      },
    ],
    materials: [
      { name: 'Steel', maps: [] },
      {
        name: 'Wood',
        maps: [
          { slot: 'baseColor' as const, image: 0 },
          { slot: 'normal' as const, image: 2 },
        ],
      },
    ],
  }

  it('finds a material by its name, not by its rank', () => {
    const { materials } = joinModelInfo(facts, source)

    expect(materials[0]?.maps).toEqual([
      { slot: 'baseColor', image: 0 },
      { slot: 'normal', image: 2 },
    ])
    expect(materials[1]?.maps).toEqual([])
  })

  it('gives no map to a name said twice, or to one the source does not say', () => {
    const maps = [{ slot: 'baseColor' as const, image: 0 }]
    const twice = joinModelInfo(modelFactsOf(undefined, [wood]), {
      images: [],
      materials: [
        { name: 'Wood', maps },
        { name: 'Wood', maps },
      ],
    })
    const unknown = joinModelInfo(modelFactsOf(undefined, [wood]), {
      images: [],
      materials: [{ name: '#0', maps }],
    })

    expect(twice.materials[0]?.maps).toEqual([])
    expect(unknown.materials[0]?.maps).toEqual([])
  })

  it('names each picture and says what wears it', () => {
    const { images } = joinModelInfo(facts, source)

    expect(images.map(({ source: from, slots }) => [from?.name, slots])).toEqual([
      ['WoodBase', ['baseColor']],
      ['WoodNormal', ['normal']],
    ])
  })

  it('keeps the numbers when the source could not be read', () => {
    const info = joinModelInfo(facts, null)

    expect(info.triangles).toBe(40)
    expect(info.materials[0]?.maps).toEqual([])
    expect(info.images[0]).toMatchObject({ slots: [], source: null, width: 64 })
  })

  it('still knows a material from a source changed since the compile, without its maps', () => {
    const source: ModelSourceFacts = {
      stale: true,
      images: [],
      materials: [{ name: 'Wood', maps: [{ slot: 'baseColor', image: 0 }] }],
    }

    const { materials } = joinModelInfo(modelFactsOf(undefined, [wood]), source)

    expect(materials[0]).toMatchObject({ name: 'Wood', inSource: true, maps: [] })
  })
})
