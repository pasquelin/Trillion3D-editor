import type { Object3D } from 'trillion3d'
import type { Vec3 } from '@/model/level'
import type { Engine } from '@/engine/loadEngine'
import { cachedOn } from '@/engines/core/cachedOn'
import { isLoadedModel } from './actors'
import { loadedIn } from './animation/modelAnimator'
import { skeletonOf, type LoadedModelLike } from './animation/modelClips'
import { restWorldOf } from './animation/motion'
import { positionOf, type Quat } from './animation/quat'
import { boneWith, rolesOf } from './animation/retargetProfile'

/** A body's head: its node as the animation poses it, and where and how it rests in the model's
 *  frame. */
type Head = { model: LoadedModelLike; node: Object3D; rest: Vec3; turn: Quat }

/** Each loaded model's head, looked for once: a mount waits each frame for the others to load. */
const heads = new WeakMap<LoadedModelLike, Head | null>()

function headOf(group: Object3D): Head | null {
  const model = loadedIn(group)
  if (!model) return null
  return cachedOn(heads, model, () => {
    const bones = skeletonOf(model)
    const name = boneWith(rolesOf(bones), 'Head')
    const at = name === undefined ? -1 : bones.findIndex(bone => bone.name === name)
    if (name === undefined || at < 0) return null
    const node = isLoadedModel(model) ? model.bone(name) : model.getObjectByName(name)
    const rest = restWorldOf(bones)
    const turn = rest.turn[at]
    return node && turn ? { model, node, rest: positionOf(rest.matrix[at] ?? []), turn } : null
  })
}

/**
 * A point carried by the head of the body under the Player Start as the frame's animation moves
 * it from where it rests — a stride's sway, a jump's lift, lean and nod: the head's rigid motion,
 * turn and travel, applied to the point. A camera seated before the eyes is so hung from the head's
 * bone, as a first-person camera on a whole body is, and the face never comes over it; its look
 * stays the player's. The head is the bone the skeleton's names say is one (`rolesOf`), whatever
 * the model; none, the point stays where it is.
 */
export function createHeadMount(
  engine: Engine,
  groups: readonly Object3D[],
): (point: Vec3) => Vec3 {
  // Looked for until a model under the start has loaded; null, none of them has a head.
  let head: Head | null | undefined
  const now = engine.math.vector3()
  const rest = engine.math.vector3()
  const carried = engine.math.vector3()
  const turnNow = engine.math.quaternion()
  const turnRest = engine.math.quaternion()
  const restInModel = engine.math.quaternion()
  return point => {
    if (head === undefined) {
      if (!groups.some(group => loadedIn(group))) return point
      // None yet: another model may still bring it, until every one has loaded.
      const found = groups.map(headOf).find(one => one !== null)
      head = found ?? (groups.every(group => loadedIn(group)) ? null : undefined)
      if (head === undefined) return point
      // The head's turn at rest in its model: found once, read at every call.
      if (head) restInModel.set(...head.turn)
    }
    if (!head) return point
    // Where and how the head stands now, and would stand at rest, both in the world.
    head.node.getWorldPosition(now)
    head.node.getWorldQuaternion(turnNow)
    rest.set(...head.rest)
    head.model.localToWorld(rest)
    head.model.getWorldQuaternion(turnRest)
    turnRest.multiply(restInModel)
    // The head's motion since rest, now · rest⁻¹, carrying the point about the head.
    turnNow.multiply(turnRest.invert())
    carried.set(...point)
    carried.subVectors(carried, rest).applyQuaternion(turnNow)
    return [now.x + carried.x, now.y + carried.y, now.z + carried.z]
  }
}
