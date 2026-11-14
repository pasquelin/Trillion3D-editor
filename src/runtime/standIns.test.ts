import type { LoadedModel, Material, Object3D } from 'trillion3d'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { patchedActor } from '@/model/edits'
import { createActor, isCameraRig, rigCamera } from '@/model/factory'
import { newMaterial } from '@/model/materialAsset'
import { compiledModel, testEngine as engine } from '@/testing/engine-fixtures'
import { framedWorld } from '@/testing/world-fixtures'
import { isMesh } from './meshes'
import { holderOf } from './mounts'
import { createStandIns } from './standIns'

const settle = () => new Promise(resolve => setTimeout(resolve, 0))

/** Every material file reads as a plain white one. */
const FILES = {
  url: async (path: string) => path,
  read: async () => newMaterial({ color: '#ffffff', roughness: 0.5, metalness: 0 }),
}

/** A view's stand-ins, whose models land when the test says, each hung at the scene's root first,
 *  as `scene.load` hangs it; `landed` told as the view's own sync is. */
function previewed(landed?: () => void) {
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
    ...(landed ? { landed } : {}),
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
    expect(object?._alive).toBe(false)
    // After the next frame, which may still draw it.
    expect(freed).not.toHaveBeenCalled()
    frame()
    expect(freed).toHaveBeenCalledOnce()
    expect(standIns.objectOf(crate.id)).toBeNull()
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

  // A Spawned track at 0 left it drawn: the reference's spawnable is gone from the world then.
  it('leaves its view and comes back as its Spawned track says, given out all the while', () => {
    const { scene, standIns, world } = previewed()
    const [root] = scene.children
    const crate = createActor('mesh', { shape: 'box' })
    const { presence, detach } = standIns.add(crate)
    const object = standIns.objectOf(crate.id)
    const asked = vi.spyOn(world, 'invalidate')

    presence.spawned = false
    expect(object?.parent).toBeNull()
    expect(standIns.objectOf(crate.id)).toBe(object)
    expect(asked).toHaveBeenCalledOnce()
    presence.spawned = false
    expect(asked).toHaveBeenCalledOnce()
    presence.spawned = true
    expect(object?.parent).toBe(root)
    expect(presence.spawned).toBe(true)
    // Out of the view for good, it never comes back, whatever a sequence still binding it says.
    detach()
    presence.spawned = false
    presence.spawned = true
    expect(object?.parent).toBeNull()
  })

  // A sequence's own rail carries its own camera: the camera stood at the view's root, the rail's
  // mount carrying nothing.
  it('hangs on the mount of the one it hangs under, out with it, back hung on it', () => {
    const { scene, standIns } = previewed()
    const [root] = scene.children
    const rig = createActor('cameraRail')
    if (!isCameraRig(rig)) throw new Error('a camera rail is a camera rig')
    const camera = rigCamera(rig)
    const rail = standIns.add(rig)
    const lens = standIns.add(camera)
    const railNode = standIns.objectOf(rig.id)
    const lensNode = standIns.objectOf(camera.id)
    const mount = railNode ? holderOf(railNode) : null

    expect(mount).not.toBe(railNode)
    expect(lensNode?.parent).toBe(mount)
    rail.presence.spawned = false
    expect(railNode?.parent).toBeNull()
    expect(lensNode?.parent).toBe(mount)
    lens.presence.spawned = false
    lens.presence.spawned = true
    rail.presence.spawned = true
    expect(railNode?.parent).toBe(root)
    expect(lensNode?.parent).toBe(mount)
  })

  // Taken away, the rail destroyed the camera hung on it, whose own removal then refused.
  it('taken away, leaves what hangs on it whole, to go on its own', () => {
    const { standIns } = previewed()
    const rig = createActor('cameraRail')
    if (!isCameraRig(rig)) throw new Error('a camera rail is a camera rig')
    const lensActor = rigCamera(rig)
    const rail = standIns.add(rig)
    const lens = standIns.add(lensActor)
    const lensNode = standIns.objectOf(lensActor.id)

    rail.remove()
    expect(lensNode?._alive).toBe(true)
    expect(lensNode?.parent).toBeNull()
    expect(() => lens.remove()).not.toThrow()
    expect(lensNode?._alive).toBe(false)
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

  // Seen in a review: a stand-in built, or its model landed, during a preview in a display mode
  // that is not lit stayed in its own materials until the scene's next sync.
  it('tells the view it is built, once a task, and again as its model lands', async () => {
    const landed = vi.fn()
    const { standIns, land } = previewed(landed)
    const made = createActor('model', {})
    if (made.kind !== 'model') throw new Error('a model actor')
    const statue = { ...made, source: 'Models/Statue/manifest.json' }
    standIns.add(statue)
    standIns.add(createActor('mesh', { shape: 'box' }))
    expect(landed).not.toHaveBeenCalled()
    await Promise.resolve()
    expect(landed).toHaveBeenCalledOnce()

    await land()
    expect(landed).toHaveBeenCalledTimes(2)
    standIns.close()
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
    const { scene, standIns, land } = previewed()
    const made = createActor('model', {})
    if (made.kind !== 'model') throw new Error('a model actor')
    const statue = { ...made, source: 'Models/Statue/manifest.json' }
    standIns.add(statue)
    const object = standIns.objectOf(statue.id)
    await settle()

    standIns.close()
    expect(object?._alive).toBe(false)
    const late = await land()
    expect(late.destroyed).toHaveBeenCalledOnce()
    expect(scene.children).not.toContain(late.model)
  })

  // The first that refused to go stopped the clear: every later one stayed in a world that was
  // going, and each stayed listed.
  it('standing as its view closes, goes though another refuses, the refusal said after', async () => {
    const { standIns, land } = previewed()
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
    expect(refusing?._alive).toBe(false)
    expect(object?._alive).toBe(false)
    expect(standIns.objectOf(statue.id)).toBeNull()
    expect(standIns.objectOf(crate.id)).toBeNull()
  })
})
