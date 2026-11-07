import { clamp } from '@shared/numeric'
import { TO_DEGREES } from '@shared/vec3'
import type { Transform, Vec3 } from '@/model/level'
import { quatOf, rotated } from '@/model/transforms'
import { eulerOfQuat } from '@/runtime/animation/euler'
import { distance, qinv, qmul, sub, type Quat } from '@/runtime/animation/quat'
import { wrapDegrees } from '@/templates/build'

/**
 * Where something stands and which way it looks, in the terms a camera move is thought in. A level
 * stores rotations as XYZ Euler angles, whose Y stops at a quarter turn with X and Z flipping past
 * it: a shot is worked out in yaw, pitch and roll, and written as the angles nearest the last key.
 */

/** Degrees: turned about the world's up, then raised, then leaned about its own view. */
export type Look = { yaw: number; pitch: number; roll: number }

export type Pose = { position: Vec3; look: Look }

export const UP: Vec3 = [0, 1, 0]

export const quatOfLook = ({ yaw, pitch, roll }: Look): Quat =>
  qmul(qmul(quatOf([0, yaw, 0]), quatOf([pitch, 0, 0])), quatOf([0, 0, roll]))

export const forwardOf = (look: Look): Vec3 => rotated([0, 0, -1], quatOfLook(look))
export const rightOf = (look: Look): Vec3 => rotated([1, 0, 0], quatOfLook(look))

export function lookOf(rotation: Vec3): Look {
  const turn = quatOf(rotation)
  const [fx, fy, fz] = rotated([0, 0, -1], turn)
  const rightY = rotated([1, 0, 0], turn)[1]
  const upY = rotated([0, 1, 0], turn)[1]
  return {
    yaw: Math.atan2(-fx, -fz) * TO_DEGREES,
    pitch: Math.asin(clamp(fy, -1, 1)) * TO_DEGREES,
    roll: Math.atan2(rightY, upY) * TO_DEGREES,
  }
}

export function lookAt(from: Vec3, to: Vec3, roll = 0): Look {
  const [dx, dy, dz] = sub(to, from)
  return {
    yaw: Math.atan2(-dx, -dz) * TO_DEGREES,
    pitch: Math.atan2(dy, Math.hypot(dx, dz)) * TO_DEGREES,
    roll,
  }
}

/** Part of the way from one look to the other, round the short side. */
export const mixLook = (from: Look, to: Look, share: number): Look => ({
  yaw: from.yaw + wrapDegrees(to.yaw - from.yaw) * share,
  pitch: from.pitch + (to.pitch - from.pitch) * share,
  roll: from.roll + (to.roll - from.roll) * share,
})

/**
 * The XYZ angles of a turn nearest `near`. A turn has two sets of angles, and each angle is good
 * for any number of full turns: choosing the closest is what keeps a curve between two keys from
 * spinning the long way round.
 */
export function eulerNear(turn: Quat, near: Vec3): Vec3 {
  const { x, y, z } = eulerOfQuat(turn)
  const [a, b, c] = [x * TO_DEGREES, y * TO_DEGREES, z * TO_DEGREES]
  const closest = (angle: number, index: number) => {
    const held = near[index] ?? 0
    return held + wrapDegrees(angle - held)
  }
  const one: Vec3 = [closest(a, 0), closest(b, 1), closest(c, 2)]
  const other: Vec3 = [closest(a + 180, 0), closest(180 - b, 1), closest(c + 180, 2)]
  const away = (set: Vec3) => distance(set, near)
  return away(one) <= away(other) ? one : other
}

export const plus = ([x, y, z]: Vec3, [dx, dy, dz]: Vec3, by = 1): Vec3 => [
  x + dx * by,
  y + dy * by,
  z + dz * by,
]

export const mix = (from: Vec3, to: Vec3, share: number): Vec3 => plus(from, sub(to, from), share)

/** The direction from one point to another, flat on the ground; `fallback` when one is over the other. */
export function flatDirection(from: Vec3, to: Vec3, fallback: Vec3): Vec3 {
  const [dx, , dz] = sub(to, from)
  const length = Math.hypot(dx, dz)
  return length > 1e-6 ? [dx / length, 0, dz / length] : fallback
}

/** A world point in the space of a parent standing at `parent`. */
export function pointInParent(parent: Transform, point: Vec3): Vec3 {
  const [x, y, z] = rotated(sub(point, parent.position), qinv(quatOf(parent.rotation)))
  const [sx, sy, sz] = parent.scale
  return [x / (sx || 1), y / (sy || 1), z / (sz || 1)]
}

/** A world turn in the space of a parent standing at `parent`. */
export const turnInParent = (parent: Transform, turn: Quat): Quat =>
  qmul(qinv(quatOf(parent.rotation)), turn)
