import { HUMANOID_SIDES, type HumanoidRole } from '@shared/domain/humanoid'
import type { Transform } from '@shared/domain/transform'
import { eulerOfQuat } from './euler'
import { restWorldOf, type MotionBone } from './motion'
import {
  cross,
  dot,
  IDENTITY_TURN,
  lengthOf,
  positionOf,
  qinv,
  qmul,
  qnorm,
  sub,
  type Quat,
  type Vec,
} from './quat'
import {
  alignedBonesOf,
  boneWith,
  limbRole,
  rolesOf,
  type Limb,
  type RetargetProfile,
} from './retargetProfile'

/**
 * The automatic alignment of a retarget pose: each limb bone of one skeleton turned so it points
 * where the other's points at rest — an A-pose character made to stand in the T-pose of a motion,
 * or the other way. What it writes is the
 * profile's reference pose (ADS's `restPose`): the file's skeleton stays as it is.
 */

/** Each limb bone and the one it points at, shoulders first: a parent turned before its child. */
const LIMBS: readonly [HumanoidRole, HumanoidRole][] = HUMANOID_SIDES.flatMap(side => {
  const pairs: [Limb, Limb][] = [
    ['Shoulder', 'UpperArm'],
    ['UpperArm', 'LowerArm'],
    ['LowerArm', 'Hand'],
    ['UpperLeg', 'LowerLeg'],
    ['LowerLeg', 'Foot'],
    ['Foot', 'Toes'],
  ]
  return pairs.map(([from, to]): [HumanoidRole, HumanoidRole] => [
    limbRole(side, from),
    limbRole(side, to),
  ])
})

/** The shortest turn taking direction `a` onto direction `b`. */
function turnBetween(a: Vec, b: Vec): Quat | null {
  const [la, lb] = [lengthOf(a), lengthOf(b)]
  if (la < 1e-9 || lb < 1e-9) return null
  const cos = dot(a, b) / (la * lb)
  if (cos > 1 - 1e-9) return IDENTITY_TURN
  if (cos < -1 + 1e-9) {
    // Opposite: any axis square to `a` turns it round; the one nearest the world's up reads best.
    const axis = cross(a, Math.abs(a[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0])
    const n = lengthOf(axis)
    return [axis[0] / n, axis[1] / n, axis[2] / n, 0]
  }
  const [x, y, z] = cross(a, b)
  return qnorm([x, y, z, la * lb + dot(a, b)])
}

/**
 * The reference pose of `moved` with each of its limb bones pointing as `toward`'s do, the rest of
 * its reference pose kept. Both read through their profiles — their roles and their own
 * reference poses. A limb either skeleton lacks is left as it stands.
 */
export function alignedPose(
  moved: { bones: readonly MotionBone[]; profile?: RetargetProfile },
  toward: { bones: readonly MotionBone[]; profile?: RetargetProfile },
): NonNullable<RetargetProfile['restPose']> {
  const rolesMoved = rolesOf(moved.bones, moved.profile)
  const rolesToward = rolesOf(toward.bones, toward.profile)
  const goal = alignedBonesOf(toward.bones, toward.profile)
  const goalWorld = restWorldOf(goal).matrix
  let bones = [...alignedBonesOf(moved.bones, moved.profile)]
  const restPose: Record<string, Transform> = { ...moved.profile?.restPose }
  for (const [from, to] of LIMBS) {
    const [bone, tip] = [boneWith(rolesMoved, from), boneWith(rolesMoved, to)]
    const [mark, markTip] = [boneWith(rolesToward, from), boneWith(rolesToward, to)]
    const at = bones.findIndex(one => one.name === bone)
    const tipAt = bones.findIndex(one => one.name === tip)
    const [goalAt, goalTip] = [
      goal.findIndex(one => one.name === mark),
      goal.findIndex(one => one.name === markTip),
    ]
    const held = bones[at]
    if (!held || tipAt < 0 || goalAt < 0 || goalTip < 0) continue
    const world = restWorldOf(bones)
    const pointing = sub(positionOf(world.matrix[tipAt] ?? []), positionOf(world.matrix[at] ?? []))
    const wanted = sub(positionOf(goalWorld[goalTip] ?? []), positionOf(goalWorld[goalAt] ?? []))
    const turn = turnBetween(pointing, wanted)
    if (!turn || turn === IDENTITY_TURN) continue
    const parent = held.parent < 0 ? IDENTITY_TURN : (world.turn[held.parent] ?? IDENTITY_TURN)
    const turned = qnorm(qmul(qinv(parent), qmul(turn, world.turn[at] ?? IDENTITY_TURN)))
    bones = bones.map((one, index) => (index === at ? { ...one, q: turned } : one))
    restPose[held.name] = transformOf({ ...held, q: turned })
  }
  return restPose
}

/** A bone's rest as ADS's profile writes it: Euler angles in radians. */
export function transformOf(bone: MotionBone): Transform {
  const [x, y, z] = bone.t
  const [sx, sy, sz] = bone.s
  return {
    position: { x, y, z },
    rotation: eulerOfQuat(bone.q),
    scale: { x: sx, y: sy, z: sz },
  }
}
