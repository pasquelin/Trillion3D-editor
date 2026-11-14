import type { Mesh, Object3D } from 'trillion3d'
import { describe, expect, it } from 'vitest'
import { cineCamera } from '@/engine/loadEngine'
import { markerOutlines, markersIn } from '@/engine/markerPaint'
import { createActor, emptyLevel } from '@/model/factory'
import type { ActorOf } from '@/model/level'
import { testEngine } from '@/testing/engine-fixtures'
import { createFocusPlanes } from './focusPlane'
import { WIDESCREEN } from './lens'

/**
 * A cinema camera's focus plane, the editor's aid, on the engine's own nodes and cameras: hidden
 * until asked, then at the distance in focus, facing the camera and filling its view there — its
 * lens's own, or the cut's that stands for it as the Sequencer previews it.
 */

const camera = (patch: Partial<ActorOf<'camera'>>): ActorOf<'camera'> => {
  const made = createActor('camera', { name: 'Lens' })
  if (made.kind !== 'camera') throw new Error('a camera actor')
  return { ...made, fov: 40, ...patch }
}

/**
 * A camera actor's node at the origin, looking down −Z, a tracked actor's node, and the planes of
 * the level a frame shows (`frame`); `plane()` the camera's, once it asks for one.
 */
function stage() {
  const root = testEngine.object.group()
  const node = testEngine.object.group()
  const hero = testEngine.object.group()
  root.add(node, hero)
  const nodes = new Map<string, Object3D>()
  const planes = createFocusPlanes(testEngine, root, id => nodes.get(id) ?? null)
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
  return { root, node, hero, plane, planes, frame }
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

  it('shows none for a camera that hands no focus, nor once turned off', () => {
    const { plane, frame } = stage()
    frame(camera({ cine: { focusDistance: 5 }, focusPlane: true }))
    expect(plane().visible).toBe(false)

    frame(camera({ cine: manual, focusPlane: true }))
    frame(camera({ cine: manual }))
    expect(plane().visible).toBe(false)
  })

  it('stands where a tracked actor is, measured along the view', () => {
    const { plane, hero, frame } = stage()
    hero.position.set(2, 1, -8)
    frame(camera({ cine: { focusMethod: 'tracking' }, focusActor: 'hero', focusPlane: true }))
    expect(plane().position.z).toBeCloseTo(-8)
  })

  it('wears its colour', () => {
    const { plane, frame } = stage()
    frame(camera({ cine: manual, focusPlane: true, focusPlaneColor: '#ff0000' }))
    // `as`: a plane is a mesh of one material.
    const { material } = plane() as Mesh
    expect(Array.isArray(material) ? null : material.color.getHexString()).toBe('ff0000')
  })

  it('stands where the cut lent for it focuses, facing it, and its own once given back', () => {
    const { plane, planes, frame } = stage()
    const cut = cineCamera()
    cut.focusMethod = 'manual'
    cut.focusDistance = 3
    cut.position.set(0, 0, 2)
    cut.updateMatrixWorld()
    planes.lend(id => (id === 'lens' ? cut : null))
    const actor = { ...camera({ cine: manual, focusPlane: true }), id: 'lens' }
    frame(actor)
    expect(plane().position.z).toBeCloseTo(2 - 3)
    expect(plane().scale.y).toBeCloseTo(heightAt(3, cut.fov))

    planes.lend(null)
    frame(actor)
    expect(plane().position.z).toBeCloseTo(-5)
  })

  // The camera's own box — its handles, its framing — never holds it, and no click lands on it.
  it('stands apart from its camera, and takes no click', () => {
    const { root, node, frame } = stage()
    frame(camera({ cine: manual, focusPlane: true }))
    expect(node.children).toEqual([])
    expect(markerOutlines(root)).toEqual(markersIn(root))
  })
})
