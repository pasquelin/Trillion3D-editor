import type { Camera, DepthOfField, EffectPass, Object3D, World } from 'trillion3d'
import { describe, expect, it } from 'vitest'
import { createActor } from '@/model/factory'
import type { ActorOf } from '@/model/level'
import { testEngine } from '@/testing/engine-fixtures'
import { createCameraFocus, focusLentTo, lendActorFocus, type FocusSource } from './cameraFocus'
import { createBlendCamera } from './cutBlend'
import { createPost } from './post'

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

/** An engine camera at the origin, looking down −Z, lent `actor`'s focus. */
function onAir(actor: ActorOf<'camera'>, target: FocusSource['target'] = () => null): Camera {
  const eye = testEngine.camera.perspective({ fov: 50 })
  lendActorFocus(eye, actor, target)
  return eye
}

/** An actor's node standing in a scene at `z`, metres down the view. */
function standing(z: number): { node: Object3D; parent: Object3D } {
  const parent = testEngine.object.group()
  const node = testEngine.object.group()
  parent.add(node)
  node.position.set(0, 0, z)
  return { node, parent }
}

const WIDE = 16 / 9
/** The picture the view draws: 16:9. */
const shape = () => WIDE
const FRAME = 1 / 60

describe("a camera's focus on the world's depth of field", () => {
  it("lays its focus, lens and sensor over the level's, and gives the level's back whole", () => {
    const { post, lens, focus } = image()
    post.apply({ depthOfField: { focusDistance: 5, aperture: 8, depthBlurRadius: 2 } })
    const pass = lens()
    if (!pass) throw new Error('the level makes its pass')
    const level = { ...pass.values }

    focus.step(
      onAir(camera({ focusMethod: 'manual', focusDistance: 3, aperture: 2, bladeCount: 9 })),
      shape,
      FRAME,
    )

    expect(lens()).toBe(pass)
    expect(pass.values).toMatchObject({
      focusDistance: 3,
      aperture: 2,
      bladeCount: 9,
      // The sensor's height at the picture's shape: the pass works the lens's own focal out.
      sensorWidth: expect.closeTo(13.365 * WIDE, 6),
      // What the camera leaves is the level's.
      depthBlurRadius: 2,
    })

    focus.step(testEngine.camera.perspective(), shape, FRAME)

    expect(lens()).toBe(pass)
    expect(pass.values).toEqual(level)
  })

  it('makes a pass for a level that has none, and takes it away with the focus', () => {
    const { passes, lens, focus } = image()

    focus.step(onAir(camera({ focusMethod: 'manual' })), shape, FRAME)

    expect(lens()?.focusDistance).toBe(10)
    focus.release()
    expect(passes).toEqual([])
  })

  it("keeps its focus over the level's as the level's post is written again", () => {
    const { post, lens, focus } = image()
    post.apply({ depthOfField: { focusDistance: 5 } })
    focus.step(onAir(camera({ focusMethod: 'manual', focusDistance: 3 })), shape, FRAME)

    post.apply({ depthOfField: { focusDistance: 6, depthBlurRadius: 1 } })

    expect(lens()?.values).toMatchObject({ focusDistance: 3, depthBlurRadius: 1 })
    focus.release()
    expect(lens()?.values).toMatchObject({ focusDistance: 6, aperture: 4 })
  })

  it('focuses nothing of its own for a camera lent no focus, nor one whose method is none', () => {
    const { passes, focus } = image()

    focus.step(onAir(camera({ focusDistance: 3 })), shape, FRAME)

    expect(passes).toEqual([])
  })
})

describe('a tracked focus', () => {
  const tracking = (patch: Partial<ActorOf<'camera'>> = {}) =>
    camera({ focusMethod: 'tracking', focusActor: 'hero', focusDistance: 7, ...patch })

  it('measures the tracked point along the view, at every frame', () => {
    const { lens, focus } = image()
    const { node } = standing(-10)
    const eye = onAir(tracking({ focusOffset: [0, 1.6, 0] }), id => (id === 'hero' ? node : null))

    focus.step(eye, shape, FRAME)
    expect(lens()?.focusDistance).toBeCloseTo(10)

    node.position.set(3, 0, -6)
    focus.step(eye, shape, FRAME)
    // Along the view only: the plane in focus faces the lens.
    expect(lens()?.focusDistance).toBeCloseTo(6)
  })

  it('eases to a new distance at its speed, and at once where the head stands', () => {
    const { lens, focus } = image()
    const { node } = standing(-10)
    const eye = onAir(tracking({ focusSmoothing: 2 }), () => node)
    focus.step(eye, shape, FRAME)

    node.position.z = -6
    focus.step(eye, shape, 0.25)
    expect(lens()?.focusDistance).toBeCloseTo(8)
    focus.step(eye, shape, Number.POSITIVE_INFINITY)
    expect(lens()?.focusDistance).toBeCloseTo(6)
  })

  it('keeps the last distance while the actor plays nothing, and starts from its own', () => {
    const { lens, focus } = image()
    const { node, parent } = standing(-10)
    let found: Object3D | null = null
    const eye = onAir(tracking(), () => found)

    // Not found yet: the distance it names.
    focus.step(eye, shape, FRAME)
    expect(lens()?.focusDistance).toBe(7)

    found = node
    focus.step(eye, shape, FRAME)
    expect(lens()?.focusDistance).toBeCloseTo(10)

    // Out of the world: it hangs from nothing.
    parent.remove(node)
    node.position.z = -2
    focus.step(eye, shape, FRAME)
    expect(lens()?.focusDistance).toBeCloseTo(10)
  })
})

describe('a blend between two shots', () => {
  it("wears the nearer shot's focus, as it wears its look", () => {
    const from = onAir(camera({ focusMethod: 'manual', focusDistance: 2 }))
    const to = onAir(camera({ focusMethod: 'manual', focusDistance: 9 }))
    const blender = createBlendCamera(testEngine)

    const early = blender.pose(from, to, 0.2)
    expect(focusLentTo(early)).toBe(focusLentTo(from))
    const late = blender.pose(from, to, 0.8)
    expect(focusLentTo(late)).toBe(focusLentTo(to))
  })
})
