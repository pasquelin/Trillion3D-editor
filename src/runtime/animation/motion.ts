import {
  compose,
  IDENTITY_TURN,
  mmul,
  ONE,
  qmul,
  qnorm,
  qslerp,
  ZERO,
  type Mat,
  type Quat,
  type Vec,
} from './quat'
import { clamp } from '@shared/numeric'
import { hermite, lastAtOrBefore } from './curveMath'

/**
 * A motion as the editor reads it off a file or a loaded model, before any engine sees it: the
 * joints at rest and the clips that move them, by joint name — the address an engine track uses
 * (`Hips.quaternion`). Pure data, so a retarget is measured without a GPU.
 */

/** A joint at rest: its parent's index in the list (-1 for a root) and its local pose. */
export type MotionBone = { name: string; parent: number; t: Vec; q: Quat; s: Vec }

export type MotionPath = 'rotation' | 'translation' | 'scale'

/** glTF's three: a straight line, the earlier key held, or a cubic spline with tangents. */
export type MotionInterpolation = 'linear' | 'step' | 'cubic'

export type MotionTrack = {
  bone: string
  path: MotionPath
  times: ArrayLike<number>
  /** Per key, four numbers for a rotation, three otherwise; a cubic key holds in, value, out. */
  values: ArrayLike<number>
  interpolation: MotionInterpolation
}

/**
 * A notify: an event at a time of the clip, put on the game's bus whenever a model playing
 * the clip passes it. Saved in the motion file itself (`motionGlb.ts`), so every model that plays
 * the clip hears it.
 */
export type MotionNotify = { id: string; name: string; time: number }

export type MotionClip = {
  name: string
  duration: number
  tracks: MotionTrack[]
  /** Seconds into the clip, in time order. */
  notifies?: MotionNotify[]
}

export type Motion = { bones: MotionBone[]; clips: MotionClip[] }

const widthOf = (path: MotionPath) => (path === 'rotation' ? 4 : 3)

function valueAt(track: MotionTrack, key: number, part: number): number[] {
  const width = widthOf(track.path)
  // A cubic key holds its in-tangent, its value and its out-tangent, in that order.
  const stride = track.interpolation === 'cubic' ? width * 3 : width
  const from = key * stride + part * width
  return Array.from({ length: width }, (_, k) => Number(track.values[from + k] ?? 0))
}

/** The track's value at `time`, held at both ends. */
export function sampleTrack(track: MotionTrack, time: number): number[] {
  const { times } = track
  const valuePart = track.interpolation === 'cubic' ? 1 : 0
  const last = times.length - 1
  const key = lastAtOrBefore(times.length, at => times[at] ?? 0, time)
  if (last <= 0 || key >= last || time <= (times[0] ?? 0)) return valueAt(track, key, valuePart)
  const start = times[key] ?? 0
  const span = (times[key + 1] ?? start) - start
  const k = span > 0 ? clamp((time - start) / span, 0, 1) : 0
  if (track.interpolation === 'step') return valueAt(track, key, 0)
  if (track.interpolation === 'cubic') {
    const p0 = valueAt(track, key, 1)
    const m0 = valueAt(track, key, 2)
    const p1 = valueAt(track, key + 1, 1)
    const m1 = valueAt(track, key + 1, 0)
    const value = p0.map((v, i) => hermite(k, v, m0[i] ?? 0, p1[i] ?? 0, m1[i] ?? 0, span))
    return track.path === 'rotation' ? qnorm(asQuat(value)) : value
  }
  const a = valueAt(track, key, 0)
  const b = valueAt(track, key + 1, 0)
  if (track.path === 'rotation') return qslerp(asQuat(a), asQuat(b), k)
  return a.map((v, i) => v + ((b[i] ?? v) - v) * k)
}

const asQuat = (v: readonly number[]): Quat => [v[0] ?? 0, v[1] ?? 0, v[2] ?? 0, v[3] ?? 1]
const asVec = (v: readonly number[]): Vec => [v[0] ?? 0, v[1] ?? 0, v[2] ?? 0]

type LocalPose = { t: Vec; q: Quat; s: Vec }

/** Every joint's local pose at `time`: its rest, with what the clip moves written over it. */
export function poseAt(bones: readonly MotionBone[], clip: MotionClip, time: number): LocalPose[] {
  const index = new Map(bones.map((bone, at) => [bone.name, at]))
  const poses = restOf(bones)
  for (const track of clip.tracks) {
    const pose = poses[index.get(track.bone) ?? -1]
    if (!pose) continue
    const value = sampleTrack(track, time)
    if (track.path === 'rotation') pose.q = asQuat(value)
    else if (track.path === 'translation') pose.t = asVec(value)
    else pose.s = asVec(value)
  }
  return poses
}

/** Parents before children: the order a world pose is built in. */
export function parentsFirst(bones: readonly MotionBone[]): number[] {
  const children = new Map<number, number[]>()
  bones.forEach((bone, at) => {
    const list = children.get(bone.parent) ?? []
    list.push(at)
    children.set(bone.parent, list)
  })
  const order: number[] = []
  const visit = (at: number) => {
    order.push(at)
    for (const child of children.get(at) ?? []) visit(child)
  }
  for (const root of children.get(-1) ?? []) visit(root)
  return order
}

type WorldPose = { matrix: Mat[]; turn: Quat[] }

/** Every joint's world matrix and world turn for the local poses given, from the roots down. */
export function worldOf(bones: readonly MotionBone[], poses: readonly LocalPose[]): WorldPose {
  const matrix: Mat[] = []
  const turn: Quat[] = []
  for (const at of parentsFirst(bones)) {
    const pose = poses[at] ?? { t: ZERO, q: IDENTITY_TURN, s: ONE }
    const up = bones[at]?.parent ?? -1
    const local = compose(pose.t, pose.q, pose.s)
    matrix[at] = up < 0 ? local : mmul(matrix[up] ?? local, local)
    turn[at] = up < 0 ? pose.q : qnorm(qmul(turn[up] ?? IDENTITY_TURN, pose.q))
  }
  return { matrix, turn }
}

/** The rest pose as local poses. */
const restOf = (bones: readonly MotionBone[]): LocalPose[] =>
  bones.map(bone => ({ t: bone.t, q: bone.q, s: bone.s }))

/** Every joint's world matrix and turn at rest. */
export const restWorldOf = (bones: readonly MotionBone[]): WorldPose =>
  worldOf(bones, restOf(bones))
