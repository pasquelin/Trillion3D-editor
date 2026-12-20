import type {
  Camera,
  DepthOfField,
  EffectPass,
  Object3D,
  Sequence as EngineSequence,
  SequenceSpec,
  World,
} from 'trillion3d'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { filmCamera } from '@/engine/loadEngine'
import { createActor, newId } from '@/model/factory'
import type { Actor, ActorOf } from '@/model/level'
import { emptySequence, type Sequence, type TrackKind } from '@/model/sequence'
import { ensureTrack, setKeys } from '@/model/sequenceEdits'
import { SECOND } from '@shared/domain/time'
import { testEngine } from '@/testing/engine-fixtures'
import { createCameraFocus, focusingCamera, trackActorFocus, type Tracking } from './cameraFocus'
import { createBlendCamera } from './cutBlend'
import { dressCine, lensOf } from './lens'
import { createPost } from './post'
import { createCutCameras } from './sequenceCameras'
import { composeSequence } from './sequenceCompose'
import { specOf } from './sequenceSpec'

/**
 * A camera's focus on the world's one depth of field, on the engine's own pass, cameras and nodes:
 * the camera on air lays its focus over the level's, and the level's comes back whole.
 */

/** The image a post writes: its passes, on the engine's own; the rest of the world untouched. */
function image() {
  const passes: EffectPass[] = []
  const world = {
    exposure: 1,
    toneMapping: 'filmic',
    vignette: 0.4,
    sharpness: 0,
    effects: {
      passes,
      blendables: new testEngine.Blendables(),
      add: (pass: EffectPass) => void passes.push(pass),
      remove: (pass: EffectPass) => void passes.splice(passes.indexOf(pass), 1),
    },
  }
  // `as`: a post reads and writes these members of a world alone.
  const post = createPost(testEngine, world as unknown as World)
  const lens = () => passes.find((pass): pass is DepthOfField => pass.kind === 'depthOfField')
  return { post, passes, lens, focus: createCameraFocus(testEngine, post) }
}

const camera = (patch: Partial<ActorOf<'camera'>>): ActorOf<'camera'> => {
  const made = createActor('camera')
  if (made.kind !== 'camera') throw new Error('a camera actor')
  return { ...made, ...patch }
}

/** `actor`'s film camera at the origin, looking down −Z, tracking as it says. */
function onAir(actor: ActorOf<'camera'>, target: Tracking['target'] = () => null): Camera {
  const eye = filmCamera()
  dressCine(eye, actor)
  trackActorFocus(eye, actor, target)
  return eye
}

/** An actor's node standing at `z`, metres down the view, under `parent`, in a world's scene. */
function standing(z: number): { node: Object3D; parent: Object3D } {
  const scene = new testEngine.Scene()
  const parent = testEngine.object.group()
  const node = testEngine.object.group()
  scene.add(parent)
  parent.add(node)
  node.position.set(0, 0, z)
  return { node, parent }
}

const FRAME = 1 / 60

describe("a film camera's focus on the world's depth of field", () => {
  it("hands the pass its lens over the level's, and gives the level's back whole", () => {
    const { post, lens, focus } = image()
    post.apply({ depthOfField: { focusDistance: 5, aperture: 8, depthBlurRadius: 2 } })
    const pass = lens()
    if (!pass) throw new Error('the level makes its pass')
    const level = { ...pass.values }
    const cine = { focusMethod: 'manual', focusDistance: 3, aperture: 2, bladeCount: 9 }

    focus.step(onAir(camera({ cine })), FRAME)

    expect(lens()).toBe(pass)
    expect(pass.values).toMatchObject({
      focusDistance: 3,
      aperture: 2,
      bladeCount: 9,
      // The engine's film camera hands its film and its widest aperture.
      sensorWidth: 23.76,
      minAperture: 1.2,
      // What the camera leaves is the level's.
      depthBlurRadius: 2,
    })

    focus.step(testEngine.camera.perspective(), FRAME)

    expect(lens()).toBe(pass)
    expect(pass.values).toEqual(level)
  })

  it('makes a pass for a level that has none, and takes it away with the focus', () => {
    const { passes, lens, focus } = image()
    const eye = onAir(camera({ cine: { focusMethod: 'manual' } }))

    focus.step(eye, FRAME)

    // The engine's manual focus where the lens names none.
    expect(lens()?.focusDistance).toBe(1000)
    focus.release()
    expect(passes).toEqual([])
    expect(focusingCamera(eye)?.depthOfField).toBeNull()
  })

  it("keeps its focus over the level's as the level's post is written again", () => {
    const { post, lens, focus } = image()
    post.apply({ depthOfField: { focusDistance: 5 } })
    focus.step(onAir(camera({ cine: { focusMethod: 'manual', focusDistance: 3 } })), FRAME)

    post.apply({ depthOfField: { focusDistance: 6, depthBlurRadius: 1 } })

    expect(lens()?.values).toMatchObject({ focusDistance: 3, depthBlurRadius: 1 })
    focus.release()
    expect(lens()?.values).toMatchObject({ focusDistance: 6, aperture: 4 })
  })

  it('focuses nothing of its own for a plain camera, nor a cine one that hands nothing', () => {
    const { passes, focus } = image()

    focus.step(onAir(camera({ cine: { focusDistance: 3 } })), FRAME)
    focus.step(testEngine.camera.perspective(), FRAME)

    expect(passes).toEqual([])
  })

  it("turns off the level's depth of field while a disabled focus is on air, and no other", () => {
    const { post, passes, lens, focus } = image()
    const eye = onAir(camera({ cine: { focusMethod: 'disable' } }))

    focus.step(eye, FRAME)
    expect(passes).toEqual([])

    post.apply({ depthOfField: { focusDistance: 5 } })
    focus.step(eye, FRAME)
    expect(lens()?.focusDistance).toBe(0)
    focus.step(null, FRAME)
    expect(lens()?.focusDistance).toBe(5)
  })

  // Each change of camera wrote the level's pass again over what a script had written in it.
  it("gives back what a script wrote in the level's pass once a shot that focuses leaves", () => {
    const { post, lens, focus } = image()
    post.apply({ depthOfField: { focusDistance: 5, aperture: 8 } })
    const pass = post.handle.depthOfField
    if (!pass) throw new Error('the level makes its pass')
    pass.focusDistance = 12
    pass.aperture = 3

    focus.step(onAir(camera({ cine: { focusMethod: 'manual', focusDistance: 2 } })), FRAME)
    expect(lens()?.focusDistance).toBe(2)
    focus.step(testEngine.camera.perspective(), FRAME)

    expect(lens()).toBe(pass)
    expect(lens()).toMatchObject({ focusDistance: 12, aperture: 3 })
  })

  it("hands scripts no pass on a level without one, the one made for a shot's focus aside", () => {
    const { post, lens, focus } = image()

    focus.step(onAir(camera({ cine: { focusMethod: 'manual' } })), FRAME)

    expect(lens()).toBeDefined()
    expect(post.handle.depthOfField).toBeNull()
  })

  // A sequence's track of its focus method switches it on air.
  it('takes the pass, or gives it back, as its method changes on air', () => {
    const { passes, lens, focus } = image()
    const eye = onAir(camera({ cine: { focusMethod: 'disable', focusDistance: 4 } }))
    focus.step(eye, FRAME)

    const lensed = focusingCamera(eye)
    if (!lensed) throw new Error('a film camera')
    lensed.focusMethod = 'manual'
    focus.step(eye, FRAME)
    expect(lens()?.focusDistance).toBe(4)

    lensed.focusMethod = 'doNotOverride'
    focus.step(eye, FRAME)
    expect(passes).toEqual([])
  })
})

describe('a tracked focus', () => {
  const tracking = (patch: Partial<ActorOf<'camera'>> = {}) =>
    camera({ cine: { focusMethod: 'tracking', focusDistance: 7 }, focusActor: 'hero', ...patch })

  it('measures the tracked point along the view, at every frame', () => {
    const { lens, focus } = image()
    const { node } = standing(-10)
    const eye = onAir(tracking({ focusOffset: [0, 1.6, 0] }), id => (id === 'hero' ? node : null))

    focus.step(eye, FRAME)
    expect(lens()?.focusDistance).toBeCloseTo(10)

    node.position.set(3, 0, -6)
    focus.step(eye, FRAME)
    // Along the view only: the plane in focus faces the lens.
    expect(lens()?.focusDistance).toBeCloseTo(6)
  })

  it('eases to a new distance at its speed, and at once where the head stands', () => {
    const { lens, focus } = image()
    const { node } = standing(-10)
    const eye = onAir(tracking({ focusSmoothing: 2 }), () => node)
    focus.step(eye, FRAME)

    node.position.z = -6
    focus.step(eye, 0.25)
    expect(lens()?.focusDistance).toBeCloseTo(8)
    focus.step(eye, Number.POSITIVE_INFINITY)
    expect(lens()?.focusDistance).toBeCloseTo(6)
  })

  it('keeps the last distance while the actor plays nothing, and starts from its own', () => {
    const { lens, focus } = image()
    const { node, parent } = standing(-10)
    let found: Object3D | null = null
    const eye = onAir(tracking(), () => found)

    // Not found yet: the distance it names.
    focus.step(eye, FRAME)
    expect(lens()?.focusDistance).toBe(7)

    found = node
    focus.step(eye, FRAME)
    expect(lens()?.focusDistance).toBeCloseTo(10)

    // Out of the world: it hangs from nothing.
    parent.remove(node)
    node.position.z = -2
    focus.step(eye, FRAME)
    expect(lens()?.focusDistance).toBeCloseTo(10)
  })

  // Still hung on its parent, it was measured where the one out of the world left it.
  it('keeps the last distance while the actor is out of the world with the one it hangs under', () => {
    const { lens, focus } = image()
    const { node, parent } = standing(-10)
    const box = testEngine.object.group()
    node.add(box)
    const eye = onAir(tracking(), () => box)
    focus.step(eye, FRAME)
    expect(lens()?.focusDistance).toBeCloseTo(10)

    parent.remove(node)
    node.position.z = -2
    focus.step(eye, FRAME)
    expect(lens()?.focusDistance).toBeCloseTo(10)
  })

  // The engine holds a focus to the lens' nearest: asked nearer, the camera was written each frame.
  it('focuses a point behind the lens at its nearest, written once', () => {
    const { focus } = image()
    const { node } = standing(4)
    const eye = onAir(tracking(), () => node)
    const lensed = focusingCamera(eye)
    if (!lensed) throw new Error('a film camera')
    focus.step(eye, FRAME)
    expect(lensed.focusDistance).toBe(lensed.minimumFocusDistance / 1000)

    const written = vi.spyOn(lensed, 'focusDistance', 'set')
    focus.step(eye, FRAME)
    focus.step(eye, FRAME)
    expect(written).not.toHaveBeenCalled()
  })

  // Found once and kept, the node an edit had built anew left the focus where the old one stood.
  it('finds the actor a cut camera tracks again once its node is built anew', () => {
    const cam = tracking()
    const hero = createActor('mesh', { name: 'Hero' })
    const first = standing(-10)
    const second = standing(-4)
    let built = first.node
    const cameras = createCutCameras(
      testEngine,
      id =>
        id === cam.id
          ? { actor: cam, object: testEngine.object.group() }
          : id === 'hero'
            ? { actor: hero, object: built }
            : null,
      composeSequence(emptySequence('custom', 'lvl'), () => null),
    )
    const eye = cameras.camera(cam.id)
    if (!eye) throw new Error('a cut camera for the camera actor')
    const { lens, focus } = image()
    focus.step(eye, FRAME)
    expect(lens()?.focusDistance).toBeCloseTo(10)

    first.node.removeFromParent()
    built = second.node
    focus.step(eye, FRAME)
    expect(lens()?.focusDistance).toBeCloseTo(4)
  })
})

describe('a blend between two shots', () => {
  it("wears the nearer shot's focus, as it wears its look", () => {
    const from = onAir(camera({ cine: { focusMethod: 'manual', focusDistance: 2 } }))
    const to = onAir(camera({ cine: { focusMethod: 'manual', focusDistance: 9 } }))
    const blender = createBlendCamera(testEngine)

    expect(focusingCamera(blender.pose(from, to, 0.2))).toBe(from)
    expect(focusingCamera(blender.pose(from, to, 0.8))).toBe(to)
  })
})

/**
 * A sequence's lens on the engine's own sequence player, read from the engine checkout (the tests
 * skip where it is not there): its keys written on the film camera its cuts look through, which
 * hands them the world's depth of field.
 */
let played: ((spec: SequenceSpec) => EngineSequence) | null = null

// The engine's own modules, transformed from source: a few seconds alone, past the default 10 s
// of a hook when the whole suite loads the machine: given their own time, never a timeout.
beforeAll(async () => {
  const base = '../../.engine/packages/sdk-core/src/world'
  const load = (path: string): Promise<Record<string, unknown> | null> =>
    import(/* @vite-ignore */ `${base}/${path}`).catch(() => null)
  const [tracks, object] = await Promise.all([
    load('sequence/sequenceTracks.ts'),
    load('object/object3d.ts'),
  ])
  if (!tracks || !object) return
  // `as`: the engine's own modules, typed by the members this test calls.
  const { createSequence, Object3D: Root } = { ...tracks, ...object } as {
    createSequence: (root: Object3D, spec: SequenceSpec) => EngineSequence
    Object3D: new () => Object3D
  }
  played = spec => createSequence(new Root(), spec)
}, 60_000)

/** The film camera's `field`, as a sequence's field track keys it. */
const lensKind = (field: string): TrackKind => ({
  property: 'field',
  target: 'camera',
  field,
  type: 'number',
})

/** `sequence` with `kind` of `actor` keyed linearly from `from` at 0 s to `to` at 2 s. */
function keyed(sequence: Sequence, actor: Actor, kind: TrackKind, from: number, to: number) {
  const made = ensureTrack(sequence, actor, kind, newId)
  const first = setKeys(made.sequence, made.trackId, 0, [from], 'linear')
  return setKeys(first, made.trackId, 2 * SECOND, [to], 'linear')
}

/** The sequence made on the engine, its cut cameras made for the actors `nodes` stands. */
async function playedOn(sequence: Sequence, nodes: ReadonlyMap<Actor, Object3D>) {
  const play = played
  if (!play) return null
  const composed = composeSequence(sequence, () => null)
  const bound = (id: string) => {
    const actor = [...nodes.keys()].find(one => one.id === id)
    const object = actor && nodes.get(actor)
    return actor && object ? { actor, object } : null
  }
  const cameras = createCutCameras(testEngine, bound, composed)
  const spec = await specOf(composed, {
    bound,
    camera: id => cameras.camera(id),
    completion: 'keep',
    model: () => null,
    voice: () => null,
  })
  return { sequence: play(spec), camera: (id: string) => cameras.camera(id) }
}

describe("a sequence's keys of a camera's lens", () => {
  it('pull a zoom through the focal length of a camera without one, its film camera', async ctx => {
    const cam = camera({ fov: 50 })
    const sequence = keyed(emptySequence('custom', 'lvl'), cam, lensKind('focalLength'), 35, 70)
    const made = await playedOn(sequence, new Map([[cam, testEngine.object.group()]]))
    if (!made) return ctx.skip()
    const eye = made.camera(cam.id)

    made.sequence.seek(1)
    expect(eye?.fov).toBeCloseTo(lensOf(camera({ cine: { focalLength: 52.5 } })).fov, 6)
    made.sequence.seek(2)
    expect(eye?.fov).toBeCloseTo(lensOf(camera({ cine: { focalLength: 70 } })).fov, 6)
    made.sequence.dispose()
  })

  it('pull the focus and open the aperture of a camera that focuses by hand', async ctx => {
    const cam = camera({ cine: { focusMethod: 'manual', focusDistance: 10 } })
    const pulled = keyed(emptySequence('custom', 'lvl'), cam, lensKind('focusDistance'), 2, 10)
    const made = await playedOn(
      keyed(pulled, cam, lensKind('aperture'), 4, 2),
      new Map([[cam, testEngine.object.group()]]),
    )
    if (!made) return ctx.skip()
    const eye = made.camera(cam.id)
    if (!eye) throw new Error('a cut camera for the camera actor')
    const { lens, focus } = image()

    made.sequence.seek(1)
    focus.step(eye, FRAME)
    expect(lens()?.focusDistance).toBeCloseTo(6)
    expect(lens()?.aperture).toBeCloseTo(3)
    // The head moves on: the camera hands the same pass its new distance and f-stop.
    made.sequence.seek(2)
    focus.step(eye, FRAME)
    expect(lens()?.focusDistance).toBeCloseTo(10)
    expect(lens()?.aperture).toBeCloseTo(2)
    made.sequence.dispose()
  })

  it('hand no focus from a camera that hands the depth of field nothing', async ctx => {
    const cam = camera({ cine: { focusDistance: 10 } })
    const made = await playedOn(
      keyed(emptySequence('custom', 'lvl'), cam, lensKind('focusDistance'), 2, 10),
      new Map([[cam, testEngine.object.group()]]),
    )
    if (!made) return ctx.skip()
    const eye = made.camera(cam.id)
    if (!eye) throw new Error('a cut camera for the camera actor')
    const { passes, focus } = image()

    made.sequence.seek(1)
    focus.step(eye, FRAME)
    expect(passes).toEqual([])
    made.sequence.dispose()
  })
})

describe("a sequence's camera focused on another binding", () => {
  it('keeps the bound actor in focus as it moves, whatever method the camera names', async ctx => {
    const cam = camera({})
    const enemy = createActor('mesh', { name: 'Enemy' })
    const { node } = standing(-8)
    const sequence: Sequence = {
      ...emptySequence('custom', 'lvl'),
      bindings: [
        {
          id: 'b-cam',
          actorId: cam.id,
          name: cam.name,
          tracks: [],
          focusOn: { bindingId: 'b-enemy', offset: [0, 0, 1] },
        },
        { id: 'b-enemy', actorId: enemy.id, name: enemy.name, tracks: [] },
      ],
    }
    const made = await playedOn(
      sequence,
      new Map<Actor, Object3D>([
        [cam, testEngine.object.group()],
        [enemy, node],
      ]),
    )
    if (!made) return ctx.skip()
    const eye = made.camera(cam.id)
    if (!eye) throw new Error('a cut camera for the camera actor')
    const { lens, focus } = image()

    focus.step(eye, FRAME)
    // Its point a metre nearer the lens than its origin.
    expect(lens()?.focusDistance).toBeCloseTo(7)
    node.position.z = -5
    focus.step(eye, FRAME)
    expect(lens()?.focusDistance).toBeCloseTo(4)
    made.sequence.dispose()
  })

  it('keeps its last distance while the bound actor is out of the world with the one it hangs under', () => {
    const cam = camera({})
    const rig = createActor('cameraRail', { name: 'Rail' })
    const crate = { ...createActor('mesh', { name: 'Crate' }), parentId: rig.id }
    const sequence: Sequence = {
      ...emptySequence('custom', 'lvl'),
      bindings: [
        {
          id: 'b-cam',
          actorId: cam.id,
          name: cam.name,
          tracks: [],
          focusOn: { bindingId: 'b-crate' },
        },
        { id: 'b-rig', actorId: rig.id, name: rig.name, tracks: [], spawn: rig },
        { id: 'b-crate', actorId: crate.id, name: crate.name, tracks: [], spawn: crate },
      ],
    }
    // The rail at 8 m down the view, the crate on it: out of the world, the rail hangs from
    // nothing, the crate still on it, posed where the rail would stand.
    const { node: rail, parent } = standing(-8)
    const box = testEngine.object.group()
    rail.add(box)
    const presence = { spawned: true }
    const nodes = new Map<string, { actor: Actor; object: Object3D }>([
      [cam.id, { actor: cam, object: testEngine.object.group() }],
      [rig.id, { actor: rig, object: rail }],
      [crate.id, { actor: crate, object: box }],
    ])
    const cameras = createCutCameras(
      testEngine,
      id => {
        const one = nodes.get(id)
        return one && id === rig.id
          ? { actor: one.actor, object: one.object, presence }
          : (one ?? null)
      },
      composeSequence(sequence, () => null),
    )
    const eye = cameras.camera(cam.id)
    if (!eye) throw new Error('a cut camera for the camera actor')
    const { lens, focus } = image()

    focus.step(eye, FRAME)
    expect(lens()?.focusDistance).toBeCloseTo(8)
    presence.spawned = false
    rail.removeFromParent()
    rail.position.z = -3
    focus.step(eye, FRAME)
    expect(lens()?.focusDistance).toBeCloseTo(8)
    presence.spawned = true
    parent.add(rail)
    focus.step(eye, FRAME)
    expect(lens()?.focusDistance).toBeCloseTo(3)
  })
})
