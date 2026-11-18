import { describe, expect, it } from 'vitest'
import schemaText from '../../../public/engine/schema.json?raw'
import type { JsonValue } from '@/model/level'
import {
  ancestorsOf,
  expertHlod,
  hlodRefusal,
  loopsBack,
  NO_SETTINGS,
  mergedMaterials,
  objectRulesOf,
  objectSettingsOf,
  othersMaySet,
  renameGrid,
  renameLayer,
  withGrids,
  withLayers,
  withObjectSettings,
  writtenDistance,
  type HlodLayer,
  type ObjectKey,
  type ObjectSettings,
  type Options,
  type SettingFields,
} from './hlodModel'
import { currentNames } from '@shared/legacyNames'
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

  // The registry reads an agent's input by its schema: the compiler's options by its names now.
  it('is read at an action’s door under the compiler’s names now', () => {
    const old = { meshBuild: { allowAssemblies: true } }
    const now = { meshBuild: { allowMeshAssemblies: true } }
    expect(currentNames(OptionsInput, old)).toEqual(now)
    expect(currentNames(OptionsInput.optional(), old)).toEqual(now)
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

  it('leave rules of a form they do not read as they are, through an edit or a rename', () => {
    const asObject = { hlod: { levels: 2, assign: { match: 'Tree', layer: 'hlod1' } } }
    const asNames = { ...EXPERT, hlod: { ...expertHlod(EXPERT.hlod), assign: ['Tree'] } }

    expect(withLayers(asObject, [{ name: 'hlod0' }]).hlod).toMatchObject({
      assign: { match: 'Tree', layer: 'hlod1' },
    })
    expect(renameLayer(asNames, 'hlod1', 'Far').hlod).toMatchObject({ assign: ['Tree'] })
  })
})

describe('the grids', () => {
  it('refuse grids while loading by zones is off, but turn it back on with none', () => {
    expect(() => withGrids({ partitionGrid: false }, [{ loadingRange: 300 }])).toThrow()
    expect(withGrids({ partitionGrid: false }, [])).toEqual({})
    // The default grid it brings back is one a rule may name.
    const named = { objectSettings: { objects: [{ match: 'A', runtimeGrid: 'MainPartition' }] } }
    expect(withGrids({ partitionGrid: false, ...named }, []).objectSettings).toEqual(
      named.objectSettings,
    )
  })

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

  it('rename the default grid, unwritten, writing it down with its name, rules following', () => {
    const rules = { objectSettings: { objects: [{ match: 'Rock', runtimeGrid: 'MainPartition' }] } }
    const next = renameGrid(rules, 'MainPartition', 'Base')

    expect(next.partitionGrids).toEqual([{ name: 'Base' }])
    expect(next.objectSettings).toEqual({ objects: [{ match: 'Rock', runtimeGrid: 'Base' }] })
  })

  it('leave rules of a form they do not read as they are, and refuse to write over them', () => {
    const odd = { objectSettings: { runtimeGrid: 'Far', objects: { Rock: true } } }
    const oddEntry = { objectSettings: { objects: ['oops', { match: 'A', runtimeGrid: 'Far' }] } }

    expect(withGrids(odd, [{}]).objectSettings).toEqual(odd.objectSettings)
    expect(withGrids(oddEntry, [{}]).objectSettings).toEqual(oddEntry.objectSettings)
    expect(() => withObjectSettings(odd, { node: 'Tree' }, { farField: true })).toThrow()
  })

  it('refuse to write over a setting that is no record, or HLOD rules that are no list', () => {
    const notRecord = { objectSettings: 'Far' }
    const oddAssign = { hlod: { layers: [{ name: 'hlod0' }], assign: { Tree: 'hlod0' } } }

    expect(() => withObjectSettings(notRecord, { node: 'Tree' }, { farField: true })).toThrow(
      /objectSettings is not a list of rules/,
    )
    expect(() => withObjectSettings(oddAssign, { node: 'Tree' }, { hlodLayer: 'hlod0' })).toThrow(
      /hlod\.assign is not a list of rules/,
    )
  })

  it('keep the other end of the draw distance the object draws at, whichever rule gives it', () => {
    const tree = { node: 'Tree' }
    const under = { settings: { ...NO_SETTINGS, drawDistance: { min: 10, max: 200 } } }
    const besides = { ...under, over: NO_SETTINGS }
    const typed = withObjectSettings({}, tree, { drawDistance: { max: 100 } }, besides)
    const ownRule = { objectSettings: { objects: [{ match: 'Tree', drawDistance: { min: 5 } }] } }
    const own = withObjectSettings(ownRule, tree, { drawDistance: { max: 100 } }, besides)
    const shadowed = withObjectSettings(
      ownRule,
      tree,
      { drawDistance: { max: 100 } },
      {
        ...under,
        over: { ...NO_SETTINGS, drawDistance: { min: 20, max: 300 } },
      },
    )

    expect(objectSettingsOf(typed, tree).drawDistance).toEqual({ min: 10, max: 100 })
    expect(objectSettingsOf(own, tree).drawDistance).toEqual({ min: 5, max: 100 })
    expect(objectSettingsOf(shadowed, tree).drawDistance).toEqual({ min: 20, max: 100 })
  })

  it('refuse to write over a draw distance of a form the compiler does not read', () => {
    const odd = { objectSettings: { objects: [{ match: 'Tree', drawDistance: 300 }] } }

    expect(() => withObjectSettings(odd, { node: 'Tree' }, { drawDistance: { min: 20 } })).toThrow(
      /drawDistance is not min and max metres/,
    )
    expect(
      objectSettingsOf(withObjectSettings(odd, { node: 'Tree' }, { farField: true }), {
        node: 'Tree',
      }).farField,
    ).toBe(true)
    // Taken away or set whole, nothing it reads is lost.
    const cleared = withObjectSettings(odd, { node: 'Tree' }, { drawDistance: null })
    expect(cleared.objectSettings).toBeUndefined()
  })

  it('read and keep a distance tested per instance, or with an end left null', () => {
    const tree = { node: 'Tree' }
    const rule = (drawDistance: JsonValue) => ({
      objectSettings: { objects: [{ match: 'Tree', drawDistance }] },
    })
    const typed = (options: Options) =>
      objectSettingsOf(withObjectSettings(options, tree, { drawDistance: { min: 5 } }), tree)

    expect(typed(rule({ max: 50, perInstance: true })).drawDistance).toEqual({
      min: 5,
      max: 50,
      perInstance: true,
    })
    expect(objectSettingsOf(rule({ min: null, max: 50 }), tree).drawDistance).toEqual({ max: 50 })
    expect(typed(rule({ min: null, max: 50 })).drawDistance).toEqual({ min: 5, max: 50 })
  })

  it('write the same distance over any other, both ends given, however it is tested', () => {
    const under = (drawDistance: ObjectSettings['drawDistance']) => ({
      settings: { ...NO_SETTINGS, drawDistance },
      over: NO_SETTINGS,
    })
    const both = { min: 5, max: 50 }

    expect(writtenDistance(NO_SETTINGS, both, under(false))).toEqual(both)
    expect(writtenDistance(NO_SETTINGS, both, under({ max: 100 }))).toEqual(both)
    expect(writtenDistance(NO_SETTINGS, both, under({ max: 100, perInstance: true }))).toEqual({
      ...both,
      perInstance: true,
    })
  })

  it('tell, with no listing, whether a rule besides the object’s own may set a field of it', () => {
    const rules = (...objects: JsonValue[]) => ({ objectSettings: { objects } })
    const tree = { node: 'Tree' }
    const may = (options: Options, key: ObjectKey = tree) => othersMaySet(options, key, 'farField')

    expect(may(rules({ match: 'Tree', farField: true }))).toBe(false)
    expect(may(rules({ match: 'Tree' }, { match: 'Rock', farField: true }))).toBe(false)
    expect(may(rules({ match: { index: 3 }, farField: true }))).toBe(true)
    expect(may(rules({ match: { node: { regex: '^T' } }, farField: true }))).toBe(true)
    expect(may(rules({ match: { node: { regex: '^T' } }, hlodInclude: false }))).toBe(false)
    expect(may(rules({ match: { index: 2 }, farField: true }), { index: 3 })).toBe(false)
  })

  it('take no distance from one the compiler does not read, nor let it shadow their own', () => {
    const rules = objectRulesOf({
      objects: [
        { match: { node: { regex: '^Tree' } }, drawDistance: { min: '5' } },
        { match: 'Tree', drawDistance: { min: 10, max: 100 } },
      ],
    })

    expect(rules.inherited({ index: 0, name: 'Tree' }, { node: 'Tree' }).over.drawDistance).toBe(
      null,
    )
  })

  it('take the setting for every object along too, as a rule matching all', () => {
    const every = { ...EXPERT, objectSettings: { runtimeGrid: 'Far' } }

    expect(renameGrid(every, 'Far', 'Towers').objectSettings).toEqual({ runtimeGrid: 'Towers' })
    expect(withGrids(every, [{}]).objectSettings).toBeUndefined()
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

    expect(ancestorsOf(loop, 'a')).toEqual(['b'])
    expect(loopsBack(loop, 'a')).toBe(true)
    expect(loopsBack(chain, 'a')).toBe(false)
  })
})

describe('the rules of a model’s objects', () => {
  it('read a pattern as the compiler does, and doubt only what no rule before settles', () => {
    const rules = objectRulesOf({
      objects: [
        { match: { node: 'Rock' }, runtimeGrid: 'Near', spatiallyLoaded: true },
        { match: { node: { regex: '(?i)^tree' } }, runtimeGrid: 'Far' },
        { match: { node: { regex: '(?<=x' } }, runtimeGrid: 'Far' },
        { match: { mesh: 'Bush' }, runtimeGrid: 'Far' },
      ],
    })
    const LOADING: SettingFields = ['spatiallyLoaded', 'runtimeGrid']

    // An inline flag, as Rust writes it, folds the case here too.
    expect(rules.of({ index: 1, name: 'TREE' }, LOADING).settings.runtimeGrid).toBe('Far')
    // A source this page cannot read, or a mesh, may name a wall: unsure.
    expect(rules.of({ index: 2, name: 'Wall' }, LOADING).unsure).toBe(true)
    // The rock's own rule settles both: the rules that may name it change nothing.
    expect(rules.of({ index: 0, name: 'Rock' }, LOADING).unsure).toBe(false)
  })

  it('name an object by its mesh, its materials and its extras, as the node list gives them', () => {
    const rules = objectRulesOf({
      objects: [
        { match: { mesh: 'Bush' }, runtimeGrid: 'Bushes' },
        { match: { material: { regex: '^Glass' } }, runtimeGrid: 'Glass' },
        { match: { extras: { kind: 'tree', tag: { regex: 'tall' } } }, runtimeGrid: 'Trees' },
      ],
    })
    const LOADING: SettingFields = ['runtimeGrid']
    const listed = (fields: object) => ({
      index: 0,
      name: 'Thing',
      meshName: null,
      materials: [],
      extras: null,
      ...fields,
    })
    expect(rules.of(listed({ meshName: 'Bush' }), LOADING).settings.runtimeGrid).toBe('Bushes')
    expect(rules.of(listed({ materials: ['Wood', 'Glass 2'] }), LOADING).settings.runtimeGrid).toBe(
      'Glass',
    )
    const tree = listed({ extras: { kind: 'tree', tag: 'a tall one' } })
    expect(rules.of(tree, LOADING).settings.runtimeGrid).toBe('Trees')
    // A pattern the compiler refuses: the rule may name anything.
    const refused = objectRulesOf({
      objects: [{ match: { extras: { kind: { regex: 'tree', flags: 'x' } } }, runtimeGrid: 'Far' }],
    })
    expect(refused.of(listed({ extras: { kind: 5 } }), LOADING).unsure).toBe(true)
    // Listed and named by nothing: settled, not doubted.
    const plain = rules.of(listed({ meshName: 'Rock', extras: { kind: 'rock' } }), LOADING)
    expect(plain.settings.runtimeGrid).toBeNull()
    expect(plain.unsure).toBe(false)
  })

  it('doubt a rule the compiler would refuse, and keep a hand’s order of rules', () => {
    const refused: JsonValue[] = [
      { match: { node: { regex: 'Tree', flags: 'x' } }, runtimeGrid: 'Far' },
      { match: { node: { regex: '^Tree\\z' } }, runtimeGrid: 'Far' },
      { match: { nodes: 'Tree' }, runtimeGrid: 'Far' },
      { match: { index: '0' }, runtimeGrid: 'Far' },
      { match: { index: 1.5 }, runtimeGrid: 'Far' },
      { runtimeGrid: 'Far' },
      { match: { node: { regex: 'Tree', flags: 1 } }, runtimeGrid: 'Far' },
      { match: { node: { regex: '^Tree(?!_LOD)' } }, runtimeGrid: 'Far' },
    ]
    for (const rule of refused)
      expect(objectRulesOf({ objects: [rule] }).of({ index: 0, name: 'Tree' }).unsure).toBe(true)

    // A rule before the tree's own wins over it, as the compiler reads them in order.
    const ordered = objectRulesOf({
      objects: [
        { match: { node: { regex: '^Tree' } }, spatiallyLoaded: false },
        { match: 'Tree1', spatiallyLoaded: true },
      ],
    })
    expect(ordered.of({ index: 0, name: 'Tree1' }).settings.spatiallyLoaded).toBe(false)
    expect(
      ordered.inherited({ index: 0, name: 'Tree1' }, { node: 'Tree1' }).over.spatiallyLoaded,
    ).toBe(false)
  })

  it('say what lies under an object’s own rule is unsure when a rule after it may name it', () => {
    const after = objectRulesOf({
      objects: [
        { match: 'Tree', farField: true },
        { match: { mesh: 'Leaves' }, farField: false },
      ],
    })

    expect(after.inherited({ index: 0, name: 'Tree' }, { node: 'Tree' }).unsure).toBe(true)
    expect(after.of({ index: 0, name: 'Tree' }).unsure).toBe(false)
  })

  it('take an object out of a simple form the compiler refuses, and say why none goes in', () => {
    const refused: Options = {
      hlod: { levels: 0, assign: [{ match: { node: 'A' }, layer: 'hlod1' }] },
    }

    expect(objectSettingsOf(refused, { node: 'A' }).hlodLayer).toBe('hlod1')
    expect(withObjectSettings(refused, { node: 'A' }, { hlodLayer: null }).hlod).toEqual({
      levels: 0,
    })
    expect(() => withObjectSettings(refused, { node: 'A' }, { hlodLayer: 'hlod0' })).toThrow(
      /levels must be a whole number/,
    )
    const mixed: Options = { hlod: { layers: [{ name: 'hlod0' }], levels: 4 } }
    expect(() => withObjectSettings(mixed, { node: 'A' }, { hlodLayer: 'hlod0' })).toThrow(
      /levels belongs to the simple form/,
    )
  })

  it('keep the rules of a simple form the compiler refuses through a change of layers', () => {
    const refused: Options = { hlod: { levels: 300, assign: [{ match: 'A', layer: 'hlod0' }] } }

    expect(withLayers(refused, [{ name: 'hlod0' }]).hlod).toEqual({
      layers: [{ name: 'hlod0' }],
      assign: [{ match: 'A', layer: 'hlod0' }],
    })
    // Its default, refused, names no layer of the new list.
    expect(withLayers({ hlod: { default: 'hlod0' } }, [{ name: 'hlod0' }]).hlod).toEqual({
      layers: [{ name: 'hlod0' }],
    })
  })

  it("read a node's own extras as the third source, after the rules and the scene", () => {
    const rules = objectRulesOf({
      farField: true,
      objects: [{ match: { node: 'Rock' }, runtimeGrid: 'Rocks' }],
    })
    const rock = (extras: unknown) => ({ index: 0, name: 'Rock', extras })
    const flat = rules.of(
      rock({ runtimeGrid: 'Own', spatiallyLoaded: false, farField: false, hlod: 'x' }),
    )
    // The rule wins for the grid, the scene for the far field; only what neither names comes from
    // the node: its streaming. Its HLOD mark is no setting here.
    expect(flat.settings.runtimeGrid).toBe('Rocks')
    expect(flat.settings.farField).toBe(true)
    expect(flat.settings.spatiallyLoaded).toBe(false)
    expect(flat.settings.hlodLayer).toBeNull()
    const bare = rules.of({
      index: 1,
      name: 'Tree',
      extras: { hlodInclude: false, hlodInstance: true },
    })
    expect(bare.settings.includeInHlod).toBe(false)
    expect(bare.settings.keepAsInstance).toBe(true)
    // A listing that gives no extras sets nothing.
    expect(rules.of({ index: 2, name: 'Bush' }).settings.includeInHlod).toBeNull()
    expect(
      rules.inherited(rock({ runtimeGrid: 'Own' }), { node: 'Rock' }).settings.runtimeGrid,
    ).toBe('Own')
  })

  it('layers a job’s materials, defaults then scene then graphs, entry by entry', () => {
    expect(
      mergedMaterials(
        { Rust: { responsive: true, sky: false }, Sand: { sky: true } },
        { Rust: { sky: true } },
        { Rust: { graph: { domain: 'surface' } } },
      ),
    ).toEqual({
      Rust: { responsive: true, sky: true, graph: { domain: 'surface' } },
      Sand: { sky: true },
    })
    expect(mergedMaterials(undefined, undefined)).toBeUndefined()
  })
})
