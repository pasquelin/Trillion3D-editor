import { describe, expect, it } from 'vitest'
import schemaText from '../../../public/engine/schema.json?raw'
import {
  ancestorsOf,
  expertHlod,
  hlodRefusal,
  objectSettingsOf,
  renameGrid,
  renameLayer,
  withGrids,
  withLayers,
  withObjectSettings,
  type Options,
  type HlodLayer,
  parentChoices,
} from './hlodModel'
import { OptionsInput } from './options'

const MERGED = {
  builder: 'merge',
  lodSelection: 'lowest',
  mergeMaterials: true,
  textureSizing: 'drawDistance',
  allowDoubleSided: false,
  maps: { normal: true, roughness: true, metallic: true, specular: true, emissive: true },
}

const EXPERT: Options = {
  hlod: {
    layers: [
      { name: 'hlod0', builder: 'instanced', parent: 'hlod1' },
      { name: 'hlod1', builder: 'merge' },
    ],
    assign: [{ match: { node: 'Tree' }, layer: 'hlod1' }],
    default: 'hlod0',
  },
  partitionGrids: [{}, { name: 'Far', hlodLayers: ['hlod0', 'hlod1'] }],
  objectSettings: { objects: [{ match: 'Tower', runtimeGrid: 'far', spatiallyLoaded: false }] },
}

describe('the simple form', () => {
  it('stands for the chain the compiler writes it out as (hlod/options/simple.rs)', () => {
    const assign = [{ match: { node: 'Tree' }, layer: 'hlod2' }]
    expect(expertHlod({ levels: 3, assign })).toEqual({
      layers: [
        { name: 'hlod0', builder: 'instanced', parent: 'hlod1', cellSize: 256, loadingRange: 512 },
        { name: 'hlod1', ...MERGED, parent: 'hlod2', cellSize: 512, loadingRange: 1024 },
        { name: 'hlod2', ...MERGED, cellSize: 1024, loadingRange: 2048 },
      ],
      default: 'hlod0',
      assign,
    })
  })

  it.each([0, 2.5, 1000, '3'])('is refused with %j levels, in the compiler’s words', levels => {
    expect(hlodRefusal({ levels })).toBe(
      `hlod: levels must be a whole number from 1 to 256, got ${levels}`,
    )
  })

  it('holds the bounds of levels the engine’s schema gives', () => {
    const levels = JSON.parse(schemaText).compiler.properties.hlod.properties.levels
    expect(hlodRefusal({ levels: levels.minimum })).toBeNull()
    expect(hlodRefusal({ levels: levels.maximum })).toBeNull()
    expect(hlodRefusal({ levels: levels.minimum - 1 })).not.toBeNull()
    expect(hlodRefusal({ levels: levels.maximum + 1 })).not.toBeNull()
  })

  it('is refused at an action’s door, a field it does not have or a default it cannot take', () => {
    const refused = (hlod: unknown) => OptionsInput.safeParse({ hlod }).error?.issues[0]?.message
    expect(refused({ levels: 0 })).toBe('hlod: levels must be a whole number from 1 to 256, got 0')
    expect(refused({ levels: 2, size: 2 })).toBe(
      'hlod: the simple form has no field size: levels, default, assign',
    )
    expect(refused({ default: 'hlod0' })).toBe('hlod: default must be none or left out, got hlod0')
    expect(refused({ levels: 2, default: 'none', assign: [] })).toBeUndefined()
  })

  it('is refused beside layers, a level count set to null counting as none', () => {
    const layers = [{ name: 'hlod0', builder: 'instanced' }]
    expect(hlodRefusal({ levels: 2, layers })).toBe(
      'hlod: levels belongs to the simple form; with layers, set each layer instead',
    )
    expect(hlodRefusal({ levels: null, layers })).toBeNull()
    expect(hlodRefusal({ levels: null, default: null })).toBeNull()
  })
})

describe("an object's own settings", () => {
  it('put it in a layer by a rule on its exact name, first so it wins', () => {
    const next = withObjectSettings(EXPERT, { node: 'Rock' }, { hlodLayer: 'hlod1' })
    expect(next.hlod).toMatchObject({
      assign: [
        { match: { node: 'Rock' }, layer: 'hlod1' },
        { match: { node: 'Tree' }, layer: 'hlod1' },
      ],
    })
  })

  it('keep a simple HLOD simple to name one of its layers, the compiler reading its rules', () => {
    const next = withObjectSettings(
      { hlod: { levels: 2 } },
      { node: 'Rock' },
      {
        hlodLayer: 'hlod1',
      },
    )
    expect(next.hlod).toEqual({ levels: 2, assign: [{ match: { node: 'Rock' }, layer: 'hlod1' }] })
  })

  it('refuse a layer when the model builds no HLOD', () => {
    expect(() => withObjectSettings({}, { node: 'Rock' }, { hlodLayer: 'hlod0' })).toThrow(
      /No HLOD/,
    )
  })

  it('drop a rule left with no setting, and the option once it holds none', () => {
    const next = withObjectSettings(
      EXPERT,
      { node: 'Tower' },
      {
        runtimeGrid: null,
        spatiallyLoaded: null,
      },
    )
    expect(next).not.toHaveProperty('objectSettings')
  })

  it('keep exclusion and standing as itself as object rules, whatever the source format', () => {
    const next = withObjectSettings(
      EXPERT,
      { node: 'Lamp' },
      {
        includeInHlod: false,
        keepAsInstance: true,
      },
    )
    expect(next.objectSettings).toMatchObject({
      objects: [{ match: { node: 'Lamp' }, hlodInclude: false, hlodInstance: true }, {}],
    })
    const back = withObjectSettings(
      next,
      { node: 'Lamp' },
      {
        includeInHlod: null,
        keepAsInstance: null,
      },
    )
    expect(back.objectSettings).toEqual(EXPERT.objectSettings)
  })

  it('name an unnamed node, or one of two namesakes, by its rank alone', () => {
    const next = withObjectSettings(
      EXPERT,
      { index: 7 },
      {
        hlodLayer: 'hlod1',
        includeInHlod: false,
      },
    )
    expect(next.hlod).toMatchObject({ assign: [{ match: { index: 7 }, layer: 'hlod1' }, {}] })
    expect(next.objectSettings).toMatchObject({
      objects: [{ match: { index: 7 }, hlodInclude: false }, {}],
    })
    expect(objectSettingsOf(next, { index: 7 })).toMatchObject({
      hlodLayer: 'hlod1',
      includeInHlod: false,
    })
    expect(objectSettingsOf(next, { index: 8 })).toMatchObject({
      hlodLayer: null,
      includeInHlod: null,
    })
  })

  it('read back as they were written', () => {
    const next = withObjectSettings(
      EXPERT,
      { node: 'Rock' },
      {
        hlodLayer: 'hlod0',
        drawDistance: { max: 400 },
        farField: true,
        includeInHlod: false,
      },
    )
    expect(objectSettingsOf(next, { node: 'Rock' })).toEqual({
      hlodLayer: 'hlod0',
      includeInHlod: false,
      keepAsInstance: null,
      spatiallyLoaded: null,
      runtimeGrid: null,
      drawDistance: { max: 400 },
      farField: true,
    })
  })
})

describe('the layers', () => {
  it('let go of a layer removed wherever it was named', () => {
    const next = withLayers(EXPERT, [{ name: 'hlod0', builder: 'instanced', parent: 'hlod1' }])
    expect(next.hlod).toEqual({
      layers: [{ name: 'hlod0', builder: 'instanced' }],
      default: 'hlod0',
    })
    expect(next.partitionGrids).toEqual([{}, { name: 'Far', hlodLayers: ['hlod0'] }])
  })

  it('follow a rename into parents, rules, the default and the grids', () => {
    const next = renameLayer(EXPERT, 'hlod1', 'Far')
    expect(next.hlod).toMatchObject({
      layers: [{ name: 'hlod0', parent: 'Far' }, { name: 'Far' }],
      assign: [{ layer: 'Far' }],
    })
    expect(next.partitionGrids).toEqual([{}, { name: 'Far', hlodLayers: ['hlod0', 'Far'] }])
  })
})

describe('the grids', () => {
  it('replace the one partitionGrid, an object let go of a grid no longer listed', () => {
    const next = withGrids({ ...EXPERT, partitionGrid: { cellSize: 64 } }, [{ cellSize: 64 }])
    expect(next.partitionGrid).toBeUndefined()
    expect(next.partitionGrids).toEqual([{ cellSize: 64 }])
    expect(next.objectSettings).toEqual({ objects: [{ match: 'Tower', spatiallyLoaded: false }] })
  })

  it('take the objects along on a rename, whatever their case', () => {
    const next = renameGrid(EXPERT, 'FAR', 'Towers')
    expect(next.partitionGrids).toEqual([{}, { name: 'Towers', hlodLayers: ['hlod0', 'hlod1'] }])
    expect(next.objectSettings).toEqual({
      objects: [{ match: 'Tower', runtimeGrid: 'Towers', spatiallyLoaded: false }],
    })
  })
})

describe('the layers above a layer', () => {
  const chain: HlodLayer[] = [{ name: 'a', parent: 'b' }, { name: 'b', parent: 'c' }, { name: 'c' }]

  it('climb the chain, nearest first', () => {
    expect(ancestorsOf(chain, 'a')).toEqual(['b', 'c'])
    expect(ancestorsOf(chain, 'c')).toEqual([])
  })

  it('end where a loop comes back', () => {
    const loop: HlodLayer[] = [
      { name: 'a', parent: 'b' },
      { name: 'b', parent: 'a' },
    ]

    expect(ancestorsOf(loop, 'a')).toEqual(['b', 'a'])
  })
})

describe('what a layer may name as parent', () => {
  const chain: HlodLayer[] = [{ name: 'a', parent: 'b' }, { name: 'b', parent: 'c' }, { name: 'c' }]

  it('is neither itself nor what stands under it', () => {
    expect(parentChoices(chain, 'b', 'c')).toEqual(['c'])
    expect(parentChoices(chain, 'c', '')).toEqual([])
    expect(parentChoices(chain, 'a', 'b')).toEqual(['b', 'c'])
  })

  it('keeps its current one in a stored loop, from where it is repaired', () => {
    const loop: HlodLayer[] = [
      { name: 'a', parent: 'b' },
      { name: 'b', parent: 'a' },
    ]

    expect(parentChoices(loop, 'a', 'b')).toEqual(['b'])
  })
})
