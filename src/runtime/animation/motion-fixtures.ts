import {
  poseAt,
  restWorldOf,
  worldOf,
  type Motion,
  type MotionBone,
  type MotionClip,
  type MotionTrack,
} from './motion'
import { qmul, qnorm, type Quat, type Vec } from './quat'

/**
 * A skeleton built as AI Desktop Studio's library clips are (`public/animations/<Name>`): an
 * `Armature` turned a quarter about X and scaled to centimetres, the VRM names of the humanoid
 * roles under it, some joints turned at rest — and a one-second walk of it.
 */

export const turnAbout = (axis: Vec, degrees: number): Quat => {
  const half = (degrees * Math.PI) / 360
  const sin = Math.sin(half)
  return qnorm([axis[0] * sin, axis[1] * sin, axis[2] * sin, Math.cos(half)])
}

/** Two rotations alike up to the sign a quaternion carries. */
export const sameTurn = (a: Quat, b: Quat) =>
  Math.abs(Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]) - 1) < 1e-4

const indexOf = (bones: readonly MotionBone[], name: string) =>
  bones.findIndex(bone => bone.name === name)

/** A joint's world turn `time` seconds into `clip`. */
export const turnOf = (
  bones: readonly MotionBone[],
  name: string,
  clip: MotionClip,
  time: number,
) => worldOf(bones, poseAt(bones, clip, time)).turn[indexOf(bones, name)] ?? [0, 0, 0, 1]

/** A joint's world turn at rest. */
export const restTurnOf = (bones: readonly MotionBone[], name: string) =>
  restWorldOf(bones).turn[indexOf(bones, name)] ?? [0, 0, 0, 1]

type Joint = [name: string, parent: string | null, t: Vec, q?: Quat]

const JOINTS: Joint[] = [
  ['Armature', null, [0, 0, 0], turnAbout([1, 0, 0], 90)],
  ['Hips', 'Armature', [0, 0, -100], turnAbout([1, 0, 0], -90)],
  ['Spine', 'Hips', [0, 10, 0]],
  ['Chest', 'Spine', [0, 12, 0], turnAbout([1, 0, 0], 5)],
  ['UpperChest', 'Chest', [0, 12, 0]],
  ['Neck', 'UpperChest', [0, 14, 0]],
  ['Head', 'Neck', [0, 8, 0]],
  ['LeftShoulder', 'UpperChest', [6, 12, 0], turnAbout([0, 0, 1], -90)],
  ['LeftUpperArm', 'LeftShoulder', [0, 12, 0]],
  ['LeftLowerArm', 'LeftUpperArm', [0, 26, 0]],
  ['LeftHand', 'LeftLowerArm', [0, 24, 0]],
  ['RightShoulder', 'UpperChest', [-6, 12, 0], turnAbout([0, 0, 1], 90)],
  ['RightUpperArm', 'RightShoulder', [0, 12, 0]],
  ['RightLowerArm', 'RightUpperArm', [0, 26, 0]],
  ['RightHand', 'RightLowerArm', [0, 24, 0]],
  ['LeftUpperLeg', 'Hips', [9, -6, 0], turnAbout([0, 0, 1], 180)],
  ['LeftLowerLeg', 'LeftUpperLeg', [0, 42, 0]],
  ['LeftFoot', 'LeftLowerLeg', [0, 42, 0], turnAbout([1, 0, 0], 60)],
  ['LeftToes', 'LeftFoot', [0, 16, 0]],
  ['RightUpperLeg', 'Hips', [-9, -6, 0], turnAbout([0, 0, 1], 180)],
  ['RightLowerLeg', 'RightUpperLeg', [0, 42, 0]],
  ['RightFoot', 'RightLowerLeg', [0, 42, 0], turnAbout([1, 0, 0], 60)],
  ['RightToes', 'RightFoot', [0, 16, 0]],
]

export function libraryBones(rename: (name: string) => string = name => name): MotionBone[] {
  const names = JOINTS.map(([name]) => name)
  return JOINTS.map(([name, parent, t, q]) => ({
    name: rename(name),
    parent: parent === null ? -1 : names.indexOf(parent),
    t,
    q: q ?? [0, 0, 0, 1],
    s: name === 'Armature' ? [0.01, 0.01, 0.01] : [1, 1, 1],
  }))
}

const KEYS = 31
const times = Array.from({ length: KEYS }, (_, at) => at / (KEYS - 1))

/** A joint swinging about X by `degrees` and back, from its rest. */
function swing(bones: readonly MotionBone[], name: string, degrees: number): MotionTrack {
  const rest = bones.find(bone => bone.name === name)?.q ?? [0, 0, 0, 1]
  const values = times.flatMap(time =>
    qmul(rest, turnAbout([1, 0, 0], degrees * Math.sin(time * 2 * Math.PI))),
  )
  return { bone: name, path: 'rotation', times, values, interpolation: 'linear' }
}

export function libraryWalk(): Motion {
  const bones = libraryBones()
  // The hips go 120 cm forward (the Armature's +Y is the world's −Z… its local +Y) and bob.
  const travel = times.flatMap(time => [0, 120 * time, -100 + 3 * Math.sin(time * 4 * Math.PI)])
  return {
    bones,
    clips: [
      {
        name: 'Walk',
        duration: 1,
        tracks: [
          { bone: 'Hips', path: 'translation', times, values: travel, interpolation: 'linear' },
          swing(bones, 'Chest', 8),
          swing(bones, 'LeftUpperLeg', 30),
          swing(bones, 'LeftLowerLeg', -40),
          swing(bones, 'RightUpperLeg', -30),
          { ...swing(bones, 'RightLowerLeg', 40), interpolation: 'step' },
        ],
      },
    ],
  }
}
