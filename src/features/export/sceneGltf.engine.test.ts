// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import { createActor, emptyLevel, lightActor, meshActor } from '@/model/factory'
import type { Actor, Level } from '@/model/level'
import { newMaterial } from '@/model/materialAsset'
import { quatOf } from '@/model/transforms'
import { heldBuffer, jsonRecords, openGltf } from '@/runtime/gltfContainer'
import { closeLevel, openLevel } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { NO_ASSETS } from '@/testing/assets-fixtures'
import { testEngine as engine } from '@/testing/engine-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { lossLines, SCENE_EXPORT_ACTIONS } from './sceneActions'
import { sceneAsGltf, type SceneLoss } from './sceneGltf'

/** The scene written by the engine's own glTF writer — no GPU needed —, then read back. */

const askConfirm = vi.hoisted(() => vi.fn(async () => true))
vi.mock('@/features/shell/dialogStore', async original => ({
  ...(await original<typeof import('@/features/shell/dialogStore')>()),
  askConfirm,
}))

const placed = (actor: Actor, fields: Partial<Actor>): Actor => ({ ...actor, ...fields }) as Actor // the same actor, its name, its parent or its place changed

/** A house and its door, a lamp, a camera, and what glTF has no word for. */
function village(): Level {
  const house = placed(meshActor('box', 'House'), {
    id: 'house',
    transform: { position: [1, 2, 3], rotation: [0, 90, 0], scale: [2, 2, 2] },
  })
  const door = placed(meshActor('sphere', 'Door'), {
    id: 'door',
    parentId: 'house',
    visible: false,
  })
  if (door.kind === 'mesh') door.material = { ...door.material, color: '#ff0000' }
  return {
    ...emptyLevel('My village'),
    actors: [
      door,
      house,
      placed(lightActor('point', 'Lamp'), { id: 'lamp' }),
      placed(lightActor('ambient', 'Glow'), { id: 'glow' }),
      placed(createActor('camera', { name: 'Eye' }), { id: 'eye' }),
      placed(createActor('fogSphere', { name: 'Mist' }), { id: 'mist' }),
      placed(createActor('model', { name: 'Hero' }), { id: 'hero' }),
    ],
  }
}

const exported = (level: Level, format: 'glb' | 'gltf' = 'glb', assets = NO_ASSETS) =>
  sceneAsGltf(engine, level, assets, undefined, format)

type Node = {
  name?: string
  children?: number[]
  mesh?: number
  camera?: number
  translation?: number[]
  rotation?: number[]
  scale?: number[]
  extras?: { t3dActorId?: string }
  extensions?: Record<string, unknown>
}

function readBack(bytes: Uint8Array) {
  const file = openGltf(bytes)
  const nodes = jsonRecords(file.json.nodes) as Node[] // the nodes of a glTF, as its schema says
  const at = (id: string) => {
    const node = nodes.find(one => one.extras?.t3dActorId === id)
    if (!node) throw new Error(`${id} is not in the file`)
    return node
  }
  return { file, nodes, at }
}

const reasons = (losses: readonly SceneLoss[], actor: string) =>
  losses.filter(loss => loss.actor === actor).map(loss => loss.reason)

beforeAll(() => {
  registerActions(SCENE_EXPORT_ACTIONS)
})

afterEach(() => {
  closeLevel()
  useProjectStore.setState({ project: null })
  askConfirm.mockClear()
})

describe('a scene written as glTF', () => {
  it('holds every actor, where it stands, under its parent', async () => {
    const level = village()
    const { files } = await exported(level)
    expect([...files.keys()]).toEqual(['My village.glb'])
    const { nodes, at } = readBack(files.get('My village.glb') ?? new Uint8Array())
    for (const actor of level.actors) {
      const node = at(actor.id)
      const { position, rotation, scale } = actor.transform
      expect(node.name).toBe(actor.name)
      expect(node.translation ?? [0, 0, 0]).toEqual(position)
      expect(node.scale ?? [1, 1, 1]).toEqual(scale)
      const wanted = quatOf(rotation)
      const written = node.rotation ?? [0, 0, 0, 1]
      written.forEach((value, axis) => expect(value).toBeCloseTo(wanted[axis] ?? NaN, 6))
    }
    expect(at('house').children?.map(child => nodes[child]?.name)).toEqual(['Door'])
    expect(at('door').extensions).toMatchObject({ KHR_node_visibility: { visible: false } })
  })

  it('holds the shapes, the materials, the lamp and the camera', async () => {
    const { files } = await exported(village())
    const { file, nodes, at } = readBack(files.get('My village.glb') ?? new Uint8Array())
    const { meshes, materials, accessors, cameras } = file.json
    const [house, door] = [at('house'), at('door')].map(
      node => jsonRecords(meshes)[node.mesh ?? -1],
    )
    const triangles = (mesh: Record<string, unknown> | undefined) => {
      const [primitive] = jsonRecords(mesh?.primitives)
      return Number(jsonRecords(accessors)[Number(primitive?.indices)]?.count) / 3
    }
    expect(triangles(house)).toBe(12)
    expect(triangles(door)).toBeGreaterThan(1000)
    const worn = jsonRecords(materials)[Number(jsonRecords(door?.primitives)[0]?.material)]
    expect(worn?.pbrMetallicRoughness).toMatchObject({ baseColorFactor: [1, 0, 0, 1] })
    expect(JSON.stringify(file.json.extensions)).toContain('"type":"point"')
    const eye = nodes[at('eye').children?.[0] ?? -1]
    expect(jsonRecords(cameras)[eye?.camera ?? -1]).toMatchObject({
      type: 'perspective',
      perspective: { yfov: expect.closeTo(Math.PI / 3, 5) },
    })
  })

  it('says what the format lost, the engine’s reasons and the editor’s, by actor', async () => {
    const { losses } = await exported(village())
    expect(reasons(losses, 'Mist')).toEqual(['actor-kind'])
    expect(reasons(losses, 'Hero')).toEqual(['model'])
    expect(reasons(losses, 'Glow')).toEqual(['light-kind'])
    expect(reasons(losses, 'House')).toEqual([])
    expect(losses).toContainEqual({ reason: 'surroundings' })
  })

  it('says a material file and a picture that cannot be read', async () => {
    const wall = placed(meshActor('box', 'Wall'), { id: 'wall' })
    const floor = placed(meshActor('plane', 'Floor'), { id: 'floor' })
    if (wall.kind === 'mesh') wall.materialFile = 'Materials/Gone.mtlx'
    if (floor.kind === 'mesh') floor.material = { ...floor.material, map: 'Images/gone.png' }
    const gone = { ...NO_ASSETS, url: () => Promise.reject(new Error('no such file')) }
    const { losses } = await exported({ ...emptyLevel('Main'), actors: [wall, floor] }, 'glb', gone)
    expect(reasons(losses, 'Wall')).toEqual(['material-file'])
    expect(reasons(losses, 'Floor')).toEqual(['picture'])
  })

  it('wears the material file an actor names', async () => {
    const wall = placed(meshActor('box', 'Wall'), { id: 'wall' })
    if (wall.kind === 'mesh') wall.materialFile = 'Materials/Green.mtlx'
    const made = newMaterial()
    const green = { ...made, surface: { ...made.surface, color: '#00ff00' } }
    const { files, losses } = await exported({ ...emptyLevel('Main'), actors: [wall] }, 'glb', {
      ...NO_ASSETS,
      read: async () => green,
    })
    expect(reasons(losses, 'Wall')).toEqual([])
    const { file } = readBack(files.get('Main.glb') ?? new Uint8Array())
    expect(jsonRecords(file.json.materials)[0]?.pbrMetallicRoughness).toMatchObject({
      baseColorFactor: [0, 1, 0, 1],
    })
  })

  it('writes a readable .gltf naming the data beside it', async () => {
    const { files } = await exported(village(), 'gltf')
    expect([...files.keys()]).toEqual(['My village.gltf', 'My village.bin'])
    const { file } = readBack(files.get('My village.gltf') ?? new Uint8Array())
    const [buffer] = jsonRecords(file.json.buffers)
    expect(buffer).toMatchObject({
      uri: 'My%20village.bin',
      byteLength: files.get('My village.bin')?.byteLength,
    })
    expect(heldBuffer(file, 0)).toBeNull()
  })
})

describe('export.scene', () => {
  it('writes into a project folder, replaces no file, and answers the losses', async () => {
    const fs = memoryFileSystem()
    useProjectStore.setState({ fs })
    openLevel('Scenes/Main.scene.json', village())
    const first = await runAction('export.scene', { folder: 'Exports' }, 'mcp')
    expect(first).toMatchObject({ ok: true, data: { written: ['Exports/My village.glb'] } })
    expect(JSON.stringify(first)).toContain('"reason":"model","actor":"Hero"')
    expect(await fs.stat('Exports/My village.glb')).toMatchObject({ kind: 'file' })
    expect(await runAction('export.scene', { folder: 'Exports' }, 'mcp')).toMatchObject({
      ok: false,
    })
    expect(askConfirm).not.toHaveBeenCalled()
  })

  it('shows a person the losses first, and writes nothing once refused', async () => {
    const fs = memoryFileSystem()
    useProjectStore.setState({ fs })
    openLevel('Scenes/Main.scene.json', village())
    askConfirm.mockResolvedValueOnce(false)
    const said = await runAction('export.scene', { folder: '' }, 'ui')
    expect(said).toMatchObject({ ok: true, data: { cancelled: true } })
    expect(JSON.stringify(askConfirm.mock.calls)).toContain('Hero')
    expect(await fs.stat('My village.glb')).toBeNull()
  })

  it('says a loss it has no line for under the engine’s own word', () => {
    expect(lossLines([{ reason: 'sprite', actor: 'Sign' }])).toEqual([
      expect.stringContaining('sprite'),
    ])
  })
})
