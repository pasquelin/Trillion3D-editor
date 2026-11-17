import type { Camera, Mesh, Object3D } from 'trillion3d'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { filmCamera } from '@/engine/loadEngine'
import { markerOutlines, markersIn } from '@/engine/markerPaint'
import { createActor, emptyLevel } from '@/model/factory'
import type { ActorOf } from '@/model/level'
import { testEngine } from '@/testing/engine-fixtures'
import { framedWorld } from '@/testing/world-fixtures'
import { trackActorFocus } from './cameraFocus'
import { createFocusPlanes } from './focusPlane'
import { dressCine, WIDESCREEN } from './lens'

/** Whether the film camera reads as in: off, as before its code arrived (`loadFilmCamera`). */
const cine = vi.hoisted(() => ({ loaded: true }))
vi.mock('@/engine/loadEngine', async importOriginal => {
  const actual = await importOriginal<typeof import('@/engine/loadEngine')>()
  return { ...actual, cineLoaded: () => cine.loaded && actual.cineLoaded() }
})

beforeEach(() => {
  cine.loaded = true
})

/**
 * A cinema camera's focus plane, the editor's aid, on the engine's own nodes and cameras: hidden
 * until asked, then at the distance in focus, facing the camera and filling its view there — its
 * lens's own, or the cut's that stands for it as the Sequence editor previews it.
 */

const camera = (patch: Partial<ActorOf<'camera'>>): ActorOf<'camera'> => {
  const made = createActor('camera', { name: 'Lens' })
  if (made.kind !== 'camera') throw new Error('a camera actor')
  return { ...made, fov: 40, ...patch }
}

/**
 * A camera actor's node at the origin, looking down −Z, a tracked actor's node, both in a world's
 * scene, and the planes of the level a frame shows (`frame`); `plane()` the camera's, once it asks
 * for one; `onAir.camera` the one whose focus a view drives (`cameraFocus.ts`), none at first.
 */
function stage() {
  const scene = new testEngine.Scene()
  const root = testEngine.object.group()
  const node = testEngine.object.group()
  const hero = testEngine.object.group()
  scene.add(root)
  root.add(node, hero)
  const nodes = new Map<string, Object3D>()
  const drawn = framedWorld()
  const onAir: { camera: Camera | null } = { camera: null }
  const planes = createFocusPlanes(
    testEngine,
    root,
    id => nodes.get(id) ?? null,
    drawn.world,
    () => onAir.camera,
  )
  const plane = () => {
    const held = markersIn(root)[0]?.children[0]
    if (!held) throw new Error('a plane for the camera')
    return held
  }
  /** The level of `actor` alone, its node and the hero's, placed for a frame. */
  const frame = (actor: ActorOf<'camera'>) => {
    nodes.set(actor.id, node).set('hero', hero)
    planes.sync({ ...emptyLevel('Set'), actors: [actor] })
    planes.place()
  }
  return { root, node, hero, plane, planes, frame, onAir, drawFrame: drawn.frame }
}

/** The height a view of `fov` degrees shows `distance` metres down it. */
const heightAt = (distance: number, fov: number) => 2 * distance * Math.tan((fov * Math.PI) / 360)

const manual = { focusMethod: 'manual', focusDistance: 5 }

describe("a cinema camera's focus plane", () => {
  it('stands at its manual focus, facing it and filling its view there, once asked', () => {
    const { root, plane, frame } = stage()
    frame(camera({ cine: manual }))
    expect(markersIn(root)[0]?.children).toEqual([])

    frame(camera({ cine: manual, focusPlane: true }))
    expect(plane().visible).toBe(true)
    expect(plane().position.z).toBeCloseTo(-5)
    expect(plane().scale.y).toBeCloseTo(heightAt(5, 40))
    expect(plane().scale.x).toBeCloseTo(heightAt(5, 40) * WIDESCREEN)
  })

  // The film camera's code arrives apart, after the first image: the plane read no focus then, and
  // kept none for the camera until it was edited.
  it('stands once the film camera arrives, a frame drawn before it', () => {
    const { plane, planes, frame } = stage()
    cine.loaded = false
    frame(camera({ cine: manual, focusPlane: true }))
    expect(plane().visible).toBe(false)

    cine.loaded = true
    planes.place()
    expect(plane().visible).toBe(true)
    expect(plane().position.z).toBeCloseTo(-5)
  })

  it('shows none for a camera that hands no focus, nor once turned off', () => {
    const { root, plane, frame } = stage()
    frame(camera({ cine: { focusDistance: 5 }, focusPlane: true }))
    expect(plane().visible).toBe(false)

    frame(camera({ cine: manual, focusPlane: true }))
    frame(camera({ cine: manual }))
    expect(markersIn(root)[0]?.children).toEqual([])
  })

  it('stands where a tracked actor is, measured along the view', () => {
    const { plane, hero, frame } = stage()
    hero.position.set(2, 1, -8)
    frame(camera({ cine: { focusMethod: 'tracking' }, focusActor: 'hero', focusPlane: true }))
    expect(plane().position.z).toBeCloseTo(-8)
  })

  // Its node still hung on its parent, it was measured where the one out of the world left it.
  it('stands at its own distance while the tracked actor is out of the world with its parent', () => {
    const { plane, hero, frame } = stage()
    const carrier = testEngine.object.group()
    carrier.add(hero)
    hero.position.set(0, 0, -8)
    const cine = { focusMethod: 'tracking', focusDistance: 5 }
    frame(camera({ cine, focusActor: 'hero', focusPlane: true }))
    expect(plane().position.z).toBeCloseTo(-5)
  })

  it('wears its colour', () => {
    const { plane, frame } = stage()
    frame(camera({ cine: manual, focusPlane: true, focusPlaneColor: '#ff0000' }))
    // `as`: a plane is a mesh of one material.
    const { material } = plane() as Mesh
    expect(Array.isArray(material) ? null : material.color.getHexString()).toBe('ff0000')
  })

  // The cut stands where it was made until it is the view: the plane stayed there.
  it('stands where the cut lent for it focuses, down its actor’s view, then at its own', () => {
    const { node, plane, planes, frame } = stage()
    node.position.set(4, 0, 0)
    const cut = filmCamera()
    cut.focusMethod = 'manual'
    cut.focusDistance = 3
    cut.position.set(0, 0, 2)
    cut.updateMatrixWorld()
    planes.lend(id => (id === 'lens' ? cut : null))
    const actor = { ...camera({ cine: manual, focusPlane: true }), id: 'lens' }
    frame(actor)
    expect(plane().position.x).toBeCloseTo(4)
    expect(plane().position.z).toBeCloseTo(-3)
    expect(plane().scale.y).toBeCloseTo(heightAt(3, cut.fov))

    planes.lend(null)
    frame(actor)
    expect(plane().position.z).toBeCloseTo(-5)
  })

  // Measured only while it is the view, the cut held the engine's 1000 m.
  it('stands where the actor a lent cut tracks is, the cut off air', () => {
    const { hero, plane, planes, frame } = stage()
    hero.position.set(0, 0, -6)
    const actor = {
      ...camera({ cine: { focusMethod: 'tracking' }, focusActor: 'hero', focusPlane: true }),
      id: 'lens',
    }
    const cut = filmCamera()
    dressCine(cut, actor)
    trackActorFocus(cut, actor, id => (id === 'hero' ? hero : null))
    planes.lend(id => (id === 'lens' ? cut : null))
    frame(actor)
    expect(plane().position.z).toBeCloseTo(-6)
  })

  // The view's focus eases the cut's distance toward the actor (`focusSmoothing`): the plane jumped
  // to the actor while the blur still lagged.
  it('stands where the view’s focus has eased the cut it looks through to', () => {
    const { hero, plane, planes, frame, onAir } = stage()
    hero.position.set(0, 0, -6)
    const actor = {
      ...camera({ cine: { focusMethod: 'tracking' }, focusActor: 'hero', focusPlane: true }),
      id: 'lens',
      focusSmoothing: 2,
    }
    const cut = filmCamera()
    dressCine(cut, actor)
    trackActorFocus(cut, actor, id => (id === 'hero' ? hero : null))
    cut.focusDistance = 3
    planes.lend(id => (id === 'lens' ? cut : null))
    onAir.camera = cut
    frame(actor)
    expect(plane().position.z).toBeCloseTo(-3)
  })

  // The engine focuses no nearer than its lens' nearest: the plane stood nearer than the blur.
  it('stands no nearer than the lens focuses, on a cut off air or the actor’s own lens', () => {
    const { hero, plane, planes, frame } = stage()
    hero.position.set(0, 0, -0.4)
    const cine = { focusMethod: 'tracking', minimumFocusDistance: 1000 }
    const own = camera({ cine, focusActor: 'hero', focusPlane: true })
    frame(own)
    expect(plane().position.z).toBeCloseTo(-1)

    const actor = { ...own, id: 'lens' }
    const cut = filmCamera()
    dressCine(cut, actor)
    trackActorFocus(cut, actor, id => (id === 'hero' ? hero : null))
    planes.lend(id => (id === 'lens' ? cut : null))
    frame(actor)
    expect(plane().position.z).toBeCloseTo(-1)
  })

  // Kept for the view's life, a deleted camera's plane, or another scene's, stayed under the root;
  // only taken off it, its node waited to be collected. Its material goes once the frame in
  // flight, which may still draw it, is drawn.
  it('takes a plane away once its camera asks for none, and every one with the view', () => {
    const { root, plane, planes, frame, drawFrame } = stage()
    const actor = camera({ cine: manual, focusPlane: true })
    frame(actor)
    const destroyed = vi.spyOn(plane(), 'destroy')
    /** What the plane drawn now wears, its giving back heard. */
    const worn = () => {
      // `as`: a plane is a mesh of one material.
      const { material } = plane() as Mesh
      return vi.spyOn(Array.isArray(material) ? material[0] : material, 'dispose')
    }
    const given = worn()

    planes.sync(emptyLevel('Another'))
    expect(markersIn(root)[0]?.children).toEqual([])
    expect(destroyed).toHaveBeenCalledOnce()
    expect(given).not.toHaveBeenCalled()
    drawFrame()
    expect(given).toHaveBeenCalledOnce()

    frame(actor)
    const last = worn()
    planes.dispose()
    expect(markersIn(root)).toEqual([])
    expect(last).not.toHaveBeenCalled()
    drawFrame()
    expect(last).toHaveBeenCalledOnce()
  })

  // The camera's own box — its handles, its framing — never holds it, and no click lands on it.
  it('stands apart from its camera, and takes no click', () => {
    const { root, node, frame } = stage()
    frame(camera({ cine: manual, focusPlane: true }))
    expect(node.children).toEqual([])
    expect(markerOutlines(root)).toEqual(markersIn(root))
  })
})
