import type { LoadedModel, Material, Object3D, Texture } from 'trillion3d'
import { afterEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { patchedActor } from '@/model/edits'
import { at, createActor, emptyLevel, rigCamera } from '@/model/factory'
import { newMaterial } from '@/model/materialAsset'
import type { Actor, ActorOf, Level } from '@/model/level'
import { NO_ASSETS } from '@/testing/assets-fixtures'
import { compiledModel, isTrial, testEngine as engine } from '@/testing/engine-fixtures'
import { isMesh } from './meshes'
import { modelIn } from './actors'
import { framedWorld, NO_WORLD } from '@/testing/world-fixtures'
import type { SyncOptions } from './levelSync'
import { createLevelSync } from './levelSync'
import { holderOf, rigTarget, rigValueOf } from './mounts'
import { materialChanged, wornMaterial } from './materialFiles'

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
    const { world, frame } = framedWorld()
    const sync = createLevelSync(engine, NO_MODELS, root, assets, { editor: false, world })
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
    frame()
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
    const { world, frame } = framedWorld()
    const { sync } = view({ editor: true, world })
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
    frame()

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

  it('is ready to play even when a light pattern cannot be read', async () => {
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
      lightPattern: 'Materials/Broken.mtlx',
    })
    sync.sync(levelOf(lamp))

    await expect(sync.lightsReady()).resolves.toBeUndefined()
    warn.mockRestore()
  })
})

const CRATE = 'Models/Crate/native/full/manifest.json'
const BOX = 'Models/Box/native/full/manifest.json'
const WALL = 'Images/Wall.png'

function modelActor(source: string): ActorOf<'model'> {
  const made = createActor('model', {})
  if (made.kind !== 'model') throw new Error('createActor made no model')
  return { ...made, source }
}

/** A view whose models land when the test says, in the order asked, each hung at the scene's
 *  root first, as `scene.load` hangs it. */
function modelView() {
  const scene = new engine.Scene()
  const root = engine.object.group()
  scene.add(root)
  const asked: ((model: LoadedModel) => void)[] = []
  const options: unknown[] = []
  const models = {
    load: (_url: string, given?: unknown) => {
      options.push(given)
      return new Promise<LoadedModel>(resolve => asked.push(resolve))
    },
  }
  const sync = createLevelSync(engine, models, root, NO_ASSETS, { editor: true, world: NO_WORLD })
  const land = async () => {
    await settle()
    const one = compiledModel()
    scene.add(one.model)
    asked.shift()?.(one.model)
    await settle()
    return one
  }
  return { scene, sync, land, options }
}

describe('a model whose object leaves the scene for good', () => {
  it('is destroyed with its actor, and once the new object of its actor is in', async () => {
    const { sync, land } = modelView()
    const crate = modelActor(CRATE)
    sync.sync(levelOf(crate))
    const first = await land()
    expect(first.model.parent).toBe(sync.objectOf(crate.id))

    sync.sync(levelOf({ ...crate, source: BOX }))
    await settle()
    // Drawn until the new one is in, which the engine draws it through.
    expect(first.destroyed).not.toHaveBeenCalled()
    const second = await land()
    expect(first.destroyed).toHaveBeenCalledTimes(1)
    expect(second.destroyed).not.toHaveBeenCalled()

    sync.sync(levelOf())
    expect(second.destroyed).toHaveBeenCalledTimes(1)
  })

  it('is destroyed when a newer build of its actor overtook it', async () => {
    const { sync, land } = modelView()
    const crate = modelActor(CRATE)
    sync.sync(levelOf(crate))
    const first = await land()
    const box = { ...crate, source: BOX }
    sync.sync(levelOf(box))
    sync.fileChanged(BOX)
    const overtaken = await land()
    const last = await land()

    expect(overtaken.destroyed).toHaveBeenCalledTimes(1)
    expect(first.destroyed).toHaveBeenCalledTimes(1)
    expect(last.destroyed).not.toHaveBeenCalled()
  })

  it('lands nowhere once its actor left or its view went: destroyed, never left at the root', async () => {
    const { scene, sync, land } = modelView()
    const crate = modelActor(CRATE)
    const box = modelActor(BOX)
    sync.sync(levelOf(crate, box))
    await settle()
    sync.sync(levelOf(box))
    const left = await land()
    expect(left.destroyed).toHaveBeenCalledTimes(1)

    sync.stop()
    const late = await land()
    expect(late.destroyed).toHaveBeenCalledTimes(1)
    expect(scene.children).not.toContain(late.model)
  })

  // Its view gone with its world, a read that failed said the model "could not be loaded".
  it('says nothing of a load that failed once its view went', async () => {
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    let fail: (error: Error) => void = () => undefined
    const models = { load: () => new Promise<LoadedModel>((_, reject) => (fail = reject)) }
    const root = engine.object.group()
    new engine.Scene().add(root)
    const sync = createLevelSync(engine, models, root, NO_ASSETS, { editor: true, world: NO_WORLD })
    sync.sync(levelOf(modelActor(CRATE)))
    await settle()

    sync.stop()
    fail(new Error('its device is gone'))
    await settle()
    expect(warned).not.toHaveBeenCalled()
  })
})

/** Every picture read from now on, its dispose heard. */
function pictures() {
  const read: { texture: Texture; freed: MockInstance<Texture['dispose']> }[] = []
  vi.spyOn(engine.loader, 'texture').mockImplementation(async () => {
    const texture = engine.texture.data(new Uint8Array(4), 1, 1)
    read.push({ texture, freed: vi.spyOn(texture, 'dispose') })
    return texture
  })
  return read
}

const wall = () => patchedActor(createActor('mesh', { shape: 'box' }), { material: { map: WALL } })

describe("a mesh's own pictures", () => {
  it('are freed once its actor is removed, after the next frame, which may still draw them', async () => {
    const { world, frame } = framedWorld()
    const read = pictures()
    const { sync } = view({ editor: true, world })
    sync.sync(levelOf(wall()))
    await settle()
    expect(read).toHaveLength(1)

    sync.sync(levelOf())
    expect(read[0]?.freed).not.toHaveBeenCalled()
    frame()
    expect(read[0]?.freed).toHaveBeenCalledTimes(1)
  })

  it('are freed once a new object of its actor took its place', async () => {
    const { world, frame } = framedWorld()
    const read = pictures()
    const { sync } = view({ editor: true, world })
    const mesh = wall()
    sync.sync(levelOf(mesh))
    await settle()

    sync.sync(levelOf({ ...createActor('group', {}), id: mesh.id }))
    await settle()
    frame()
    expect(read[0]?.freed).toHaveBeenCalledTimes(1)
  })

  it('of a new mesh overtaken before it was put in are freed at once, the last ones kept', async () => {
    const read = pictures()
    const { sync } = view({ editor: true, world: NO_WORLD })
    const group = createActor('group', {})
    sync.sync(levelOf(group))
    sync.sync(levelOf({ ...wall(), id: group.id }))
    sync.fileChanged(WALL)
    await settle()
    await settle()

    expect(read).toHaveLength(2)
    expect(read[0]?.freed).toHaveBeenCalledTimes(1)
    expect(read[1]?.freed).not.toHaveBeenCalled()
    expect(wornBy(sync.objectOf(group.id)).map).toBe(read[1]?.texture)
  })

  it('read after its mesh left are freed as they land', async () => {
    const { world, frame } = framedWorld()
    const read = pictures()
    const { sync } = view({ editor: true, world })
    sync.sync(levelOf(wall()))
    sync.sync(levelOf())
    frame()
    await settle()

    expect(read).toHaveLength(1)
    expect(read[0]?.freed).toHaveBeenCalledTimes(1)
  })
})

/** Views of levels whose meshes wear `Materials/White.mtlx`, read as a plain white material. */
const WHITE = 'Materials/White.mtlx'
const whiteFiles = {
  url: async (path: string) => path,
  read: async () => newMaterial({ color: '#ffffff', roughness: 0.5, metalness: 0 }),
}
const whiteView = (world = NO_WORLD) => {
  const scene = new engine.Scene()
  const root = engine.object.group()
  scene.add(root)
  return createLevelSync(engine, NO_MODELS, root, whiteFiles, { editor: true, world })
}
const wearing = (actor: Actor) => patchedActor(actor, { materialFile: WHITE })

describe("a mesh built anew, waiting to take its actor's place", () => {
  // A material file changed meanwhile let go of every wearer hung in no scene, this one too: the
  // mesh was put in without its file.
  it('keeps the material file it wears through a change of that file', async () => {
    const open = whiteView()
    const group = createActor('group', {})
    open.sync(levelOf(group))

    open.sync(levelOf({ ...wearing(createActor('mesh', { shape: 'box' })), id: group.id }))
    materialChanged(WHITE)
    await settle()
    await settle()

    const rebuilt = open.objectOf(group.id)
    if (!rebuilt || !isMesh(rebuilt)) throw new Error('the mesh built anew is in')
    expect(wornMaterial(rebuilt)?.path).toBe(WHITE)
  })
})

describe('a view closed', () => {
  // Its clear let go of every wearer hung in no scene: another view's mesh built anew, waiting to
  // take its actor's place, was put in without its material file.
  it("lets go of its own objects' material files, and of no other view's", async () => {
    const { world } = framedWorld()
    const open = whiteView()
    const closing = whiteView(world)
    const group = createActor('group', {})
    const crate = wearing(createActor('mesh', { shape: 'box' }))
    open.sync(levelOf(group))
    closing.sync(levelOf(crate))
    await settle()
    await settle()
    const own = vi.spyOn(wornBy(closing.objectOf(crate.id)), 'dispose')

    open.sync(levelOf({ ...wearing(createActor('mesh', { shape: 'box' })), id: group.id }))
    closing.close()
    await settle()
    await settle()

    expect(own).toHaveBeenCalledOnce()
    const rebuilt = open.objectOf(group.id)
    if (!rebuilt || !isMesh(rebuilt)) throw new Error('the mesh built anew is in')
    expect(wornMaterial(rebuilt)?.path).toBe(WHITE)
  })
})

describe('a mesh wearing a material file', () => {
  // The file's build was freed at once, while the mesh's own material waited for the next frame:
  // that frame, which may still draw the mesh taken out, drew it in a freed material.
  it("frees its file's build after the next frame, as its own material", async () => {
    const { world, frame } = framedWorld()
    const sync = whiteView(world)
    const crate = wearing(createActor('mesh', { shape: 'box' }))
    sync.sync(levelOf(crate))
    const own = wornBy(sync.objectOf(crate.id))
    await vi.waitFor(() => expect(wornBy(sync.objectOf(crate.id))).not.toBe(own))
    const freed = vi.spyOn(wornBy(sync.objectOf(crate.id)), 'dispose')

    sync.sync(levelOf())
    expect(freed).not.toHaveBeenCalled()
    frame()
    expect(freed).toHaveBeenCalledOnce()
  })
  // Its own material put back on, the file's build was freed at once: the next frame, which may
  // still draw the mesh as it stood, drew it in a freed material.
  it('frees the build of a file it wears no more after the next frame, its own back on', async () => {
    const { world, frame } = framedWorld()
    const sync = whiteView(world)
    const crate = wearing(createActor('mesh', { shape: 'box' }))
    sync.sync(levelOf(crate))
    const own = wornBy(sync.objectOf(crate.id))
    await vi.waitFor(() => expect(wornBy(sync.objectOf(crate.id))).not.toBe(own))
    const freed = vi.spyOn(wornBy(sync.objectOf(crate.id)), 'dispose')

    sync.sync(levelOf(patchedActor(crate, { materialFile: undefined })))
    expect(wornBy(sync.objectOf(crate.id))).toBe(own)
    expect(freed).not.toHaveBeenCalled()
    frame()
    expect(freed).toHaveBeenCalledOnce()
  })
})

describe('a mesh that leaves its material file in an edit of its own material', () => {
  // Its own material went on once its pictures were in, while the file's build was freed a frame
  // after the edit (an undo step): every frame between drew a freed material.
  it("keeps the file's build on until its own is in, then frees it after the next frame", async () => {
    let landPicture = () => {}
    const picture = new Promise<void>(resolve => (landPicture = resolve))
    vi.spyOn(engine.loader, 'texture').mockImplementation(async () => {
      await picture
      return engine.texture.data(new Uint8Array(4), 1, 1)
    })
    const { world, frame } = framedWorld()
    const sync = whiteView(world)
    const crate = wearing(createActor('mesh', { shape: 'box' }))
    sync.sync(levelOf(crate))
    const own = wornBy(sync.objectOf(crate.id))
    await vi.waitFor(() => expect(wornBy(sync.objectOf(crate.id))).not.toBe(own))
    const white = wornBy(sync.objectOf(crate.id))
    const freed = vi.spyOn(white, 'dispose')

    sync.sync(levelOf(patchedActor(crate, { materialFile: undefined, material: { map: WALL } })))
    frame()
    await settle()
    frame()
    expect(wornBy(sync.objectOf(crate.id))).toBe(white)
    expect(freed).not.toHaveBeenCalled()

    landPicture()
    await vi.waitFor(() => expect(wornBy(sync.objectOf(crate.id))).not.toBe(white))
    expect(freed).not.toHaveBeenCalled()
    frame()
    expect(freed).toHaveBeenCalledOnce()
  })
})

describe('a mesh whose own material is built again', () => {
  // The one it wore was freed, with its pictures, as the new one went on: a frame held on the
  // device still drew it.
  it('frees the one it wore after the next frame, which may still draw it', async () => {
    const { world, frame } = framedWorld()
    const read = pictures()
    const { sync } = view({ editor: true, world })
    const mesh = wall()
    sync.sync(levelOf(mesh))
    await settle()
    const before = wornBy(sync.objectOf(mesh.id))
    const freed = vi.spyOn(before, 'dispose')

    sync.fileChanged(WALL)
    await settle()
    expect(wornBy(sync.objectOf(mesh.id))).not.toBe(before)
    expect(freed).not.toHaveBeenCalled()
    expect(read[0]?.freed).not.toHaveBeenCalled()
    frame()
    expect(freed).toHaveBeenCalledOnce()
    expect(read[0]?.freed).toHaveBeenCalledOnce()
  })
})

describe('a mesh that wears another material file', () => {
  const RED = 'Materials/Red.mtlx'
  /** Views whose `Materials/Red.mtlx` is read once the test lets it, every other file at once. */
  const slowRed = () => {
    const { world, frame } = framedWorld()
    let landRed = () => {}
    const red = new Promise<void>(resolve => (landRed = resolve))
    const files = {
      url: async (path: string) => path,
      read: async (path: string) => {
        if (path === RED) await red
        const color = path === RED ? '#ff0000' : '#ffffff'
        return newMaterial({ color, roughness: 0.5, metalness: 0 })
      },
    }
    const scene = new engine.Scene()
    const root = engine.object.group()
    scene.add(root)
    const sync = createLevelSync(engine, NO_MODELS, root, files, { editor: true, world })
    return { sync, frame, landRed }
  }
  /** `crate` synced, wearing its white file once built: that material, its dispose heard. */
  const wornWhite = async (sync: ReturnType<typeof slowRed>['sync'], crate: Actor) => {
    sync.sync(levelOf(crate))
    const own = wornBy(sync.objectOf(crate.id))
    await vi.waitFor(() => expect(wornBy(sync.objectOf(crate.id))).not.toBe(own))
    const white = wornBy(sync.objectOf(crate.id))
    return { white, freed: vi.spyOn(white, 'dispose') }
  }

  // The file it wore was freed a frame after the change, while the mesh wore it until the new
  // file's build landed: every frame meanwhile drew a freed material.
  it('frees the one it wore once the new one is on, after the next frame', async () => {
    const { sync, frame, landRed } = slowRed()
    const crate = wearing(createActor('mesh', { shape: 'box' }))
    const { white, freed } = await wornWhite(sync, crate)

    sync.sync(levelOf(patchedActor(crate, { materialFile: RED })))
    await settle()
    frame()
    expect(wornBy(sync.objectOf(crate.id))).toBe(white)
    expect(freed).not.toHaveBeenCalled()

    landRed()
    await vi.waitFor(() => expect(wornBy(sync.objectOf(crate.id))).not.toBe(white))
    expect(freed).not.toHaveBeenCalled()
    frame()
    expect(freed).toHaveBeenCalledOnce()
    expect(wornMaterial(sync.objectOf(crate.id) ?? engine.object.group())?.path).toBe(RED)
  })

  it('frees the one it wore with it when it leaves before the new one is on', async () => {
    const { sync, frame, landRed } = slowRed()
    const crate = wearing(createActor('mesh', { shape: 'box' }))
    const { white, freed } = await wornWhite(sync, crate)
    const mesh = sync.objectOf(crate.id)

    sync.sync(levelOf(patchedActor(crate, { materialFile: RED })))
    sync.sync(levelOf())
    expect(freed).not.toHaveBeenCalled()
    frame()
    expect(freed).toHaveBeenCalledOnce()

    landRed()
    await settle()
    await settle()
    expect(wornBy(mesh)).toBe(white)
    expect(freed).toHaveBeenCalledOnce()
  })
})

describe('what hangs on a rig', () => {
  /** Where `object` stands in the world, as its parents place it now. */
  const worldOf = (object: Object3D | null): number[] => {
    if (!object) throw new Error('nothing drawn')
    const at = object.updateWorldMatrix(true, false).getWorldPosition(engine.math.vector3())
    return [at.x, at.y, at.z]
  }
  const near = (actual: readonly number[], expected: readonly number[]) =>
    expected.forEach((value, axis) => expect(actual[axis]).toBeCloseTo(value, 3))

  it('rides a camera rail’s mount as it moves along the rail, at its own transform', async () => {
    const { sync } = view({ editor: true, world: NO_WORLD })
    // `as`: the factory's rail, moved.
    let rail = patchedActor(createActor('cameraRail'), {
      transform: at([10, 0, 0]),
    }) as ActorOf<'cameraRail'>
    const camera = rigCamera(rail)
    sync.sync(levelOf(rail, camera))
    const lens = sync.objectOf(camera.id)
    near(worldOf(lens), [10, 1.6, 0])
    // `as`: the same rail, its mount moved.
    rail = patchedActor(rail, { mountPosition: 0.5 }) as ActorOf<'cameraRail'>
    sync.sync(levelOf(rail, camera))
    near(worldOf(lens), [10, 1.6, -2])
    expect([lens?.position.x, lens?.position.y, lens?.position.z]).toEqual([0, 1.6, 0])
    // Bent, its drawing built again: the camera rides the new one's mount, on the new curve.
    rail = patchedActor(rail, {
      points: [
        [0, 0, 0],
        [0, 0, -2],
        [0, 0, -8],
      ],
    }) as ActorOf<'cameraRail'>
    sync.sync(levelOf(rail, camera))
    await sync.idle()
    expect(sync.objectOf(camera.id)).toBe(lens)
    near(worldOf(lens), [10, 1.6, -4])
  })

  // Seen in review: bending a rail while a sequence's preview moved its mount put the camera back
  // at the document's mount position until the preview's next write.
  it('keeps the mount position a sequence wrote on a rail built again, the document unmoved', async () => {
    const { sync } = view({ editor: true, world: NO_WORLD })
    // `as`: the factory's rail.
    let rail = createActor('cameraRail') as ActorOf<'cameraRail'>
    const camera = rigCamera(rail)
    sync.sync(levelOf(rail, camera))
    const drawn = sync.objectOf(rail.id)
    const target = drawn && rigTarget(drawn, 'mountPosition')
    if (!target) throw new Error('no rail drawn')
    target.value = 0.5
    const lens = sync.objectOf(camera.id)
    near(worldOf(lens), [0, 1.6, -2])
    // `as`: the same rail, bent: its drawing built again.
    rail = patchedActor(rail, {
      points: [
        [0, 0, 0],
        [0, 0, -2],
        [0, 0, -8],
      ],
    }) as ActorOf<'cameraRail'>
    sync.sync(levelOf(rail, camera))
    await sync.idle()
    const built = sync.objectOf(rail.id)
    expect(built).not.toBe(drawn)
    expect(built && rigValueOf(built, 'mountPosition')).toBe(0.5)
    near(worldOf(lens), [0, 1.6, -4])
    // Moved by the document, it goes where the document says. `as`: the same rail, moved.
    rail = patchedActor(rail, { mountPosition: 0.25 }) as ActorOf<'cameraRail'>
    sync.sync(levelOf(rail, camera))
    near(worldOf(lens), [0, 1.6, -2])
  })

  it('swings a crane’s drawn arm and the camera on its mount as the arm moves, nothing rebuilt', () => {
    const { sync } = view({ editor: true, world: NO_WORLD })
    // `as`: the factory's crane.
    let crane = createActor('cameraCrane') as ActorOf<'cameraCrane'>
    const camera = rigCamera(crane)
    sync.sync(levelOf(crane, camera))
    const drawn = sync.objectOf(crane.id)
    if (!drawn) throw new Error('no crane drawn')
    /** How high the crane's own drawing reaches — its base and its arm, not what its mount holds. */
    const top = () => {
      drawn.updateWorldMatrix(true, true)
      const box = engine.math.box3()
      for (const part of drawn.children)
        if (part !== holderOf(drawn)) box.union(engine.math.box3().setFromObject(part))
      return box.max.y
    }
    near(worldOf(sync.objectOf(camera.id)), [0, 0.55, -5])
    expect(top()).toBeLessThan(1)
    // `as`: the same crane, its arm raised straight up.
    crane = patchedActor(crane, { armPitch: 90 }) as ActorOf<'cameraCrane'>
    sync.sync(levelOf(crane, camera))
    expect(sync.objectOf(crane.id)).toBe(drawn)
    near(worldOf(sync.objectOf(camera.id)), [0, 5.7, -0.15])
    expect(top()).toBeCloseTo(5.7, 3)
  })

  it('stands at an arm camera’s socket, its length and offset moving it', () => {
    const { sync } = view({ editor: false, world: NO_WORLD })
    let arm = patchedActor(createActor('armCamera'), { transform: at([0, 2, 0]) })
    const lens = { ...createActor('camera'), parentId: arm.id, transform: at([0.3, 0, 0]) }
    sync.sync(levelOf(arm, lens))
    near(worldOf(sync.objectOf(lens.id)), [0.3, 2, 4])
    arm = patchedActor(arm, { character: { armLength: 6, armOffset: [0, 0.5, 0] } })
    sync.sync(levelOf(arm, lens))
    near(worldOf(sync.objectOf(lens.id)), [0.3, 2.5, 6])
  })
})

// `undersideObjects.ts:497`: the engine reads what a compiled model does to the grass on its root.
describe('what a model does to the grass under it', () => {
  it('is written on the model as it lands, then in place as it is edited and undone', async () => {
    const { sync, land } = modelView()
    const rock = { ...modelActor(CRATE), engine: { object: { grassUnder: 'keep' } } }
    sync.sync(levelOf(rock))
    const { model } = await land()
    expect(model.grassUnder).toBe('keep')

    sync.sync(levelOf({ ...rock, engine: { object: { grassUnder: 'clear' } } }))
    expect(model.grassUnder).toBe('clear')
    // Taken away, as an undo does: what the model held as it landed, on the same model, none
    // loaded anew.
    sync.sync(levelOf({ ...rock, engine: {} }))
    await settle()
    expect(modelOf(sync, rock.id)).toBe(model)
    expect(model.grassUnder).toBe(engine.object.group().grassUnder)
    expect(model.grassUnder).not.toBe('clear')
  })

  it('takes whether it moves the same way: as it lands, edited in place, undone', async () => {
    const { sync, land } = modelView()
    const rock = { ...modelActor(CRATE), engine: { object: { mobility: 'movable' } } }
    sync.sync(levelOf(rock))
    const { model } = await land()
    expect(model.mobility).toBe('movable')

    sync.sync(levelOf({ ...rock, engine: { object: { mobility: 'static' } } }))
    expect(model.mobility).toBe('static')
    sync.sync(levelOf({ ...rock, engine: {} }))
    await settle()
    expect(modelOf(sync, rock.id)).toBe(model)
    expect(model.mobility).toBe(engine.object.group().mobility)
  })

  // `loadPriorityOf`: its meshes load by its root's priority where they hold none of their own.
  // What the editor writes on the root is read, the engine turning a word into its number.
  it('takes its load priority on its root as it lands, then in place, and none once taken away', async () => {
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const set = vi.spyOn(Reflect, 'set')
    const { sync, land } = modelView()
    const rock = { ...modelActor(CRATE), engine: { object: { loadPriority: 'high' } } }
    sync.sync(levelOf(rock))
    const { model } = await land()
    const written = () =>
      set.mock.calls.filter(([on, key]) => on === model && key === 'loadPriority').at(-1)?.[2]
    expect(written()).toBe('high')

    sync.sync(levelOf({ ...rock, engine: { object: { loadPriority: 200 } } }))
    expect(written()).toBe(200)
    // Taken away: none written, which follows its parent, never a number of its own.
    sync.sync(levelOf({ ...rock, engine: {} }))
    await settle()
    expect(modelOf(sync, rock.id)).toBe(model)
    expect(written()).toBeNull()
    expect(warned).not.toHaveBeenCalled()
  })

  // Written only once it lands, a `critical` model would stream at the 128 of none.
  it('asks its load priority of the load itself, and none where it holds none', async () => {
    const { sync, options } = modelView()
    const rock = { ...modelActor(CRATE), engine: { object: { loadPriority: 'critical' } } }
    const crate = modelActor(BOX)
    sync.sync(levelOf(rock, crate))
    await settle()
    expect(options).toEqual([{ priority: 'critical' }, undefined])
  })

  // The engine refuses a load asked off its scale whole: the model would never show.
  it('loads a model whose load priority is off the scale, without it', async () => {
    const { sync, options, land } = modelView()
    const rock = { ...modelActor(CRATE), engine: { object: { loadPriority: 300 } } }
    const pebble = { ...modelActor(BOX), engine: { object: { loadPriority: 'urgent' } } }
    sync.sync(levelOf(rock, pebble))
    await settle()
    expect(options).toEqual([undefined, undefined])
    const first = await land()
    const second = await land()
    expect(modelOf(sync, rock.id)).toBe(first.model)
    expect(modelOf(sync, pebble.id)).toBe(second.model)
  })
})

/** The compiled model hung under an actor's object. */
const modelOf = (sync: ReturnType<typeof createLevelSync>, id: string) => {
  const object = sync.objectOf(id)
  return object && modelIn(object)
}
