import { describe, expect, it } from 'vitest'
import type { GrassBladesChanges, TerrainGrassOptions } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { bladesVariety, grassType, grassVariety } from '@/features/foliage/foliageDefaults'
import { NO_INFOS, type LayerInfo } from '@/model/landscape'
import type { ReliefLayer } from '@/model/world'
import { packDeltas } from '@/shared/domain/relief'
import type { AssetSource } from './build'
import type { TerrainFiles } from './terrainFiles'
import { createTerrainSurface } from './terrainSurface'

type Region = { x: number; z: number; width: number; depth: number }

/** The engine's terrain, reduced to the heights and holes written into it. */
type FakeTerrain = {
  samplesX: number
  heights: Float32Array
  holes: Region[]
  material: unknown
  disposed: boolean
  /** Where it was put last (x, z), its stretch (x, z), and how many height writes it took. */
  at: number[]
  stretch: number[]
  writes: number
  /** The layers it was made with, and the weights written into them. */
  layers: { name: string; blend?: string; mask?: boolean; physicalMaterial?: { name: string } }[]
  /** The inputs its ground was last blended with (`blendLayers`), one a layer by its rank. */
  blended?: readonly unknown[]
  weightWrites: { layer: number; region: Region; weights: Float32Array }[]
  /** Tells its listeners a component was loaded or let go. */
  tell(): void
}

/**
 * What the fake engine was handed — its tint pictures' bytes —, whether a make or a graph
 * should fail, and the level its components report.
 */
type Seen = {
  tints: Uint8Array[]
  refuse: boolean
  levels: number
  refuseGraph?: boolean
  /** How many terrains the engine was asked for. */
  asked?: number
  /** Holds every make until it settles. */
  hold?: Promise<void>
  /** Makes the terrain fail to be put in place, after it was made. */
  failPlace?: boolean
  /** The grass the engine was asked to grow (`terrain.grass`), and whether it was let go. */
  grown?: {
    terrain: unknown
    options: TerrainGrassOptions
    disposed: boolean
    changes?: GrassBladesChanges[]
  }[]
}

/** The engine members a terrain reaches, its terrains made when `land` says so. */
function fakeEngine(
  made: FakeTerrain[],
  land: Promise<void> = Promise.resolve(),
  seen: Seen = { tints: [], refuse: false, levels: 0 },
): Engine {
  const node = () => ({
    name: '',
    children: [] as unknown[], // as: an empty list the fake nodes fill
    add(child: unknown) {
      this.children.push(child)
    },
    destroy() {},
  })
  // Every graph call answers a pin: the look's wiring is the engine's to check, in the app.
  const graph = (): unknown => {
    if (seen.refuseGraph) throw new Error('GRAPH_REFUSED')
    return new Proxy({}, { get: (_, key) => (key === 'then' ? undefined : () => ({})) })
  }
  const engine = {
    object: { group: node },
    material: { meshStandard: () => ({ dispose() {} }), graph },
    // Black for the editor's accent the tests tint in, white for every other colour.
    math: {
      color: (hex: string) => (hex === '#000000' ? { r: 0, g: 0, b: 0 } : { r: 1, g: 1, b: 1 }),
    },
    loader: { texture: async (url: string) => ({ url, dispose() {} }) },
    texture: {
      data: (pixels: Uint8Array) => {
        seen.tints.push(pixels)
        return { colorSpace: 'srgb', writeRows() {}, dispose() {} }
      },
    },
    terrain: {
      async grass(_world: unknown, terrain: unknown, options: TerrainGrassOptions) {
        const held = { terrain, options, disposed: false, changes: [] as GrassBladesChanges[] } // as: filled by the changes
        seen.grown?.push(held)
        return {
          dispose() {
            held.disposed = true
          },
          setVariety(_index: number, changes: GrassBladesChanges) {
            held.changes.push(changes)
          },
        }
      },
      async create(
        _world: unknown,
        options: {
          components: [number, number]
          grain: number
          heights: Float32Array
          layers?: FakeTerrain['layers']
        },
      ) {
        await land
        await seen.hold
        if (seen.asked !== undefined) seen.asked++
        if (seen.refuse) throw new Error('INVALID_TERRAIN')
        const samplesX = options.components[0] * options.grain + 1
        const heard: (() => void)[] = []
        const holes: Region[] = []
        const material: unknown = null
        const weightWrites: FakeTerrain['weightWrites'] = []
        const terrain = {
          samplesX,
          heights: Float32Array.from(options.heights),
          holes,
          material,
          disposed: false,
          at: [NaN, NaN],
          stretch: [NaN, NaN],
          writes: 0,
          layers: options.layers ?? [],
          weightWrites,
          blended: undefined as readonly unknown[] | undefined, // as: set by the blend
          blendLayers(_graph: unknown, inputs: readonly unknown[]) {
            terrain.blended = inputs
            return {}
          },
          writeWeights(layer: number, region: Region, weights: Float32Array) {
            terrain.weightWrites.push({ layer, region, weights })
          },
          name: '',
          position: {
            set(x: number, _y: number, z: number) {
              terrain.at = [x, z]
            },
          },
          scale: {
            set(x: number, _y: number, z: number) {
              if (seen.failPlace) throw new Error('PLACE_FAILED')
              terrain.stretch = [x, z]
            },
          },
          grid: { componentsX: options.components[0], componentsZ: options.components[1] },
          hasComponent: () => true,
          // Built when the test says so: -1 until then.
          levelOf: () => seen.levels,
          onStreaming(listener: () => void) {
            heard.push(listener)
            return () => {}
          },
          tell: () => heard.forEach(listener => listener()),
          writeHeights(region: Region, values: ArrayLike<number>) {
            terrain.writes++
            for (let z = 0; z < region.depth; z++)
              for (let x = 0; x < region.width; x++)
                terrain.heights[(region.z + z) * samplesX + region.x + x] =
                  values[z * region.width + x] ?? NaN
          },
          writeHoles(region: Region) {
            terrain.holes.push(region)
          },
          dispose() {
            terrain.disposed = true
          },
        }
        made.push(terrain)
        return terrain
      },
    },
  }
  return engine as unknown as Engine // as: the few members the terrain surface reaches
}

const SIZE = 33
const GRAIN = 8
const values = Float32Array.from(
  { length: SIZE * SIZE },
  (_, at) => 0.3 + 0.2 * Math.sin(at * 0.37),
)
const samples = { width: SIZE, height: SIZE, values }
// as: the reads a built terrain needs
const files = {
  heightmap: () => samples,
  loadHeightmap: async () => samples,
} as unknown as TerrainFiles

/** One edit layer whose sculpt lifts the samples `lift` names, chunk by chunk. */
function terrainWith(lift: (sx: number, sz: number) => number): ReliefLayer {
  const chunks = []
  const count = Math.ceil((SIZE - 1) / GRAIN)
  for (let row = 0; row < count; row++)
    for (let column = 0; column < count; column++) {
      const deltas = new Float32Array((GRAIN + 1) * (GRAIN + 1))
      for (let z = 0; z <= GRAIN; z++)
        for (let x = 0; x <= GRAIN; x++)
          deltas[z * (GRAIN + 1) + x] = lift(column * GRAIN + x, row * GRAIN + z)
      const payload = packDeltas(deltas)
      if (payload) chunks.push({ column, row, payload })
    }
  return {
    kind: 'relief',
    id: 't',
    name: 'Hills',
    enabled: true,
    locked: { sculpt: false, placement: false },
    heightmap: { assetId: 'Terrain/height.exr' },
    origin: { x: -16, z: -16 },
    size: { x: 32, z: 32 },
    elevation: { min: -5, max: 20 },
    grain: GRAIN,
    edits: [{ id: 'e', name: 'Edit', enabled: true, locked: false, alpha: 1, sculpt: { chunks } }],
    groundMaterials: [],
    groundWeights: null,
  }
}

function surfaceOver(
  engine: Engine,
  // as: a terrain with no ground material reads no file
  assets: AssetSource = {} as AssetSource,
  editor = false,
  warn: (text: string) => void = () => {},
  terrainFiles: TerrainFiles = files,
) {
  // as: a fake group stands for the engine node the terrains hang under
  return createTerrainSurface(engine.object.group() as never, {
    engine,
    world: { invalidate() {} } as never, // as: the fake engine makes its terrains without a world
    assets,
    files: terrainFiles,
    editor,
    accent: '#000000',
    onChange() {},
    warn,
  })
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0))

/** Lifted around a chunk corner and along a border, so the stroke crosses chunks. */
const hill = (sx: number, sz: number) => Math.max(0, 0.1 - 0.01 * Math.hypot(sx - 16.5, sz - 15))

describe('a terrain on the engine’s', () => {
  it('holds after a stroke the heights a terrain made afresh holds, padding included', async () => {
    const patched: FakeTerrain[] = []
    const surface = surfaceOver(fakeEngine(patched))
    surface.sync([terrainWith(() => 0)], NO_INFOS)
    await settle()
    surface.sync([terrainWith(hill)], NO_INFOS)

    const built: FakeTerrain[] = []
    surfaceOver(fakeEngine(built)).sync([terrainWith(hill)], NO_INFOS)
    await settle()

    expect(patched).toHaveLength(1)
    expect([...(patched[0]?.heights ?? [])]).toEqual([...(built[0]?.heights ?? [])])
    // 33 samples are one component of 32 quads: no padding, no hole.
    expect(built[0]?.holes).toEqual([])
  })

  it('writes a stroke that landed while it was made once it is in', async () => {
    let landed = () => {}
    const made: FakeTerrain[] = []
    const surface = surfaceOver(fakeEngine(made, new Promise(resolve => (landed = resolve))))
    surface.sync([terrainWith(() => 0)], NO_INFOS)
    surface.sync([terrainWith(hill)], NO_INFOS)
    landed()
    await settle()

    const built: FakeTerrain[] = []
    const afresh = surfaceOver(fakeEngine(built))
    afresh.sync([terrainWith(hill)], NO_INFOS)
    await settle()
    expect([...(made[0]?.heights ?? [])]).toEqual([...(built[0]?.heights ?? [])])
    // A ray marches within the heights the stroke reached.
    expect(surface.surface('t')?.range).toEqual(afresh.surface('t')?.range)
  })

  it('lets a terrain made too late go, and its own with it when the layer goes', async () => {
    let landed = () => {}
    const made: FakeTerrain[] = []
    const surface = surfaceOver(fakeEngine(made, new Promise(resolve => (landed = resolve))))
    surface.sync([terrainWith(() => 0)], NO_INFOS)
    surface.sync([], NO_INFOS)
    landed()
    await settle()
    expect(made.map(one => one.disposed)).toEqual([true])
  })
})

describe('a terrain the engine is slow or refuses to make', () => {
  it('asks again at the next change after a refusal, a stroke included', async () => {
    const made: FakeTerrain[] = []
    const seen: Seen = { tints: [], refuse: true, levels: 0 }
    const surface = surfaceOver(fakeEngine(made, Promise.resolve(), seen))
    surface.sync([terrainWith(() => 0)], NO_INFOS)
    await settle()
    expect(made).toHaveLength(0)
    seen.refuse = false
    surface.sync([terrainWith(hill)], NO_INFOS)
    await settle()
    expect(made).toHaveLength(1)
  })

  it('says a refusal once, however many strokes ask again', async () => {
    const warned: string[] = []
    const seen: Seen = { tints: [], refuse: true, levels: 0 }
    const surface = surfaceOver(
      fakeEngine([], Promise.resolve(), seen),
      {} as AssetSource, // as: no ground material, nothing is read
      false,
      text => warned.push(text),
    )
    surface.sync([terrainWith(() => 0)], NO_INFOS)
    await settle()
    surface.sync([terrainWith(hill)], NO_INFOS)
    await settle()
    expect(warned).toEqual(['terrain Hills: INVALID_TERRAIN'])
  })

  it('writes no stroke into the grid it left, and asks the new grid again', async () => {
    const made: FakeTerrain[] = []
    const seen: Seen = { tints: [], refuse: false, levels: 0 }
    const surface = surfaceOver(fakeEngine(made, Promise.resolve(), seen))
    surface.sync([terrainWith(() => 0)], NO_INFOS)
    await settle()
    const drawn = [...(made[0]?.heights ?? [])]
    seen.refuse = true
    const wider = { size: { x: 64, z: 64 } }
    surface.sync([{ ...terrainWith(() => 0), ...wider }], NO_INFOS)
    await settle()
    seen.refuse = false
    surface.sync([{ ...terrainWith(hill), ...wider }], NO_INFOS)
    await settle()
    expect([...(made[0]?.heights ?? [])]).toEqual(drawn)
    expect(made).toHaveLength(2)
  })

  it('keeps the terrain drawn until the one of another grid is in', async () => {
    let landed = () => {}
    const made: FakeTerrain[] = []
    const gate = { wait: Promise.resolve() }
    const engine = fakeEngine(made, Promise.resolve())
    const create = engine.terrain.create
    engine.terrain.create = async (world, options) => {
      await gate.wait
      return create(world, options)
    }
    const surface = surfaceOver(engine)
    surface.sync([terrainWith(() => 0)], NO_INFOS)
    await settle()
    gate.wait = new Promise(resolve => (landed = resolve))
    surface.sync([{ ...terrainWith(() => 0), size: { x: 64, z: 64 } }], NO_INFOS)
    await settle()
    expect(made.map(one => one.disposed)).toEqual([false])
    landed()
    await settle()
    expect(made.map(one => one.disposed)).toEqual([true, false])
  })

  it('lets a game start once every component is built', async () => {
    const made: FakeTerrain[] = []
    const seen: Seen = { tints: [], refuse: false, levels: -1 }
    const surface = surfaceOver(fakeEngine(made, Promise.resolve(), seen))
    let started = false
    const ready = surface.ready([terrainWith(() => 0)], NO_INFOS).then(() => (started = true))
    await settle()
    expect(started).toBe(false)
    seen.levels = 0
    made[0]?.tell()
    await ready
    expect(started).toBe(true)
  })
})

describe('a terrain moved, stretched or let go', () => {
  it('moves without being made or written again', async () => {
    const made: FakeTerrain[] = []
    const surface = surfaceOver(fakeEngine(made))
    const layer = terrainWith(() => 0)
    surface.sync([layer], NO_INFOS)
    await settle()
    const writes = made[0]?.writes
    surface.sync([{ ...layer, origin: { x: 5, z: -3 } }], NO_INFOS)
    await settle()
    expect(made).toHaveLength(1)
    expect(made[0]?.writes).toBe(writes)
    expect(made[0]?.at).toEqual([5, -3])
  })

  it('lands stretched as the terrain lies once it is in', async () => {
    let landed = () => {}
    const made: FakeTerrain[] = []
    const surface = surfaceOver(fakeEngine(made, new Promise<void>(go => (landed = go))))
    const layer = terrainWith(() => 0)
    surface.sync([layer], NO_INFOS)
    // Twice as wide, its quad alike: the same grid, stretched along x.
    surface.sync([{ ...layer, size: { x: layer.size.x * 2, z: layer.size.z } }], NO_INFOS)
    landed()
    await settle()
    expect(made).toHaveLength(1)
    expect(made[0]?.stretch).toEqual([2, 1])
  })

  it('ends a game’s wait on a terrain let go meanwhile', async () => {
    const made: FakeTerrain[] = []
    const seen: Seen = { tints: [], refuse: false, levels: -1 }
    const surface = surfaceOver(fakeEngine(made, Promise.resolve(), seen))
    let started = false
    const ready = surface.ready([terrainWith(() => 0)], NO_INFOS).then(() => (started = true))
    await settle()
    expect(started).toBe(false)
    surface.sync([], NO_INFOS)
    await ready
    expect(started).toBe(true)
  })
})

describe('a terrain’s painted-mask tint', () => {
  it('leaves the plain colour and says so when the engine refuses the tint’s graph', () => {
    const warned: string[] = []
    const seen: Seen = { tints: [], refuse: false, levels: 0, refuseGraph: true }
    const surface = surfaceOver(
      fakeEngine([], Promise.resolve(), seen),
      {} as AssetSource, // as: no ground material, nothing is read
      true,
      text => warned.push(text),
    )
    expect(() => surface.sync([terrainWith(() => 0)], NO_INFOS)).not.toThrow()
    expect(warned).toHaveLength(1)
  })

  it('goes white everywhere once its only painted mask goes, over every chunk it covered', () => {
    const seen: Seen = { tints: [], refuse: false, levels: 0 }
    // as: no ground material, nothing is read
    const surface = surfaceOver(fakeEngine([], Promise.resolve(), seen), {} as AssetSource, true)
    const painted = terrainWith(() => 0)
    const [edit] = painted.edits
    const weights = terrainWith(sx => (sx < 20 ? 1 : 0)).edits[0]?.sculpt
    if (!edit || !weights) throw new Error('no edit')
    surface.sync(
      [{ ...painted, edits: [{ ...edit, mask: { kind: 'painted', weights } }] }],
      NO_INFOS,
    )
    const pixels = seen.tints[0] ?? new Uint8Array()
    expect(pixels.some(byte => byte < 255)).toBe(true)
    surface.sync([{ ...painted, edits: [edit] }], NO_INFOS)
    expect(pixels.every(byte => byte === 255)).toBe(true)
  })
})

describe('a terrain whose ground picture is written', () => {
  it('reads that picture again and puts the new look on, and no other terrain’s', async () => {
    const read: string[] = []
    let revision = 0
    const made: FakeTerrain[] = []
    const engine = fakeEngine(made)
    const looks: unknown[] = []
    engine.material.meshStandard = () => {
      const look = { dispose() {} }
      looks.push(look)
      // as: the fake material stands for the engine's
      return look as never
    }
    const surface = surfaceOver(engine, {
      url: async path => {
        read.push(`${path}?r=${revision}`)
        return `${path}?r=${revision}`
      },
      read: async () => null,
    })
    const grass = { assetId: 'Images/Grass.png' }
    surface.sync(
      [
        {
          ...terrainWith(() => 0),
          groundMaterials: [{ albedo: grass, normal: null, channel: 'r' }],
        },
      ],
      NO_INFOS,
    )
    await settle()

    surface.pictureChanged('Images/Rock.png')
    revision = 1
    surface.pictureChanged('Images/Grass.png')
    await settle()

    expect(read).toEqual(['Images/Grass.png?r=0', 'Images/Grass.png?r=1'])
    expect(looks).toHaveLength(2)
    // The terrain wears the look read again.
    expect(made[0]?.material).toBe(looks[1])
  })
})

describe('a terrain whose ground is the engine’s layers', () => {
  /** A 9 × 9 weights picture: red on the left, blue in the middle column, green on the right,
   *  nothing on the bottom row. */
  const paint = (() => {
    const pixels = new Uint8ClampedArray(9 * 9 * 4)
    for (let z = 0; z < 8; z++)
      for (let x = 0; x < 9; x++) {
        const color = x < 4 ? [255, 0, 0, 0] : x === 4 ? [0, 0, 255, 0] : [0, 255, 0, 0]
        pixels.set(color, (z * 9 + x) * 4)
      }
    return { width: 9, height: 9, pixels }
  })()
  const grass = { assetId: 'Images/Grass.png' }
  const rock = { assetId: 'Images/Rock.png' }
  const ground: ReliefLayer = {
    ...terrainWith(() => 0),
    groundMaterials: [
      { albedo: grass, normal: null, channel: 'r' },
      { albedo: rock, normal: null, channel: 'g' },
    ],
    groundWeights: { assetId: 'Terrain/weights.png' },
  }
  const infos: LayerInfo[] = [
    {
      terrainId: 't',
      channel: 'g',
      physicalMaterial: 'Gravel',
      hardness: 0,
      minimumWeight: 0.2,
      mask: false,
      blend: 'height',
      friction: 0.9,
      restitution: 0.1,
      rubber: 1,
      print: 0,
    },
  ]
  // as: only the url is read
  const assets = {
    url: async (path: string) => path,
    read: async () => null,
  } as unknown as AssetSource
  const paintFiles = (held: { current: typeof paint }) =>
    ({
      ...files,
      groundPaint: () => held.current,
      loadGroundPaint: async () => held.current,
    }) as unknown as TerrainFiles // as: the reads a ground needs
  const surfaceOverSeen = (made: FakeTerrain[], seen: Seen) =>
    surfaceOver(
      fakeEngine(made, Promise.resolve(), seen),
      assets,
      false,
      undefined,
      paintFiles({ current: paint }),
    )
  const over = (made: FakeTerrain[], editor = false) =>
    surfaceOver(fakeEngine(made), assets, editor, undefined, paintFiles({ current: paint }))

  it('grows a grass type’s blades on the terrain that paints its layer, again as they change', async () => {
    const made: FakeTerrain[] = []
    const seen: Seen = { tints: [], refuse: false, levels: 0, grown: [] }
    const grown = seen.grown ?? []
    const surface = surfaceOverSeen(made, seen)
    const lawn = grassType({
      id: 'lawn',
      layer: 'g',
      varieties: [
        grassVariety({ mesh: 'Models/Blade/native/full/manifest.json' }),
        bladesVariety({ density: 4000, blades: { heightLayer: 'r' } }),
      ],
    })
    // No terrain drawn yet: nothing asked.
    surface.grass([lawn])
    expect(grown).toEqual([])
    surface.sync([ground], infos)
    await settle()
    // Its blades alone, on the terrain made, its height layer one the terrain paints.
    expect(grown).toHaveLength(1)
    expect(grown[0]?.terrain).toBe(made[0])
    expect(grown[0]?.options).toMatchObject({
      layer: 'g',
      name: 'lawn',
      enableDensityScaling: true,
      varieties: [{ density: 4000, blades: { heightLayer: 'r' } }],
    })
    // The same list grows nothing again; a layer the terrain does not paint lets them go.
    surface.grass([lawn])
    surface.grass([{ ...lawn, layer: 'b' }])
    await settle()
    expect(grown).toHaveLength(1)
    expect(grown[0]?.disposed).toBe(true)
    surface.grass([lawn])
    await settle()
    expect(grown).toHaveLength(2)
    surface.dispose()
    expect(grown[1]?.disposed).toBe(true)
  })

  it('draws every blade in the Foliage mode, its density no longer thinned, nothing regrown', async () => {
    const made: FakeTerrain[] = []
    const seen: Seen = { tints: [], refuse: false, levels: 0, grown: [] }
    const grown = seen.grown ?? []
    const surface = surfaceOverSeen(made, seen)
    surface.grass([grassType({ id: 'lawn', layer: 'g', varieties: [bladesVariety()] })])
    surface.sync([ground], infos)
    await settle()
    surface.allDrawn(true)
    expect(grown).toHaveLength(1)
    expect(grown[0]?.changes).toEqual([expect.objectContaining({ enableDensityScaling: false })])
    // The grass's own scaling kept: leaving the mode gives the blades back to it.
    surface.allDrawn(false)
    expect(grown[0]?.changes?.[1]).toHaveProperty('enableDensityScaling', undefined)
    expect(grown).toHaveLength(1)
    surface.dispose()
  })

  it('makes the terrain with a layer a channel, its Layer Info on it', async () => {
    const made: FakeTerrain[] = []
    const surface = over(made)
    surface.sync([ground], infos)
    await settle()
    expect(made[0]?.layers).toEqual([
      { name: 'r', blend: 'weight', minimumWeight: 0 },
      {
        name: 'g',
        blend: 'height',
        minimumWeight: 0.2,
        physicalMaterial: { name: 'Gravel', friction: 0.9, restitution: 0.1, rubber: 1, print: 0 },
      },
    ])
  })

  it('writes the weights summed to 1, the first layer where nothing is painted', async () => {
    const made: FakeTerrain[] = []
    const surface = over(made)
    surface.sync([ground], infos)
    await settle()
    const [red, green] = made[0]?.weightWrites ?? []
    // Whole terrain, one write a layer.
    expect(red?.region).toMatchObject({ x: 0, z: 0, width: 33, depth: 33 })
    expect(red?.weights[0]).toBe(1)
    expect(green?.weights[0]).toBe(0)
    // The bottom row holds nothing: the first layer takes it.
    expect(red?.weights[33 * 33 - 1]).toBe(1)
    expect(red?.weights[32 * 33]).toBe(1)
    // The middle column is blue, no layer here: it holds nothing of red or green either.
    expect(red?.weights[16]).toBe(1)
  })

  it('writes a stroke’s rows alone', async () => {
    const made: FakeTerrain[] = []
    const surface = over(made)
    surface.sync([ground], infos)
    await settle()
    const before = made[0]?.weightWrites.length ?? 0
    const stroked = { ...paint, pixels: paint.pixels.slice() }
    stroked.pixels.set([0, 255, 0, 0], 0)
    expect(surface.paintGround('t', stroked)).toBe(true)
    const written = made[0]?.weightWrites.slice(before) ?? []
    expect(written).toHaveLength(2)
    // The first pixel only: the samples it reaches, not the whole terrain.
    expect(written[0]?.region.width).toBeLessThan(33)
    expect(written[0]?.region.depth).toBeLessThan(33)
    // The same picture again is nothing to write.
    expect(surface.paintGround('t', stroked)).toBe(false)
    // A brush that says which pixels it dabbed is believed, the picture not compared.
    const dabbed = { ...paint, pixels: paint.pixels.slice() }
    dabbed.pixels.set([0, 0, 0, 0], 8 * 4)
    const count = made[0]?.weightWrites.length ?? 0
    expect(surface.paintGround('t', dabbed, { minX: 8, maxX: 8, minZ: 0, maxZ: 0 })).toBe(true)
    expect(made[0]?.weightWrites.slice(count)[0]?.region.width).toBeLessThan(33)
    expect(written[1]?.weights[0]).toBe(1)
  })

  it('keeps what is shown while the file is read, and follows the live stroke', async () => {
    const made: FakeTerrain[] = []
    const held = { current: paint }
    let landed = () => {}
    let arrived = false
    const files = {
      ...paintFiles(held),
      groundPaint: () => (arrived ? held.current : undefined),
      loadGroundPaint: () =>
        new Promise(resolve => {
          landed = () => {
            arrived = true
            resolve(held.current)
          }
        }),
    } as unknown as TerrainFiles // as: the reads a ground needs
    const surface = surfaceOver(fakeEngine(made), assets, false, undefined, files)
    surface.sync([ground], infos)
    await settle()
    const first = made[0]?.weightWrites.length ?? 0
    // Written once, the first layer alone: a later apply writes nothing over it meanwhile.
    expect(first).toBe(2)
    surface.sync([{ ...ground, name: 'Again' }], infos)
    expect(made[0]?.weightWrites.length).toBe(first)
    landed()
    await settle()
    expect(made[0]?.weightWrites.length).toBeGreaterThan(first)
    // A stroke live: an apply meanwhile follows the live picture, not the saved one.
    const live = { ...paint, pixels: paint.pixels.slice() }
    live.pixels.set([0, 255, 0, 0], 0)
    surface.paintGround('t', live, { minX: 0, maxX: 0, minZ: 0, maxZ: 0 })
    const count = made[0]?.weightWrites.length ?? 0
    surface.sync([{ ...ground, name: 'Third' }], infos)
    expect(made[0]?.weightWrites.length).toBe(count)
  })

  it('says a weights file that cannot be read once', async () => {
    const made: FakeTerrain[] = []
    let reads = 0
    const files = {
      ...paintFiles({ current: paint }),
      groundPaint: () => undefined,
      loadGroundPaint: async () => {
        reads++
        throw new Error('GONE')
      },
    } as unknown as TerrainFiles // as: the reads a ground needs
    const said: string[] = []
    const surface = surfaceOver(fakeEngine(made), assets, false, said.push.bind(said), files)
    surface.sync([ground], infos)
    await settle()
    surface.sync([{ ...ground, name: 'Again' }], infos)
    await settle()
    expect(reads).toBe(1)
    expect(said.filter(text => text.includes('could not be read'))).toHaveLength(1)
  })

  it('does not ask again for layers the engine refused, until others are asked', async () => {
    const made: FakeTerrain[] = []
    const seen: Seen = { tints: [], refuse: false, levels: 0, asked: 0 }
    const surface = surfaceOverSeen(made, seen)
    surface.sync([ground], infos)
    await settle()
    const [one] = infos
    if (!one) throw new Error('no info')
    seen.refuse = true
    const alpha: LayerInfo[] = [{ ...one, blend: 'alpha' }]
    surface.sync([ground], alpha)
    await settle()
    const asked = seen.asked ?? 0
    surface.sync([{ ...ground, name: 'Again' }], alpha)
    await settle()
    expect(seen.asked).toBe(asked)
  })

  it('keeps the latest stroke drawn while the document moves to an earlier save', async () => {
    const made: FakeTerrain[] = []
    const surface = over(made)
    surface.sync([ground], infos)
    await settle()
    const first = { ...paint, pixels: paint.pixels.slice() }
    first.pixels.set([0, 255, 0, 0], 0)
    const second = { ...paint, pixels: first.pixels.slice() }
    second.pixels.set([0, 0, 255, 0], 4)
    surface.paintGround('t', first, { minX: 0, maxX: 0, minZ: 0, maxZ: 0 })
    surface.paintGround('t', second, { minX: 1, maxX: 1, minZ: 0, maxZ: 0 })
    const count = made[0]?.weightWrites.length ?? 0
    // The first stroke’s slow save lands: the document points at its file, not the second’s.
    surface.sync([{ ...ground, groundWeights: { assetId: 'Terrain/first.png' } }], infos)
    expect(made[0]?.weightWrites.length).toBe(count)
  })

  it('draws the document’s picture again, where it differs, once a stroke is released', async () => {
    const made: FakeTerrain[] = []
    const surface = over(made)
    surface.sync([ground], infos)
    await settle()
    const stroked = { ...paint, pixels: paint.pixels.slice() }
    stroked.pixels.set([0, 255, 0, 0], 0)
    surface.paintGround('t', stroked, { minX: 0, maxX: 0, minZ: 0, maxZ: 0 })
    const count = made[0]?.weightWrites.length ?? 0
    surface.releaseGround('t')
    const written = made[0]?.weightWrites.slice(count) ?? []
    expect(written).toHaveLength(2)
    // Only what the stroke changed is written again, not the whole terrain.
    expect(written[0]?.region).toMatchObject({ x: 0, z: 0 })
    expect(written[0]?.region.width).toBeLessThan(33)
    // The document’s first pixel is red again, not the stroke’s green.
    expect(written[0]?.weights[0]).toBe(1)
  })

  it('ends on the asked layers when they change back while a remake is in flight', async () => {
    const made: FakeTerrain[] = []
    const seen: Seen = { tints: [], refuse: false, levels: 0 }
    const surface = surfaceOverSeen(made, seen)
    surface.sync([ground], infos)
    await settle()
    const [one] = infos
    if (!one) throw new Error('no info')
    let release = () => {}
    seen.hold = new Promise(resolve => (release = resolve))
    const alpha: LayerInfo[] = [{ ...one, blend: 'alpha' }]
    surface.sync([ground], alpha)
    // An undo of the blend while that remake is in flight.
    surface.sync([ground], infos)
    release()
    await settle()
    await settle()
    const last = made[made.length - 1]
    expect(last?.layers.map(layer => layer.blend)).toEqual(['weight', 'height'])
    expect(last?.disposed).toBe(false)
    const stroked = { ...paint, pixels: paint.pixels.slice() }
    stroked.pixels.set([0, 255, 0, 0], 0)
    expect(surface.paintGround('t', stroked)).toBe(true)
  })

  it('asks again at the next change for layers whose terrain failed to land', async () => {
    const made: FakeTerrain[] = []
    const seen: Seen = { tints: [], refuse: false, levels: 0, failPlace: true }
    const said: string[] = []
    const surface = surfaceOver(
      fakeEngine(made, Promise.resolve(), seen),
      assets,
      false,
      said.push.bind(said),
      paintFiles({ current: paint }),
    )
    surface.sync([ground], infos)
    await settle()
    expect(made[0]?.disposed).toBe(true)
    expect(said.some(text => text.includes('PLACE_FAILED'))).toBe(true)
    // Nothing blames the layers: the same ones are made at the next change.
    seen.failPlace = false
    surface.sync([{ ...ground, name: 'Again' }], infos)
    await settle()
    expect(made).toHaveLength(2)
    expect(made[1]?.layers).toHaveLength(2)
  })

  it('keeps writing strokes into the terrain drawn when a remake is refused', async () => {
    const made: FakeTerrain[] = []
    const seen: Seen = { tints: [], refuse: false, levels: 0 }
    const surface = surfaceOverSeen(made, seen)
    surface.sync([ground], infos)
    await settle()
    const [one] = infos
    if (!one) throw new Error('no info')
    seen.refuse = true
    surface.sync([ground], [{ ...one, blend: 'alpha' }])
    await settle()
    const count = made[0]?.weightWrites.length ?? 0
    const stroked = { ...paint, pixels: paint.pixels.slice() }
    stroked.pixels.set([0, 255, 0, 0], 0)
    expect(surface.paintGround('t', stroked)).toBe(true)
    expect(made[0]?.weightWrites.length).toBeGreaterThan(count)
  })

  it('remakes the terrain for a Layer Info that changes its blend, in the editor too', async () => {
    const made: FakeTerrain[] = []
    const surface = over(made, true)
    surface.sync([ground], infos)
    await settle()
    const [one] = infos
    if (!one) throw new Error('no info')
    surface.sync([ground], [{ ...one, blend: 'alpha' }])
    await settle()
    expect(made).toHaveLength(2)
    expect(made[1]?.layers.map(layer => layer.blend)).toEqual(['weight', 'alpha'])
  })

  it('makes a mask layer by its word alone and blends no picture for it', async () => {
    const [one] = infos
    if (!one) throw new Error('no info')
    for (const editor of [true, false]) {
      const made: FakeTerrain[] = []
      const surface = over(made, editor)
      surface.sync([ground], [{ ...one, mask: true }])
      await settle()
      expect(made[0]?.layers).toEqual([
        editor ? { name: 'r', blend: 'weight' } : { name: 'r', blend: 'weight', minimumWeight: 0 },
        { name: 'g', mask: true },
      ])
      const blended = made.at(-1)?.blended
      expect(blended?.[0]).toBeDefined()
      expect(blended).toHaveLength(2)
      expect(blended?.[1]).toBeUndefined()
    }
  })

  it('leaves the editor’s terrain alone for what only a body reads, not a game’s', async () => {
    const [one] = infos
    if (!one) throw new Error('no info')
    const slid = [{ ...one, friction: 0.3, minimumWeight: 0.5, hardness: 0.4 }]
    const cases: [boolean, number][] = [
      [true, 1],
      [false, 2],
    ]
    for (const [editor, terrains] of cases) {
      const made: FakeTerrain[] = []
      const surface = over(made, editor)
      surface.sync([ground], infos)
      await settle()
      surface.sync([ground], slid)
      await settle()
      expect(made).toHaveLength(terrains)
    }
  })
})
