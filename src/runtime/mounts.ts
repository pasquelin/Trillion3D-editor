import type { Object3D } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { CRANE_PIVOT, cranePose, type CraneArm } from '@/model/cameraCrane'
import { railCurve, railPose, type RailCurve } from '@/model/cameraRail'
import type { Actor } from '@/model/level'
import { mountOf, rigSettingOf } from '@/model/mounts'
import type { RigSetting } from '@/model/sequence'
import { uprightTurn } from '@/model/transforms'
import { DEG } from '@shared/vec3'

/**
 * The node an actor's object hangs its children on where the actor has a mount (`mountOf`) — a
 * spring arm's socket, a camera rail's or crane's mount —: a child of its object, placed there.
 * What hangs on it rides it, each child at its own transform: a rig's mount moved by a sequence is
 * one node written, and carries its camera with whatever the camera's own keys say. Shared by the
 * editor's view, play and the exported game.
 */

/** A crane's arm as the view draws it (`hangBoom`): turned at the pivot, stretched to its length. */
export type Boom = {
  /** At the pivot, turned with the arm: its −Z along it. */
  swing: Object3D
  /** Under `swing`, its Z stretched to the arm's length: a drawing of one metre reaches its end. */
  reach: Object3D
}

/**
 * A camera rig's settings a sequence keys, by their tracks' names (`RigSetting`) — as its actor
 * last said, or a sequence wrote them since —, and what else places its mount.
 */
type Rig =
  | { kind: 'cameraRail'; curve: RailCurve; lock: boolean; keyed: { mountPosition: number } }
  | { kind: 'cameraCrane'; keyed: CraneArm; boom: Boom | null }

type Mount = {
  node: Object3D
  /** A camera rig's; null for a spring arm's socket. */
  rig: Rig | null
}

const mounts = new WeakMap<Object3D, Mount>()

/** The pose a rig's mount takes, read into once: nothing made per frame. */
const pose = new Float64Array(7)

/** The node `object`'s children hang on: its mount, or the object itself. */
export const holderOf = (object: Object3D): Object3D => mounts.get(object)?.node ?? object

/** A mount node under `object`, built for `actor`, placed where the actor says — for an actor that
 *  has one; null for any other. */
export function mountUnder(engine: Engine, object: Object3D, actor: Actor): Object3D | null {
  if (!mountOf(actor)) return null
  const node = engine.object.group()
  object.add(node)
  mounts.set(object, { node, rig: null })
  placeMount(object, actor)
  return node
}

/**
 * The view's drawing of a crane's arm under `object`, built with its mount (`mountUnder`): two
 * nodes posed with the arm wherever it moves — an edit, a sequence —, nothing built again. Null for
 * an object without a crane's mount.
 */
export function hangBoom(engine: Engine, object: Object3D): Boom | null {
  const rig = mounts.get(object)?.rig
  if (rig?.kind !== 'cameraCrane') return null
  const swing = engine.object.group()
  const reach = engine.object.group()
  swing.add(reach)
  swing.position.set(0, CRANE_PIVOT, 0)
  object.add(swing)
  rig.boom = { swing, reach }
  poseBoom(rig.keyed, rig.boom)
  return rig.boom
}

/**
 * The mount of `object` placed where `actor` says, after an edit from `before` — each setting a
 * sequence keys at the document's value once that moved, else at the one it stands at (a
 * sequence's, in a preview) —, on the rig as it is now. Nothing for an object built without a mount.
 */
export function placeMount(object: Object3D, actor: Actor, before?: Actor): void {
  const mount = mounts.get(object)
  if (!mount) return
  const held = mount.rig?.kind === actor.kind ? mount.rig : null
  /** What a sequence wrote, kept while the document's value stays where it was. */
  const kept = (setting: RigSetting, value: number): number => {
    const was = held ? keyedOf(held)[setting] : undefined
    const same = before !== undefined && rigSettingOf(before, setting) === value
    return same && was !== undefined ? was : value
  }
  if (actor.kind === 'cameraRail') {
    const keyed = { mountPosition: kept('mountPosition', actor.mountPosition) }
    const curve = railCurve(actor.points)
    mount.rig = { kind: 'cameraRail', curve, lock: actor.lockOrientation === true, keyed }
  } else if (actor.kind === 'cameraCrane') {
    const keyed: CraneArm = {
      armLength: kept('armLength', actor.armLength),
      armPitch: kept('armPitch', actor.armPitch),
      armYaw: kept('armYaw', actor.armYaw),
      lockMountPitch: actor.lockMountPitch,
      lockMountYaw: actor.lockMountYaw,
    }
    const boom = held?.kind === 'cameraCrane' ? held.boom : null
    mount.rig = { kind: 'cameraCrane', keyed, boom }
  } else {
    mount.rig = null
    const placed = mountOf(actor)
    if (!placed) return
    const [x, y, z] = placed.position
    const [rx, ry, rz] = placed.rotation
    mount.node.position.set(x, y, z)
    mount.node.rotation.set(rx * DEG, ry * DEG, rz * DEG)
    return
  }
  poseMount(mount)
}

/** The settings of `rig` a sequence keys, by their tracks' names: the record its writes go to. */
const keyedOf = (rig: Rig): Partial<Record<RigSetting, number>> => rig.keyed

/** A rig's mount, and a crane's drawn arm, placed by its settings as they stand. */
function poseMount({ node, rig }: Mount): void {
  if (!rig) return
  if (rig.kind === 'cameraRail') railPose(rig.curve, rig.keyed.mountPosition, rig.lock, pose)
  else cranePose(rig.keyed, pose)
  node.position.set(pose[0], pose[1], pose[2])
  node.quaternion.set(pose[3], pose[4], pose[5], pose[6])
  if (rig.kind === 'cameraCrane' && rig.boom) poseBoom(rig.keyed, rig.boom)
}

/** Metres: the least a drawn arm is stretched to — a scale of 0 leaves the engine no turn to read. */
const SHORTEST_BOOM = 1e-4

/** A crane's drawn arm turned and stretched as `arm` says, through the shared pose: nothing made. */
function poseBoom(arm: CraneArm, { swing, reach }: Boom): void {
  uprightTurn(arm.armYaw * DEG, arm.armPitch * DEG, pose)
  swing.quaternion.set(pose[3], pose[4], pose[5], pose[6])
  reach.scale.set(1, 1, Math.max(arm.armLength, SHORTEST_BOOM))
}

/**
 * What a sequence's track of a rig setting writes on the object of a rig that has it (`value`),
 * and reads to give back what it found; null for any other object. Each write places the mount
 * again, only where the value moved.
 */
export function rigTarget(object: Object3D, setting: RigSetting): { value: number } | null {
  const mount = mounts.get(object)
  if (!mount?.rig || keyedOf(mount.rig)[setting] === undefined) return null
  return {
    get value() {
      return (mount.rig && keyedOf(mount.rig)[setting]) ?? 0
    },
    set value(value: number) {
      const keyed = mount.rig ? keyedOf(mount.rig) : null
      if (!keyed || keyed[setting] === value) return
      keyed[setting] = value
      poseMount(mount)
    },
  }
}

/** Where a rig setting of `object` stands now — a sequence's in a preview —; null for an object
 *  whose rig has none. */
export const rigValueOf = (object: Object3D, setting: RigSetting): number | null => {
  const rig = mounts.get(object)?.rig
  return (rig && keyedOf(rig)[setting]) ?? null
}
