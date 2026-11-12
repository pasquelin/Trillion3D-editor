import type { LoadedModel, Material, Object3D } from 'trillion3d'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { patchedActor } from '@/model/edits'
import { createActor, emptyLevel } from '@/model/factory'
import { newMaterial } from '@/model/materialAsset'
import type { Actor, Level } from '@/model/level'
import { NO_ASSETS } from '@/testing/assets-fixtures'
import { isTrial, testEngine as engine } from '@/testing/engine-fixtures'
import { isMesh } from './actors'
import { NO_WORLD } from '@/testing/world-fixtures'
import type { SyncOptions } from './levelSync'
import { createLevelSync } from './levelSync'

const NO_MODELS = { load: () => Promise.reject(new Error('no model in these tests')) }

const settle = () => new Promise(resolve => setTimeout(resolve, 0))

/** A level's root in a scene, kept in step by a sync. */
function view(options: SyncOptions) {
  const scene = new engine.Scene()
  const root = engine.object.group()
  scene.add(root)
  return { scene, root, sync: createLevelSync(engine, NO_MODELS, root, NO_ASSETS, options) }
}

const levelOf = (...actors: Actor[]): Level => ({ ...emptyLevel('Test'), actors })

function wornBy(object: Object3D | null): Material {
  const material = object && isMesh(object) ? object.material : null
  if (!material || Array.isArray(material)) throw new Error('not a mesh wearing one material')
  return material
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('createLevelSync', () => {
  it('writes a colour into the material the mesh wears: no new mesh, no new material', () => {
    const { sync } = view({ editor: true, world: NO_WORLD })
    let cylinder = createActor('mesh', { shape: 'cylinder' })
    sync.sync(levelOf(cylinder))
    const mesh = sync.objectOf(cylinder.id)
    const material = wornBy(mesh)
    const meshes = vi.spyOn(engine.object, 'mesh')
    const materials = vi.spyOn(engine.material, 'meshStandard')
    for (const color of ['#ff0000', '#00ff00', '#2040ff']) {
      cylinder = patchedActor(cylinder, { material: { color } })
      sync.sync(levelOf(cylinder))
    }
    expect(sync.objectOf(cylinder.id)).toBe(mesh)
    expect(wornBy(mesh)).toBe(material)
    expect(`#${material.color.getHexString()}`).toBe('#2040ff')
    expect(meshes).not.toHaveBeenCalled()
    expect(materials).not.toHaveBeenCalled()
  })

  it('writes the first edits of a freshly built level in place: a colour, a roughness, a lamp', () => {
    const { sync } = view({ editor: true, world: NO_WORLD })
    const cylinder = patchedActor(createActor('mesh', { shape: 'cylinder' }), {
      material: { color: '#aa3311' },
    })
    const floor = patchedActor(createActor('mesh', { shape: 'plane' }), {
      material: { color: '#335577' },
    })
    const lamp = createActor('light', { light: 'point' })
    sync.sync(levelOf(cylinder, floor, lamp))
    const drawn = [cylinder, floor, lamp].map(actor => sync.objectOf(actor.id))
    const materials = [wornBy(drawn[0] ?? null), wornBy(drawn[1] ?? null)]
    const made = [vi.spyOn(engine.object, 'mesh'), vi.spyOn(engine.material, 'meshStandard')]
    const edited = [
      patchedActor(cylinder, { material: { color: '#ff0000' } }),
      patchedActor(floor, { material: { roughness: 0.2 } }),
      patchedActor(lamp, { intensity: 7 }),
    ]
    sync.sync(levelOf(...edited))
    expect(edited.map(actor => sync.objectOf(actor.id))).toEqual(drawn)
    expect([wornBy(drawn[0] ?? null), wornBy(drawn[1] ?? null)]).toEqual(materials)
    expect(`#${materials[0]?.color.getHexString()}`).toBe('#ff0000')
    expect(materials[1]?.roughness).toBe(0.2)
    expect(Reflect.get(drawn[2] ?? {}, 'intensity')).toBe(7)
    for (const spy of made) expect(spy).not.toHaveBeenCalled()
  })

  it('writes the first edit of a mesh painted like another in place, on its own material', () => {
    const { sync } = view({ editor: true, world: NO_WORLD })
    const one = createActor('mesh', { shape: 'cylinder' })
    const other = createActor('mesh', { shape: 'cylinder' })
    sync.sync(levelOf(one, other))
    const mesh = sync.objectOf(one.id)
    const own = wornBy(mesh)

    const made = [vi.spyOn(engine.object, 'mesh'), vi.spyOn(engine.material, 'meshStandard')]
    const red = patchedActor(one, { material: { color: '#ff0000', emissiveIntensity: 2 } })
    sync.sync(levelOf(red, other))
    expect(sync.objectOf(one.id)).toBe(mesh)
    expect(wornBy(mesh)).toBe(own)
    expect(own.color.getHexString()).toBe('ff0000')
    expect(own.emissiveIntensity).toBe(2)
    expect(wornBy(sync.objectOf(other.id)).color.getHexString()).not.toBe('ff0000')
    for (const spy of made) expect(spy).not.toHaveBeenCalled()
  })

  it('puts a new material kind on the mesh itself: the engine draws the old one until it is ready', async () => {
    const { scene, sync } = view({ editor: true, world: NO_WORLD })
    const sphere = createActor('mesh', { shape: 'sphere' })
    sync.sync(levelOf(sphere))
    const mesh = sync.objectOf(sphere.id)
    sync.sync(levelOf(patchedActor(sphere, { material: { kind: 'phong' } })))
    await settle()
    // Without waiting on the world: nothing stands beside it, the same mesh wears the new kind.
    expect(sync.objectOf(sphere.id)).toBe(mesh)
    expect(wornBy(mesh).kind).toBe('meshPhong')
    expect(scene.children).toHaveLength(1)
  })

  it('keeps the old light drawn until the new type is built, then hangs its children on it', async () => {
    const landed = vi.fn()
    const { root, sync } = view({ editor: true, world: NO_WORLD, landed })
    const lamp = createActor('light', { light: 'point' })
    const child = patchedActor(createActor('mesh'), { parentId: lamp.id })
    sync.sync(levelOf(lamp, child))
    const old = sync.objectOf(lamp.id)
    sync.sync(levelOf(patchedActor(lamp, { light: 'spot' }), child))
    expect(sync.objectOf(lamp.id)).toBe(old)
    expect(old?.parent).toBe(root)

    await settle()
    const now = sync.objectOf(lamp.id)
    expect(now).not.toBe(old)
    expect(old?.parent).toBeNull()
    expect(now?.visible).toBe(true)
    expect(sync.objectOf(child.id)?.parent).toBe(now)
    expect(landed).toHaveBeenCalledTimes(1)
  })

  it('swaps a model built anew in once its model is in, in one go, the old one drawn till then', async () => {
    const loads: ((model: LoadedModel) => void)[] = []
    const scene = new engine.Scene()
    const root = engine.object.group()
    scene.add(root)
    const models = { load: () => new Promise<LoadedModel>(resolve => loads.push(resolve)) }
    const sync = createLevelSync(engine, models, root, NO_ASSETS, { editor: true, world: NO_WORLD })
    const made = createActor('model', {})
    if (made.kind !== 'model') throw new Error('createActor made no model')
    const crate = { ...made, source: 'Models/Crate/native/full/manifest.json' }
    sync.sync(levelOf(crate))
    const old = sync.objectOf(crate.id)
    sync.sync(levelOf({ ...crate, source: 'Models/Box/native/full/manifest.json' }))
    await settle()
    // Nothing beside it while the new model loads: the engine holds the old one through the swap.
    expect(sync.objectOf(crate.id)).toBe(old)
    expect(root.children).toHaveLength(1)

    // `as`: a stand-in for the model the engine loads, a group the new object wears.
    for (const loaded of loads.splice(0)) loaded(engine.object.group() as unknown as LoadedModel)
    await settle()
    expect(sync.objectOf(crate.id)).not.toBe(old)
    expect(old?.parent).toBeNull()
    expect(root.children).toHaveLength(1)
  })

  it('in a game, built before it draws, makes the new object at once', () => {
    const { sync } = view({ editor: false, world: NO_WORLD })
    const lamp = createActor('light', { light: 'point' })
    sync.sync(levelOf(lamp))
    const old = sync.objectOf(lamp.id)
    sync.sync(levelOf(patchedActor(lamp, { light: 'spot' })))
    expect(sync.objectOf(lamp.id)).not.toBe(old)
  })
})

describe('a picture written under the level', () => {
  // Built again whole, the mesh blinked: shown before its picture was read.
  it('reads its own material again at the new revision, puts it on once read, frees the old', async () => {
    let revision = 0
    const read: string[] = []
    const textures = vi.spyOn(engine.loader, 'texture').mockImplementation(async url => {
      read.push(url)
      return engine.texture.data(new Uint8Array(4), 1, 1)
    })
    const scene = new engine.Scene()
    const root = engine.object.group()
    scene.add(root)
    const assets = {
      url: async (path: string) => `${path}?r=${revision}`,
      read: async () => null,
    }
    const sync = createLevelSync(engine, NO_MODELS, root, assets, {
      editor: false,
      world: NO_WORLD,
    })
    const wall = patchedActor(createActor('mesh', { shape: 'box' }), {
      material: { map: 'Images/Wall.png' },
    })
    const plain = createActor('mesh', { shape: 'box' })
    sync.sync(levelOf(wall, plain))
    await settle()
    const [drawnWall, drawnPlain] = [sync.objectOf(wall.id), sync.objectOf(plain.id)]
    const before = wornBy(drawnWall)
    const freed = vi.spyOn(before, 'dispose')

    revision = 1
    sync.fileChanged('Images/Wall.png')
    await settle()

    expect(sync.objectOf(wall.id)).toBe(drawnWall)
    expect(wornBy(drawnWall)).not.toBe(before)
    expect(freed).toHaveBeenCalled()
    expect(wornBy(drawnPlain)).toBe(wornBy(sync.objectOf(plain.id)))
    expect(read).toEqual(['Images/Wall.png?r=0', 'Images/Wall.png?r=1'])
    textures.mockRestore()
  })
})

describe('a picture painted twice before the world draws', () => {
  // Each read freed what the mesh wore as it was asked: the first one twice, the second never.
  it('frees every material it replaced once, and keeps the one it wears', async () => {
    const textures = vi
      .spyOn(engine.loader, 'texture')
      .mockImplementation(async () => engine.texture.data(new Uint8Array(4), 1, 1))
    const { sync } = view({ editor: true, world: NO_WORLD })
    const wall = patchedActor(createActor('mesh', { shape: 'box' }), {
      material: { map: 'Images/Wall.png' },
    })
    sync.sync(levelOf(wall))
    await settle()
    const mesh = sync.objectOf(wall.id)
    const first = wornBy(mesh)
    const freed = new Map<Material, number>()
    const counted = (material: Material) =>
      vi.spyOn(material, 'dispose').mockImplementation(() => {
        freed.set(material, (freed.get(material) ?? 0) + 1)
      })
    counted(first)
    const making = engine.material.meshStandard.bind(engine.material)
    const made: Material[] = []
    const build = vi.spyOn(engine.material, 'meshStandard').mockImplementation(parameters => {
      const material = making(parameters)
      if (!isTrial(parameters)) {
        counted(material)
        made.push(material)
      }
      return material
    })

    sync.fileChanged('Images/Wall.png')
    sync.fileChanged('Images/Wall.png')
    await settle()
    await settle()
    const [middle, last] = made
    if (!middle || !last) throw new Error('two materials expected')

    expect(wornBy(mesh)).toBe(last)
    expect(freed.get(first)).toBe(1)
    expect(freed.get(middle)).toBe(1)
    expect(freed.get(last)).toBeUndefined()
    build.mockRestore()
    textures.mockRestore()
  })
})

describe('a mesh whose maps are aligned on the world', () => {
  const aligned = () =>
    patchedActor(createActor('mesh', { shape: 'box' }), {
      material: { uvMode: 'world', tilesPerMetre: 1 },
    })
  const moved = (actor: Actor, x: number) =>
    patchedActor(actor, { transform: { position: [x, 0, 0] } })
  const uvOf = (object: Object3D | null) => {
    if (!object || !isMesh(object)) throw new Error('not a mesh')
    const uv = object.geometry.getAttribute('uv')
    if (!uv) throw new Error('no UVs')
    return Array.from({ length: uv.count }, (_, at) => uv.getX(at))
  }

  it('reads where it stands as soon as it is built, under its parent too', () => {
    const { sync } = view({ editor: true, world: NO_WORLD })
    const parent = moved(createActor('group', {}), 3)
    const child = { ...aligned(), parentId: parent.id }
    sync.sync(levelOf(parent, child))

    const alone = view({ editor: true, world: NO_WORLD })
    const atOrigin = aligned()
    alone.sync.sync(levelOf(atOrigin))

    const shifted = uvOf(sync.objectOf(child.id)).map(u => u - 3)
    for (const [at, u] of uvOf(alone.sync.objectOf(atOrigin.id)).entries()) {
      // Only what reads world x moved: a face read by z and y stays.
      const here = shifted[at] ?? 0
      expect(Math.abs(here - u) < 1e-6 || Math.abs(here + 3 - u) < 1e-6).toBe(true)
    }
  })

  it('asks a new geometry when it moves, and none of a mesh that does not read the world', async () => {
    const { sync } = view({ editor: true, world: NO_WORLD })
    let reads = aligned()
    let plain = createActor('mesh', { shape: 'sphere' })
    sync.sync(levelOf(reads, plain))
    const before = uvOf(sync.objectOf(reads.id))
    const plainGeometry = vi.spyOn(engine.geometry, 'sphere')
    const boxes = vi.spyOn(engine.geometry, 'box')

    plain = moved(plain, 2)
    sync.sync(levelOf(reads, plain))
    expect(boxes).not.toHaveBeenCalled()
    expect(plainGeometry).not.toHaveBeenCalled()

    reads = moved(reads, 2)
    sync.sync(levelOf(reads, plain))
    expect(boxes).toHaveBeenCalledTimes(1)
    expect(plainGeometry).not.toHaveBeenCalled()

    await settle()
    await settle()
    expect(uvOf(sync.objectOf(reads.id))).not.toEqual(before)
  })

  it('reads the world again when its parent moves', async () => {
    const { sync } = view({ editor: true, world: NO_WORLD })
    let parent = createActor('group', {})
    const child = { ...aligned(), parentId: parent.id }
    sync.sync(levelOf(parent, child))
    const before = uvOf(sync.objectOf(child.id))

    parent = moved(parent, 1)
    sync.sync(levelOf(parent, child))
    await settle()
    await settle()

    expect(uvOf(sync.objectOf(child.id))).not.toEqual(before)
  })

  it('leaves a body the game moved alone: its pattern rides with it', () => {
    const { sync } = view({ editor: false, world: NO_WORLD })
    const reads = aligned()
    const level = levelOf(reads)
    sync.sync(level)
    const object = sync.objectOf(reads.id)
    const boxes = vi.spyOn(engine.geometry, 'box')

    object?.position.set(5, 0, 0)
    sync.sync(level)

    expect(boxes).not.toHaveBeenCalled()
  })
})

describe('a mesh wearing a material file that places its maps', () => {
  const placing = {
    url: async (path: string) => path,
    read: async () =>
      newMaterial({ color: '#ffffff', roughness: 0.5, metalness: 0, tilesPerMetre: 4 }),
  }
  const uvSpan = (object: Object3D | null) => {
    if (!object || !isMesh(object)) throw new Error('not a mesh')
    const uv = object.geometry.getAttribute('uv')
    if (!uv) throw new Error('no UVs')
    const us = Array.from({ length: uv.count }, (_, at) => uv.getX(at))
    return Math.max(...us) - Math.min(...us)
  }

  it('repeats as the file says, in a game as in the editor', async () => {
    const scene = new engine.Scene()
    const root = engine.object.group()
    scene.add(root)
    const sync = createLevelSync(engine, NO_MODELS, root, placing, {
      editor: false,
      world: NO_WORLD,
    })
    const crate = patchedActor(createActor('mesh', { shape: 'box' }), {
      materialFile: 'Materials/Tiled.mtlx',
    })
    sync.sync(levelOf(crate))
    expect(uvSpan(sync.objectOf(crate.id))).toBeCloseTo(1)

    await settle()
    await settle()

    // A 1 m box at four repeats a metre.
    expect(uvSpan(sync.objectOf(crate.id))).toBeCloseTo(4)
  })

  it('keeps its own placement when the file says nothing of it', async () => {
    const scene = new engine.Scene()
    const root = engine.object.group()
    scene.add(root)
    const silent = {
      ...placing,
      read: async () => newMaterial(),
    }
    const sync = createLevelSync(engine, NO_MODELS, root, silent, {
      editor: false,
      world: NO_WORLD,
    })
    const crate = patchedActor(createActor('mesh', { shape: 'box' }), {
      materialFile: 'Materials/Plain.mtlx',
      material: { tilesPerMetre: 2 },
    })
    sync.sync(levelOf(crate))
    await settle()
    await settle()

    expect(uvSpan(sync.objectOf(crate.id))).toBeCloseTo(2)
  })

  it('is ready to play even when a light function cannot be read', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const scene = new engine.Scene()
    const root = engine.object.group()
    scene.add(root)
    const assets = {
      url: async (path: string) => path,
      read: async (): Promise<never> => {
        throw new Error('unreadable')
      },
    }
    const sync = createLevelSync(engine, NO_MODELS, root, assets, {
      editor: false,
      world: NO_WORLD,
    })
    const lamp = patchedActor(createActor('light', { light: 'point' }), {
      lightFunction: 'Materials/Broken.mtlx',
    })
    sync.sync(levelOf(lamp))

    await expect(sync.lightsReady()).resolves.toBeUndefined()
    warn.mockRestore()
  })
})
