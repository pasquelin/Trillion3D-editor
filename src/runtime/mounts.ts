import type { Object3D } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { railCurve, railPose, type RailCurve } from '@/model/cameraRail'
import type { Actor } from '@/model/level'
import { mountOf } from '@/model/mounts'
import { DEG } from '@shared/vec3'

/**
 * The node an actor's object hangs its children on where the actor has a mount (`mountOf`) — a
 * spring arm's socket, a camera rail's mount —: a child of its object, placed there. What hangs on
 * it rides it, each child at its own transform: a rail's mount moved along it by a sequence is one
 * node written, and carries its camera with whatever the camera's own keys say. Shared by the
 * editor's view, play and the exported game.
 */

type Mount = {
  node: Object3D
  /** A camera rail's curve and lock as its actor last said; null for any other mount. */
  rail: { curve: RailCurve; lock: boolean } | null
  /** Where along its rail the mount stands, 0 to 1: written by the document, or a sequence. */
  share: number
}

const mounts = new WeakMap<Object3D, Mount>()

/** The pose a rail's mount takes, read into once: nothing made per frame. */
const pose = new Float64Array(7)

/** The node `object`'s children hang on: its mount, or the object itself. */
export const holderOf = (object: Object3D): Object3D => mounts.get(object)?.node ?? object

/** A mount node under `object`, built for `actor`, placed where the actor says — for an actor that
 *  has one; null for any other. */
export function mountUnder(engine: Engine, object: Object3D, actor: Actor): Object3D | null {
  if (!mountOf(actor)) return null
  const node = engine.object.group()
  object.add(node)
  mounts.set(object, { node, rail: null, share: 0 })
  placeMount(object, actor)
  return node
}

/**
 * The mount of `object` placed where `actor` says, after an edit from `before` — a rail's at the
 * document's position once it moved, else at the one it stands at (a sequence's, in a preview), on
 * the curve as it is now. Nothing for an object built without a mount.
 */
export function placeMount(object: Object3D, actor: Actor, before?: Actor): void {
  const mount = mounts.get(object)
  if (!mount) return
  if (actor.kind !== 'cameraRail') {
    mount.rail = null
    const placed = mountOf(actor)
    if (!placed) return
    const [x, y, z] = placed.position
    const [rx, ry, rz] = placed.rotation
    mount.node.position.set(x, y, z)
    mount.node.rotation.set(rx * DEG, ry * DEG, rz * DEG)
    return
  }
  const curve = railCurve(actor.points)
  const lock = actor.lockOrientation === true
  const reshaped = mount.rail?.curve !== curve || mount.rail.lock !== lock
  if (reshaped) mount.rail = { curve, lock }
  const kept = before?.kind === 'cameraRail' && before.mountPosition === actor.mountPosition
  slide(mount, kept ? mount.share : actor.mountPosition, reshaped)
}

/** A rail's mount moved to `share` of its length: written only where it moves. */
function slide(mount: Mount, share: number, reshaped = false): void {
  if (!mount.rail || (share === mount.share && !reshaped)) return
  mount.share = share
  railPose(mount.rail.curve, share, mount.rail.lock, pose)
  mount.node.position.set(pose[0], pose[1], pose[2])
  mount.node.quaternion.set(pose[3], pose[4], pose[5], pose[6])
}

/**
 * What a sequence's mount position track writes on a camera rail's object (`position`, 0 to 1
 * along it), and reads to give back what it found; null for any other object.
 */
export function railTarget(object: Object3D): { position: number } | null {
  const mount = mounts.get(object)
  if (!mount?.rail) return null
  return {
    get position() {
      return mount.share
    },
    set position(share: number) {
      slide(mount, share)
    },
  }
}

/** Where a camera rail's mount stands along it now, 0 to 1; null for any other object. */
export const railShareOf = (object: Object3D): number | null => {
  const mount = mounts.get(object)
  return mount?.rail ? mount.share : null
}
