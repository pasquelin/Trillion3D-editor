import { describe, expect, it } from 'vitest'
import type { Engine } from '@/engine/loadEngine'
import type { ReliefLayer } from '@/model/world'
import { packDeltas } from '@/shared/domain/relief'
import type { AssetSource } from './build'
import type { TerrainFiles } from './terrainFiles'
import { createTerrainSurface } from './terrainSurface'

/** The engine members a terrain without ground materials builds with, holding plain arrays. */
function fakeEngine(): Engine {
  const node = () => ({
    name: '',
    children: [] as unknown[],
    add(child: unknown) {
      this.children.push(child)
    },
    destroy() {},
  })
  const engine = {
    object: {
      group: node,
      mesh: (geometry: unknown, material: unknown) => ({ ...node(), geometry, material }),
    },
    BufferAttribute: class {
      needsUpdate = false
      constructor(
        readonly array: Float32Array,
        readonly itemSize: number,
      ) {}
    },
    geometry: { createBuffer: (attributes: unknown) => attributes },
    material: { meshStandard: () => ({ dispose() {} }) },
    math: { color: () => ({ r: 1, g: 1, b: 1 }) },
    loader: { texture: async (url: string) => ({ url, dispose() {} }) },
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

type Lists = { position: { array: Float32Array }; normal: { array: Float32Array } }

/** Each chunk's vertex lists as drawn, by mesh name. */
function drawn(layer: ReliefLayer, before?: ReliefLayer): Map<string, Lists> {
  const files = { heightmap: () => samples } as unknown as TerrainFiles // as: the one read a built map needs
  // as: a fake group stands for the engine node the terrains hang under
  const surface = createTerrainSurface(fakeEngine().object.group() as never, {
    engine: fakeEngine(),
    assets: {} as AssetSource, // as: no ground material, nothing is read
    files,
    editor: false,
    onChange() {},
    warn() {},
  })
  if (before) surface.sync([before])
  surface.sync([layer])
  const meshes = surface.meshes() as unknown as { name: string; geometry: Lists }[] // as: fake meshes
  return new Map(meshes.map(mesh => [mesh.name, mesh.geometry]))
}

describe('a terrain patched by a stroke', () => {
  it('draws what a terrain built afresh draws, chunk borders and their neighbours included', () => {
    // Lifted around a chunk corner and along a border, so the patch crosses into neighbours.
    const hill = (sx: number, sz: number) =>
      Math.max(0, 0.1 - 0.01 * Math.hypot(sx - 16.5, sz - 15))
    const flat = terrainWith(() => 0)
    const stroked = terrainWith(hill)
    const patched = drawn(stroked, flat)
    const built = drawn(stroked)
    expect(patched.size).toBe(built.size)
    for (const [name, lists] of built) {
      const held = patched.get(name)
      expect([...(held?.position.array ?? [])]).toEqual([...lists.position.array])
      const normals = held?.normal.array ?? new Float32Array()
      lists.normal.array.forEach((value, at) => expect(normals[at]).toBeCloseTo(value, 6))
    }
  })
})

describe('a terrain whose ground picture is written', () => {
  it('reads that picture again and puts the new look on, and no other terrain’s', async () => {
    const read: string[] = []
    let revision = 0
    const engine = fakeEngine()
    const looks: unknown[] = []
    engine.material.meshStandard = () => {
      const look = { dispose() {} }
      looks.push(look)
      // as: the fake material stands for the engine's
      return look as never
    }
    const files = { heightmap: () => samples } as unknown as TerrainFiles // as: the one read a built map needs
    // as: a fake group stands for the engine node the terrains hang under
    const surface = createTerrainSurface(engine.object.group() as never, {
      engine,
      assets: {
        url: async path => {
          read.push(`${path}?r=${revision}`)
          return `${path}?r=${revision}`
        },
        read: async () => null,
      },
      files,
      editor: false,
      onChange() {},
      warn() {},
    })
    const grass = { assetId: 'Images/Grass.png' }
    surface.sync([
      {
        ...terrainWith(() => 0),
        groundMaterials: [{ albedo: grass, normal: null, channel: 'r' }],
      },
    ])
    await new Promise(resolve => setTimeout(resolve, 0))

    surface.pictureChanged('Images/Rock.png')
    revision = 1
    surface.pictureChanged('Images/Grass.png')
    await new Promise(resolve => setTimeout(resolve, 0))

    expect(read).toEqual(['Images/Grass.png?r=0', 'Images/Grass.png?r=1'])
    expect(looks).toHaveLength(2)
  })
})
