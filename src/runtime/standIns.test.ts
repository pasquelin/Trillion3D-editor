import type { LoadedModel, Material, Object3D } from 'trillion3d'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { patchedActor } from '@/model/edits'
import { createActor } from '@/model/factory'
import { newMaterial } from '@/model/materialAsset'
import { compiledModel, testEngine as engine } from '@/testing/engine-fixtures'
import { framedWorld } from '@/testing/world-fixtures'
import { isMesh } from './actors'
import { createStandIns } from './standIns'

const settle = () => new Promise(resolve => setTimeout(resolve, 0))

/** Every material file reads as a plain white one. */
const FILES = {
  url: async (path: string) => path,
  read: async () => newMaterial({ color: '#ffffff', roughness: 0.5, metalness: 0 }),
}

/** A view's stand-ins, whose models land when the test says, each hung at the scene's root first,
 *  as `scene.load` hangs it. */
function previewed() {
  const scene = new engine.Scene()
  const root = engine.object.group()
  scene.add(root)
  const asked: ((model: LoadedModel) => void)[] = []
  const models = { load: () => new Promise<LoadedModel>(resolve => asked.push(resolve)) }
  const { world, frame } = framedWorld()
  const standIns = createStandIns({
    engine,
    scene: models,
    parent: root,
    assets: FILES,
    options: { editor: true, world },
  })
  const land = async () => {
    await settle()
    const one = compiledModel()
    scene.add(one.model)
    asked.shift()?.(one.model)
    await settle()
    return one
  }
  return { scene, standIns, land, world, frame }
}

function wornBy(object: Object3D | null): Material {
  const material = object && isMesh(object) ? object.material : null
  if (!material || Array.isArray(material)) throw new Error('not a mesh wearing one material')
  return material
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe("a sequence's spawnable a view previews", () => {
  // Its node was never destroyed, and the material file it wore stayed worn: built again on every
  // later edit of the file, for a mesh no one would see again.
  it('goes whole once taken away: its node, and the material file it wears', async () => {
    const { standIns, frame } = previewed()
    const crate = patchedActor(createActor('mesh', { shape: 'box' }), {
      materialFile: 'Materials/White.mtlx',
    })
    const { remove } = standIns.add(crate)
    const object = standIns.objectOf(crate.id)
    await settle()
    await settle()
    const freed = vi.spyOn(wornBy(object), 'dispose')

    remove()
    // Out of the scene at once; after the next frame, which may still draw it, the rest.
    expect(object?.parent).toBeNull()
    expect(freed).not.toHaveBeenCalled()
    frame()
    expect(freed).toHaveBeenCalledOnce()
    expect(object?._alive).toBe(false)
    expect(standIns.objectOf(crate.id)).toBeNull()
  })

  // Destroyed at once, its node still stood apart in the world's last frame — a camera of the
  // view hid its marker —: the engine walked it on the next one and stopped drawing for good.
  // The page hidden, no frame drawn: the second's timer let its own material go, and its node with
  // it, still apart in the engine's last frame.
  it('lets its own material go on the second, its node on a frame alone', () => {
    vi.useFakeTimers()
    try {
      const { standIns, frame } = previewed()
      const crate = createActor('mesh', { shape: 'box' })
      const { remove } = standIns.add(crate)
      const object = standIns.objectOf(crate.id)
      const freed = vi.spyOn(wornBy(object), 'dispose')

      remove()
      vi.advanceTimersByTime(1000)

      expect(freed).toHaveBeenCalledOnce()
      expect(object?._alive).toBe(true)
      frame()
      expect(object?._alive).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps its node alive until the next frame, out of the scene', () => {
    const { standIns, frame } = previewed()
    const camera = createActor('camera')
    const { remove } = standIns.add(camera)
    const object = standIns.objectOf(camera.id)

    remove()

    expect(object?._alive).toBe(true)
    expect(object?.parent).toBeNull()
    frame()
    expect(object?._alive).toBe(false)
  })

  // A sequence made again on a frame after its view closed built its spawnable under the world gone,
  // and the material file it wore was worn on with nothing to let it go.
  it('builds nothing once its view closed, and what it hands back takes nothing away', () => {
    const { scene, standIns, world } = previewed()
    const asked = vi.spyOn(world, 'invalidate')
    const crate = patchedActor(createActor('mesh', { shape: 'box' }), {
      materialFile: 'Materials/White.mtlx',
    })
    standIns.close()

    const late = standIns.add(crate)
    expect(standIns.objectOf(crate.id)).toBeNull()
    // Under the view's root, the scene's only child, as a stand-in is hung.
    expect(scene.children[0]?.children).toEqual([])
    expect(asked).not.toHaveBeenCalled()
    late.detach()
    late.remove()
    expect(asked).not.toHaveBeenCalled()
  })

  // Taken away by a sequence once its view had closed, it asked the world gone for a frame.
  it('asks its view for a frame as it comes and goes, and none once the view closed', () => {
    const { standIns, world } = previewed()
    const asked = vi.spyOn(world, 'invalidate')
    const { remove } = standIns.add(createActor('mesh', { shape: 'box' }))
    expect(asked).toHaveBeenCalled()
    asked.mockClear()
    remove()
    expect(asked).toHaveBeenCalled()

    const late = standIns.add(createActor('mesh', { shape: 'sphere' }))
    standIns.close()
    asked.mockClear()
    late.remove()
    expect(asked).not.toHaveBeenCalled()
  })

  // Its model refused to go: the stand-in stayed listed, its destroyed node given out to the
  // sequence that asked for it again.
  it('taken away though it refuses to go, is given out no more', async () => {
    const { standIns, land } = previewed()
    const made = createActor('model', {})
    if (made.kind !== 'model') throw new Error('a model actor')
    const statue = { ...made, source: 'Models/Statue/manifest.json' }
    const { remove } = standIns.add(statue)
    const landed = await land()
    landed.destroyed.mockImplementationOnce(() => {
      throw new Error('model refused')
    })

    expect(() => remove()).toThrow('model refused')
    expect(standIns.objectOf(statue.id)).toBeNull()
  })

  // Left standing as its view closed, it stayed in a world that was gone, and a model landing
  // later was hung on it.
  it('standing as its view closes, goes, a model landing after destroyed', async () => {
    const { scene, standIns, land, frame } = previewed()
    const made = createActor('model', {})
    if (made.kind !== 'model') throw new Error('a model actor')
    const statue = { ...made, source: 'Models/Statue/manifest.json' }
    standIns.add(statue)
    const object = standIns.objectOf(statue.id)
    await settle()

    standIns.close()
    expect(object?.parent).toBeNull()
    frame()
    expect(object?._alive).toBe(false)
    const late = await land()
    expect(late.destroyed).toHaveBeenCalledOnce()
    expect(scene.children).not.toContain(late.model)
  })

  // The first that refused to go stopped the clear: every later one stayed in a world that was
  // going, and each stayed listed.
  it('standing as its view closes, goes though another refuses, the refusal said after', async () => {
    const { standIns, land, frame } = previewed()
    const made = createActor('model', {})
    if (made.kind !== 'model') throw new Error('a model actor')
    const statue = { ...made, source: 'Models/Statue/manifest.json' }
    const crate = createActor('mesh', { shape: 'box' })
    standIns.add(statue)
    standIns.add(crate)
    const landed = await land()
    landed.destroyed.mockImplementationOnce(() => {
      throw new Error('model refused')
    })
    const refusing = standIns.objectOf(statue.id)
    const object = standIns.objectOf(crate.id)

    expect(() => standIns.close()).toThrow('model refused')
    frame()
    expect(refusing?._alive).toBe(false)
    expect(object?._alive).toBe(false)
    expect(standIns.objectOf(statue.id)).toBeNull()
    expect(standIns.objectOf(crate.id)).toBeNull()
  })
})
