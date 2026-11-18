import { SECOND, type Us } from '@shared/domain/time'
import { IDENTITY } from '@/model/factory'
import { actorsById } from '@/model/hierarchy'
import type { Actor, Level, Transform, Vec3 } from '@/model/level'
import { hungTransform } from '@/model/mounts'
import { worldTransformOf } from '@/model/playerGround'
import type {
  Extrapolation,
  Sequence,
  SequenceChannel,
  SequenceKey,
  SequenceTrack,
} from '@/model/sequence'
import { composedTransform, eulerOf, quatOf, rotated } from '@/model/transforms'
import { qinv, qmul, sub, type Quat } from './animation/quat'
import { hasKeys } from './sequenceCompose'
import { newKey, readAt } from './sequenceCurve'

/**
 * A Player binding's transform keys are its stand-in's, in the frame of the stand-in's parent, as
 * the Sequence editor previews them; the avatar may hang elsewhere — keyed on the model under the Player
 * Start, the Player Start itself is driven. The keys are carried into the avatar's parent's frame
 * before the engine writes them (`castSequence`): its transform track takes no frame of its own
 * (docs/fr/ecarts-moteur.md), so the track is baked, keyed at each frame of the sequence's rate
 * over the range it plays — a sub-sequence's as far as a section plays it — and at each of its own
 * keys.
 */

/** Where a Player binding's keys were made, and where the avatar hangs (`avatarFrameOf`). */
export type AvatarFrame = {
  /** The stand-in's own transform as the scene placed it: what a channel with no value holds. */
  own: Transform
  /** Where the stand-in hangs in the world: its parent's frame, on its mount; null at the root. */
  keyedIn: Transform | null
  /**
   * Where the stand-in stands in the avatar's frame when it hangs under it — the avatar's look, under
   * its Player Start —: the avatar is placed so that its look lands where the keys put it. Null for
   * an actor elsewhere, whose place the avatar takes.
   */
  under: Transform | null
  /** Where the avatar hangs in the world: its parent's frame, on its mount; null at the root. */
  avatarIn: Transform | null
}

/**
 * The frame a Player binding keyed on the actor `standInId` plays the avatar `avatarId` from, as the
 * scene placed them; null where the two hang from one parent — the keys are the avatar's as they
 * are —, or where the stand-in is no actor of the scene.
 */
export function avatarFrameOf(
  level: Level,
  standInId: string,
  avatarId: string,
): AvatarFrame | null {
  const byId = actorsById(level)
  const standIn = byId.get(standInId)
  const avatar = byId.get(avatarId)
  if (!standIn || !avatar || standIn.parentId === avatar.parentId) return null
  // The world frame `child` hangs in: its parent's, on a rig's mount as the document places it.
  const hungIn = (child: Actor): Transform | null =>
    child.parentId && byId.has(child.parentId)
      ? worldTransformOf(level, { ...child, transform: IDENTITY })
      : null
  return {
    own: standIn.transform,
    keyedIn: hungIn(standIn),
    under: placedUnder(byId, standIn, avatarId),
    avatarIn: hungIn(avatar),
  }
}

/**
 * Where `actor` stands in the frame of its ancestor `ancestorId`, each parent's transform folded
 * in as `worldTransformOf` folds them; null when it does not hang under it.
 */
function placedUnder(
  byId: ReadonlyMap<string, Actor>,
  actor: Actor,
  ancestorId: string,
): Transform | null {
  let transform = actor.transform
  const seen = new Set([actor.id])
  let parent = actor.parentId === null ? undefined : byId.get(actor.parentId)
  while (parent && !seen.has(parent.id)) {
    if (parent.id === ancestorId) return hungTransform(parent, transform)
    seen.add(parent.id)
    transform = composedTransform(parent.transform, hungTransform(parent, transform))
    parent = parent.parentId === null ? undefined : byId.get(parent.parentId)
  }
  return null
}

const plus = (one: Vec3, other: Vec3): Vec3 => [
  one[0] + other[0],
  one[1] + other[1],
  one[2] + other[2],
]
const times = (one: Vec3, other: Vec3): Vec3 => [
  one[0] * other[0],
  one[1] * other[1],
  one[2] * other[2],
]
/** Divided axis by axis; a frame squashed flat on an axis leaves that axis as it is. */
const over = (one: Vec3, other: Vec3): Vec3 => [
  one[0] / (other[0] || 1),
  one[1] / (other[1] || 1),
  one[2] / (other[2] || 1),
]
const AXES: readonly (0 | 1 | 2)[] = [0, 1, 2]

/** Three of a transform's nine numbers, from `from`: its position, its turn or its scale. */
const triple = (list: readonly number[], from: number): Vec3 => [
  list[from] ?? 0,
  list[from + 1] ?? 0,
  list[from + 2] ?? 0,
]

/** A transform with its turn read once. */
type Pose = { position: Vec3; turn: Quat; scale: Vec3 }

const poseOf = ({ position, rotation, scale }: Transform): Pose => ({
  position,
  turn: quatOf(rotation),
  scale,
})

/** `child`, a pose in `frame`'s space, in the space `frame` stands in (`composedTransform`). */
const into = (frame: Pose, child: Pose): Pose => ({
  position: plus(frame.position, rotated(times(child.position, frame.scale), frame.turn)),
  turn: qmul(frame.turn, child.turn),
  scale: times(frame.scale, child.scale),
})

/** `pose`, in the space `frame` stands in, read in `frame`'s own: `into`'s reverse. */
function outOf(frame: Pose, pose: Pose): Pose {
  const back = qinv(frame.turn)
  return {
    position: over(rotated(sub(pose.position, frame.position), back), frame.scale),
    turn: qmul(back, pose.turn),
    scale: over(pose.scale, frame.scale),
  }
}

/** The pose that puts a child standing `under` it at `pose`: `into(holding(pose, under), under)`
 *  is `pose`. */
function holding(pose: Pose, under: Pose): Pose {
  const turn = qmul(pose.turn, qinv(under.turn))
  const scale = over(pose.scale, under.scale)
  return {
    position: sub(pose.position, rotated(times(under.position, scale), turn)),
    turn,
    scale,
  }
}

/**
 * The avatar's pose, in its parent's frame, for the stand-in's nine numbers (position, degrees,
 * scale) in its own parent's: into the world through the stand-in's parent and its mount, onto the
 * avatar when the stand-in hangs under it, then out through the avatar's parent and its mount.
 */
function carrier(frame: AvatarFrame) {
  const [keyedIn, under, avatarIn] = [frame.keyedIn, frame.under, frame.avatarIn].map(one =>
    one ? poseOf(one) : null,
  )
  return (values: readonly number[]): Pose => {
    const local = poseOf({
      position: triple(values, 0),
      rotation: triple(values, 3),
      scale: triple(values, 6),
    })
    const world = keyedIn ? into(keyedIn, local) : local
    const avatar = under ? holding(world, under) : world
    return avatarIn ? outOf(avatarIn, avatar) : avatar
  }
}

/** `angle` a whole number of turns nearer `near`, degrees. */
const wound = (angle: number, near: number) => angle + 360 * Math.round((near - angle) / 360)

/**
 * The XYZ angles of `turn` in degrees nearest the last ones: either of the two triples a turn
 * has, each angle wound to them, so the line from one key to the next never goes the long way
 * round.
 */
function nearestAngles(turn: Quat, last: Vec3 | null): Vec3 {
  const [x, y, z] = eulerOf(turn)
  if (!last) return [x, y, z]
  const near = ([a, b, c]: Vec3): Vec3 => [wound(a, last[0]), wound(b, last[1]), wound(c, last[2])]
  const far = ([a, b, c]: Vec3) =>
    Math.abs(a - last[0]) + Math.abs(b - last[1]) + Math.abs(c - last[2])
  const plain = near([x, y, z])
  const other = near([x + 180, 180 - y, z + 180])
  return far(other) < far(plain) ? other : plain
}

/**
 * What a channel gives past its last key that stands still: its last value. One that gives none
 * there falls back to the stand-in's own at once, a step the frames after it keep one.
 */
const HOLDS: ReadonlySet<Extrapolation | undefined> = new Set([undefined, 'constant'])

/** The instant from which every channel stands still for good: none goes on past its last key. */
function stillFrom(channels: readonly SequenceChannel[]): Us {
  let still = -Infinity
  for (const { keys, postInfinity } of channels) {
    const last = keys[keys.length - 1]
    if (!last) continue
    if (keys.length > 1 && !HOLDS.has(postInfinity)) return Infinity
    still = Math.max(still, last.time)
  }
  return still
}

/**
 * The instants a carried track is keyed at: each frame of the sequence's rate over the range it
 * plays while a channel still moves — a section may play a sub-sequence far past its end, held
 * there —, the instant after every channel stops — the slope a last key leaves at, which nothing
 * plays past it, ends there: the avatar holds, never swinging on toward the end and back —, its end,
 * each key's own instant, and within the range the instant before it — where a held key steps,
 * the step stays one. A key out of the range is carried once, at its instant: the engine plays the
 * range alone, and a stray key an hour out is no hour of frames.
 */
function bakedTimes(
  channels: readonly SequenceChannel[],
  { start, end, fps }: Pick<Sequence, 'start' | 'end' | 'fps'>,
): Us[] {
  const step = SECOND / fps
  const still = stillFrom(channels)
  const moving = Math.min(end, still)
  const instants = new Set<Us>([end])
  if (still < end) instants.add(still + 1)
  for (let frame = 0; start + frame * step < moving; frame += 1)
    instants.add(Math.round(start + frame * step))
  for (const channel of channels)
    for (const { time } of channel.keys) {
      instants.add(time)
      if (time > start && time <= end) instants.add(time - 1)
    }
  return [...instants].sort((one, other) => one - other)
}

/** Seconds along the stand-in's slopes the avatar's are read over, either way. */
const NUDGE = 1e-3

/** A slope of the avatar's, from its poses `NUDGE` ahead and behind. */
const rateOf = (ahead: Vec3, behind: Vec3, axis: 0 | 1 | 2) =>
  (ahead[axis] - behind[axis]) / (2 * NUDGE)

/** A cubic key that leaves and arrives at `slope`: what the curve does there. */
const sloped = (time: Us, value: number, slope: number): SequenceKey => ({
  time,
  value,
  interpolation: 'cubic',
  tangentMode: 'user',
  arrive: slope,
  leave: slope,
})

/**
 * A transform track keyed on a Player binding's stand-in, carried through `frame` into the
 * avatar's parent's frame: its position and scale keyed cubic with their slopes carried too, its
 * turn keyed straight from frame to frame. A channel with no value there — no key, an
 * extrapolation of none — holds the stand-in's own, as the Sequence editor previews it.
 */
export function carriedTrack(
  track: SequenceTrack,
  frame: AvatarFrame,
  range: Pick<Sequence, 'start' | 'end' | 'fps'>,
): SequenceTrack {
  // A track with no key plays nothing: carried, it would hold the avatar at the stand-in's place.
  if (!hasKeys(track)) return track
  const rest = [...frame.own.position, ...frame.own.rotation, ...frame.own.scale]
  const avatarPose = carrier(frame)
  const keys: SequenceKey[][] = track.channels.map(() => [])
  let angles: Vec3 | null = null
  for (const time of bakedTimes(track.channels, range)) {
    const read = track.channels.map(
      (channel, index) =>
        readAt(channel.keys, time, channel) ?? { value: rest[index] ?? 0, slope: 0 },
    )
    // The avatar's slopes where the stand-in's lead: its pose a moment either way along them.
    const along = (by: number) => avatarPose(read.map(one => one.value + by * one.slope))
    const [pose, ahead, behind] = [along(0), along(NUDGE), along(-NUDGE)]
    angles = nearestAngles(pose.turn, angles)
    for (const axis of AXES) {
      const moving = rateOf(ahead.position, behind.position, axis)
      keys[axis]?.push(sloped(time, pose.position[axis], moving))
      keys[axis + 3]?.push(newKey(time, angles[axis], 'linear'))
      keys[axis + 6]?.push(sloped(time, pose.scale[axis], rateOf(ahead.scale, behind.scale, axis)))
    }
  }
  // Keyed over the whole range it plays: past its keys, each channel holds its end.
  return { ...track, channels: keys.map(channel => ({ keys: channel })) }
}
