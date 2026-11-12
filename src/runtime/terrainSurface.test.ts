import { describe, expect, it } from 'vitest'
import type { Engine } from '@/engine/loadEngine'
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
  /** Tells its listeners a component was loaded or let go. */
  tell(): void
}

/**
 * What the fake engine was handed — its tint pictures' bytes —, whether a make or a graph
 * should fail, and the level its components report.
 */
type Seen = { tints: Uint8Array[]; refuse: boolean; levels: number; refuseGraph?: boolean }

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
      async create(
        _world: unknown,
        options: { components: [number, number]; grain: number; heights: Float32Array },
      ) {
        await land
        if (seen.refuse) throw new Error('INVALID_TERRAIN')
        const samplesX = options.components[0] * options.grain + 1
        const heard: (() => void)[] = []
        const holes: Region[] = []
        const material: unknown = null
        const terrain = {
          samplesX,
          heights: Float32Array.from(options.heights),
          holes,
          material,
          disposed: false,
          at: [NaN, NaN],
          stretch: [NaN, NaN],
          writes: 0,
          name: '',
          position: {
            set(x: number, _y: number, z: number) {
              terrain.at = [x, z]
            },
          },
          scale: {
            set(x: number, _y: number, z: number) {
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
) {
  // as: a fake group stands for the engine node the terrains hang under
  return createTerrainSurface(engine.object.group() as never, {
    engine,
    world: { invalidate() {} } as never, // as: the fake engine makes its terrains without a world
    assets,
    files,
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
    surface.sync([terrainWith(() => 0)])
    await settle()
    surface.sync([terrainWith(hill)])

    const built: FakeTerrain[] = []
    surfaceOver(fakeEngine(built)).sync([terrainWith(hill)])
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
    surface.sync([terrainWith(() => 0)])
    surface.sync([terrainWith(hill)])
    landed()
    await settle()

    const built: FakeTerrain[] = []
    const afresh = surfaceOver(fakeEngine(built))
    afresh.sync([terrainWith(hill)])
    await settle()
    expect([...(made[0]?.heights ?? [])]).toEqual([...(built[0]?.heights ?? [])])
    // A ray marches within the heights the stroke reached.
    expect(surface.surface('t')?.range).toEqual(afresh.surface('t')?.range)
  })

  it('lets a terrain made too late go, and its own with it when the layer goes', async () => {
    let landed = () => {}
    const made: FakeTerrain[] = []
    const surface = surfaceOver(fakeEngine(made, new Promise(resolve => (landed = resolve))))
    surface.sync([terrainWith(() => 0)])
    surface.sync([])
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
    surface.sync([terrainWith(() => 0)])
    await settle()
    expect(made).toHaveLength(0)
    seen.refuse = false
    surface.sync([terrainWith(hill)])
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
    surface.sync([terrainWith(() => 0)])
    await settle()
    surface.sync([terrainWith(hill)])
    await settle()
    expect(warned).toEqual(['terrain Hills: INVALID_TERRAIN'])
  })

  it('writes no stroke into the grid it left, and asks the new grid again', async () => {
    const made: FakeTerrain[] = []
    const seen: Seen = { tints: [], refuse: false, levels: 0 }
    const surface = surfaceOver(fakeEngine(made, Promise.resolve(), seen))
    surface.sync([terrainWith(() => 0)])
    await settle()
    const drawn = [...(made[0]?.heights ?? [])]
    seen.refuse = true
    const wider = { size: { x: 64, z: 64 } }
    surface.sync([{ ...terrainWith(() => 0), ...wider }])
    await settle()
    seen.refuse = false
    surface.sync([{ ...terrainWith(hill), ...wider }])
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
    surface.sync([terrainWith(() => 0)])
    await settle()
    gate.wait = new Promise(resolve => (landed = resolve))
    surface.sync([{ ...terrainWith(() => 0), size: { x: 64, z: 64 } }])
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
    const ready = surface.ready([terrainWith(() => 0)]).then(() => (started = true))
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
    surface.sync([layer])
    await settle()
    const writes = made[0]?.writes
    surface.sync([{ ...layer, origin: { x: 5, z: -3 } }])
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
    surface.sync([layer])
    // Twice as wide, its quad alike: the same grid, stretched along x.
    surface.sync([{ ...layer, size: { x: layer.size.x * 2, z: layer.size.z } }])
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
    const ready = surface.ready([terrainWith(() => 0)]).then(() => (started = true))
    await settle()
    expect(started).toBe(false)
    surface.sync([])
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
    expect(() => surface.sync([terrainWith(() => 0)])).not.toThrow()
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
    surface.sync([{ ...painted, edits: [{ ...edit, mask: { kind: 'painted', weights } }] }])
    const pixels = seen.tints[0] ?? new Uint8Array()
    expect(pixels.some(byte => byte < 255)).toBe(true)
    surface.sync([{ ...painted, edits: [edit] }])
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
    surface.sync([
      {
        ...terrainWith(() => 0),
        groundMaterials: [{ albedo: grass, normal: null, channel: 'r' }],
      },
    ])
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
