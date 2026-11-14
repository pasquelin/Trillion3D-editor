import { describe, expect, it, vi } from 'vitest'
import type { Camera, Object3D } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { createActor } from '@/model/factory'
import { emptySequence } from '@/model/sequence'
import { aimsOf, createCutCameras } from './sequenceCameras'
import { composeSequence } from './sequenceCompose'

/** A camera as the cut cameras pose it. */
const fakeCamera = () => ({
  fov: 60,
  position: { set: vi.fn() },
  quaternion: { set: vi.fn() },
  updateMatrixWorld: vi.fn(),
  add: vi.fn(),
})

/** What the engine writes a pose into. */
type Writes = { set(...values: number[]): void }

describe('the cameras a sequence’s cuts look through', () => {
  const actor = createActor('camera', { name: 'Cam' })

  function setup() {
    const made = fakeCamera()
    const object = {
      updateWorldMatrix: vi.fn(),
      // The engine writes the pose into the vector it is given: the camera's own.
      getWorldPosition: vi.fn((out: Writes) => out.set(1, 2, 3)),
      getWorldQuaternion: vi.fn((out: Writes) => out.set(0, 0.5, 0, 0.5)),
      scale: { x: 4, y: 4, z: 4 },
    }
    // `as`: the stand-ins carry only the members the cut cameras touch.
    const engine = { camera: { perspective: () => made } } as unknown as Engine
    const cameras = createCutCameras(
      engine,
      () => ({ actor, object: object as unknown as Object3D }),
      composeSequence(emptySequence('custom', 'lvl'), () => null),
    )
    return { made, object, cameras }
  }

  it('stands where the actor does, by its world position and rotation, scale left out', () => {
    const { made, object, cameras } = setup()
    // `as`: the stand-in is the camera the engine would make.
    const camera = cameras.camera(actor.id) as unknown as typeof made
    expect(camera).toBe(made)
    expect(made.position.set).toHaveBeenLastCalledWith(1, 2, 3)
    expect(made.quaternion.set).toHaveBeenLastCalledWith(0, 0.5, 0, 0.5)
    // Not hung under the actor's node: its scale (or a parent's) would skew the view.
    expect(made.add).not.toHaveBeenCalled()
    expect(object.scale.x).toBe(4)
  })

  it('follows the actor as the scripts move it: the camera on air only', () => {
    const { made, object, cameras } = setup()
    // `as`: the stand-in is the camera the engine would make.
    const camera = cameras.camera(actor.id) as unknown as Camera
    object.getWorldPosition.mockImplementation((out: Writes) => out.set(5, 5, 5))
    cameras.follow(camera)
    expect(made.position.set).toHaveBeenLastCalledWith(5, 5, 5)
    // A camera that is not ours is left where it is.
    made.position.set.mockClear()
    // `as`: the game's own camera, which these cameras never made.
    cameras.follow({} as unknown as Camera)
    expect(made.position.set).not.toHaveBeenCalled()
  })

  // A spawnable out of the world still has its node: the view turned to where it last stood.
  it('leaves a camera as keyed while its target is out of the world, and aims once it is back', () => {
    const { made, object } = setup()
    const lookAt = vi.fn()
    const vector = { set: () => vector, applyQuaternion: () => vector, add: () => vector }
    const target = {
      updateWorldMatrix: vi.fn(),
      getWorldPosition: () => vector,
      getWorldQuaternion: vi.fn(),
    }
    const crate = createActor('mesh', { name: 'Crate' })
    const presence = { spawned: false }
    // `as`: the stand-ins carry only the members an aim touches.
    const engine = {
      camera: { perspective: () => ({ ...made, lookAt }) },
      math: { vector3: () => vector, quaternion: () => ({}) },
    } as unknown as Engine
    const bound = (id: string) =>
      id === actor.id
        ? { actor, object: object as unknown as Object3D }
        : { actor: crate, object: target as unknown as Object3D, presence }
    const looking = composeSequence(
      {
        ...emptySequence('custom', 'lvl'),
        bindings: [
          {
            id: 'b-cam',
            actorId: actor.id,
            name: actor.name,
            tracks: [],
            lookAt: { bindingId: 'b-crate' },
          },
          { id: 'b-crate', actorId: crate.id, name: crate.name, tracks: [] },
        ],
      },
      () => null,
    )
    const cameras = createCutCameras(engine, bound, looking)
    const camera = cameras.camera(actor.id)
    expect(lookAt).not.toHaveBeenCalled()
    presence.spawned = true
    if (camera) cameras.follow(camera)
    expect(lookAt).toHaveBeenCalledOnce()
  })

  // Its node hangs on the one out of the world, posed where that one would stand: no place to aim.
  it('leaves a camera as keyed while its target is out of the world with the one it hangs under', () => {
    const { made, object } = setup()
    const lookAt = vi.fn()
    const vector = { set: () => vector, applyQuaternion: () => vector, add: () => vector }
    const target = {
      updateWorldMatrix: vi.fn(),
      getWorldPosition: () => vector,
      getWorldQuaternion: vi.fn(),
    }
    const rig = createActor('cameraRail', { name: 'Rail' })
    const crate = { ...createActor('mesh', { name: 'Crate' }), parentId: rig.id }
    const rail = { spawned: false }
    // `as`: the stand-ins carry only the members an aim touches.
    const engine = {
      camera: { perspective: () => ({ ...made, lookAt }) },
      math: { vector3: () => vector, quaternion: () => ({}) },
    } as unknown as Engine
    const bound = (id: string) =>
      id === actor.id
        ? { actor, object: object as unknown as Object3D }
        : id === rig.id
          ? { actor: rig, object: target as unknown as Object3D, presence: rail }
          : { actor: crate, object: target as unknown as Object3D, presence: { spawned: true } }
    const looking = composeSequence(
      {
        ...emptySequence('custom', 'lvl'),
        bindings: [
          {
            id: 'b-cam',
            actorId: actor.id,
            name: actor.name,
            tracks: [],
            lookAt: { bindingId: 'b-crate' },
          },
          { id: 'b-rig', actorId: rig.id, name: rig.name, tracks: [], spawn: rig },
          { id: 'b-crate', actorId: crate.id, name: crate.name, tracks: [], spawn: crate },
        ],
      },
      () => null,
    )
    const cameras = createCutCameras(engine, bound, looking)
    const camera = cameras.camera(actor.id)
    expect(lookAt).not.toHaveBeenCalled()
    rail.spawned = true
    if (camera) cameras.follow(camera)
    expect(lookAt).toHaveBeenCalledOnce()
  })

  it('knows its own cameras, and lets them go', () => {
    const { made, cameras } = setup()
    // `as`: the stand-in is the camera the engine would make.
    const camera = cameras.camera(actor.id) as unknown as Camera
    expect(cameras.has(camera)).toBe(true)
    expect(cameras.has(made as unknown as Camera)).toBe(true)
    cameras.dispose()
    expect(cameras.has(camera)).toBe(false)
  })
})

describe('a camera binding’s aim', () => {
  it('names the actor its focus tracks by the binding it focuses on, the point on it beside', () => {
    const cam = createActor('camera', { name: 'Cam' })
    const enemy = createActor('mesh', { name: 'Enemy' })
    const composed = composeSequence(
      {
        ...emptySequence('custom', 'lvl'),
        bindings: [
          {
            id: 'b-cam',
            actorId: cam.id,
            name: cam.name,
            tracks: [],
            focusOn: { bindingId: 'b-enemy', offset: [0, 1, 0] },
          },
          { id: 'b-enemy', actorId: enemy.id, name: enemy.name, tracks: [] },
        ],
      },
      () => null,
    )

    expect(aimsOf(composed).get(cam.id)).toEqual({
      lookAt: null,
      follow: null,
      focus: { actorId: enemy.id, offset: [0, 1, 0] },
    })
  })
})
