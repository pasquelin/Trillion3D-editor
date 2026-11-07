/**
 * Moving several actors with one gizmo, ported from AI Desktop Studio (`engines/scene/pivot.ts`).
 *
 * `controls.transform` attaches a single `Object3D`, so a selection of several is briefly parented
 * to a pivot placed at its centre. `Object3D.attach` preserves world transforms in both
 * directions — which is what turns one gesture into the right move for every node, without a
 * delta derived by hand and without the drift that deriving one accumulates over a drag.
 *
 * None of this needs a GPU: it is object maths, and it is tested as such.
 */
import type { Object3D, Vector3 } from 'trillion3d'
import type { Transform } from '@/model/level'
import { TO_DEGREES } from '@shared/vec3'
import { actorIdOf } from '@/runtime/build'

/** Where one actor ended up, in its own parent's frame. */
type NodeMove = { id: string; transform: Transform }

/** The average of where the objects stand, in world space, written into `out`. */
export function centreOf(objects: readonly Object3D[], out: Vector3): Vector3 {
  out.set(0, 0, 0)
  if (objects.length === 0) return out

  for (const object of objects) out.add(object.getWorldPosition())
  return out.divideScalar(objects.length)
}

/**
 * Puts the pivot at the centre of the selection, and turns it the way the frame asks.
 *
 * Square with the world by default, so a rotation turns the group around its own centre rather
 * than around whatever the last drag left it pointing at. In the local frame it takes the
 * anchor's orientation — the last node picked — which is what Blender does with the active
 * object, and without which the toggle would light up while changing nothing.
 */
export function placePivot(pivot: Object3D, objects: readonly Object3D[], anchor?: Object3D): void {
  centreOf(objects, pivot.position)
  if (anchor) anchor.getWorldQuaternion(pivot.quaternion)
  else pivot.rotation.set(0, 0, 0)
  pivot.scale.set(1, 1, 1)
  pivot.updateMatrixWorld()
}

/** The drag starts: the selection rides the pivot until it ends. */
export function carry(pivot: Object3D, objects: readonly Object3D[], scene: Object3D): void {
  // `attach` reads world matrices, and nothing has drawn since the pivot was placed.
  scene.updateMatrixWorld()
  for (const object of objects) pivot.attach(object)
}

/**
 * Hands the selection back to where each node belongs and reads where it ended up, or `null` if
 * the pivot was carrying nothing.
 *
 * What is carried is read off the pivot rather than off a list kept beside it: a node deleted
 * mid-drag would leave that list holding an object the scene must never be handed back.
 */
export function release(
  pivot: Object3D,
  scene: Object3D,
  parentOf: (id: string) => Object3D = () => scene,
): NodeMove[] | null {
  const carried = [...pivot.children]
  if (carried.length === 0) return null

  scene.updateMatrixWorld()
  return carried.map(object => {
    // The id rides on the object (`ACTOR_ID`), where ADS names the object by it; one that carries
    // none was never an actor, and goes back under the scene.
    const id = actorIdOf(object) ?? object.name
    // Back under the node's own parent, not under the scene: what is read next is a *local*
    // transform, and reading it in the scene's frame would write a group's own placement into
    // its child — applied twice on the next sync.
    parentOf(id).attach(object)
    return { id, transform: transformOf(object) }
  })
}

const round = (value: number) => Math.round(value * 10000) / 10000

/** The three parts a level stores, in its own spelling: metres, degrees, ratios, to 1/10 000. */
export function transformOf(object: Object3D): Transform {
  const { position: p, rotation: r, scale: s } = object
  return {
    position: [round(p.x), round(p.y), round(p.z)],
    rotation: [round(r.x * TO_DEGREES), round(r.y * TO_DEGREES), round(r.z * TO_DEGREES)],
    scale: [round(s.x), round(s.y), round(s.z)],
  }
}
