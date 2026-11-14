import { TO_DEGREES } from '@shared/vec3'
import type { Us } from '@shared/domain/time'
import { actorsById } from '@/model/hierarchy'
import type { Actor, Level, Transform, Vec3 } from '@/model/level'
import { rigSettingOf } from '@/model/mounts'
import { worldTransformOf } from '@/model/playerGround'
import { isRigSetting, OWN_PROPERTIES } from '@/model/sequence'
import { eulerOf, quatOf, rotated } from '@/model/transforms'
import { qmul } from './animation/quat'
import { aimsOf } from './sequenceCameras'
import { composedFrameAt, type ComposedSequence } from './sequenceCompose'
import type { ChannelValues } from './sequenceEval'
import { spawnedAt } from './sequenceSpawned'

/**
 * Where a sequence's cameras stand and look at a head as their aims play them — what their cuts
 * look through (`sequenceCameras.ts`) —, worked out from the document alone: the actors posed by
 * their tracks over their own place, each folded into what it hangs under. What
 * `levelSequence.evaluate` tells, and what Auto Key reads a following camera's place against. A
 * look at that eases turns all the way, as at a head that stands.
 */

/** A camera's pose as its aim plays it, in the world (rotation in degrees, XYZ). */
export type AimedPose = {
  position: Vec3
  rotation: Vec3
  /** Where it follows its target from: the target's place plus the offset; null where it follows
   *  none that plays. Its keyed location is added on the axes its track keys. */
  followed: Vec3 | null
}

const RIG_SETTINGS = OWN_PROPERTIES.filter(isRigSetting)

/** `actor` as its tracks pose it at the head (`values`): its keyed place and rig settings over its
 *  own. */
export function posedActor(
  actor: Actor,
  values: Readonly<Record<string, ChannelValues>> | undefined,
): Actor {
  if (!values) return actor
  let next = actor
  const keyed = values.transform
  if (keyed) {
    const { position, rotation, scale } = actor.transform
    const rest = [...position, ...rotation, ...scale]
    const at = (channel: number) => keyed[channel] ?? rest[channel] ?? 0
    const transform: Transform = {
      position: [at(0), at(1), at(2)],
      rotation: [at(3), at(4), at(5)],
      scale: [at(6), at(7), at(8)],
    }
    next = { ...next, transform }
  }
  for (const setting of RIG_SETTINGS) {
    const value = values[setting]?.[0]
    if (value !== undefined && rigSettingOf(next, setting) !== undefined)
      next = { ...next, [setting]: value }
  }
  return next
}

const plus = ([x, y, z]: Vec3, [dx, dy, dz]: Vec3): Vec3 => [x + dx, y + dy, z + dz]

/** The upright turn that looks from `from` to `to`, as the engine's `lookAt` turns a camera:
 *  degrees; null where the two meet. */
function lookingTurn(from: Vec3, to: Vec3): Vec3 | null {
  const [dx, dy, dz] = [to[0] - from[0], to[1] - from[1], to[2] - from[2]]
  if (dx === 0 && dy === 0 && dz === 0) return null
  const yaw = Math.atan2(-dx, -dz) * TO_DEGREES
  const pitch = Math.atan2(dy, Math.hypot(dx, dz)) * TO_DEGREES
  return eulerOf(qmul(quatOf([0, yaw, 0]), quatOf([pitch, 0, 0])))
}

/**
 * Each camera of `composed` an aim moves at `time`, by actor id, in the world it plays in — the
 * scene's actors (`level`, null on a stage of its own) and those it carries, one carried taking
 * the place of a scene actor of its id. A target out of the world (a carried one its Spawned track
 * or its section leaves out) or in no world plays nothing: a camera none of whose targets plays is
 * left out, standing as its keys pose it.
 */
export function aimedPoses(
  composed: ComposedSequence,
  level: Pick<Level, 'actors'> | null,
  time: Us,
): ReadonlyMap<string, AimedPose> {
  const poses = new Map<string, AimedPose>()
  const aims = aimsOf(composed)
  if (aims.size === 0) return poses
  const keyed = new Map(composedFrameAt(composed, time).bindings.map(one => [one.actorId, one]))
  const carried = new Set(composed.spawns.map(actor => actor.id))
  const world = {
    actors: [
      ...(level?.actors ?? []).filter(actor => !carried.has(actor.id)),
      ...composed.spawns,
    ].map(actor => posedActor(actor, keyed.get(actor.id)?.values)),
  }
  const byId = actorsById(world)
  const targetOf = (actorId: string): Transform | null => {
    const actor = byId.get(actorId)
    if (!actor || (carried.has(actorId) && !spawnedAt(composed, actorId, time))) return null
    return worldTransformOf(world, actor)
  }
  for (const [actorId, aim] of aims) {
    const camera = byId.get(actorId)
    if (camera?.kind !== 'camera') continue
    const followed = aim.follow ? targetOf(aim.follow.actorId) : null
    const looked = aim.lookAt ? targetOf(aim.lookAt.actorId) : null
    if (!followed && !looked) continue
    let { position, rotation } = worldTransformOf(world, camera)
    let from: Vec3 | null = null
    if (aim.follow && followed) {
      const { offset, keyed: axes } = aim.follow
      const base = plus(followed.position, offset)
      // On the axes its track keys, its keyed location in the target's place, as an attachment's.
      const local = camera.transform.position
      const own = (axis: number) => (axes[axis] ? local[axis] : 0)
      position = [base[0] + own(0), base[1] + own(1), base[2] + own(2)]
      from = base
    }
    if (aim.lookAt && looked) {
      const point = plus(looked.position, rotated(aim.lookAt.offset, quatOf(looked.rotation)))
      rotation = lookingTurn(position, point) ?? rotation
    }
    poses.set(actorId, { position, rotation, followed: from })
  }
  return poses
}
