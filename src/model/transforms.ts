import { DEG, rotate } from '@shared/vec3'
import { eulerOfQuat, quatOfEuler } from '@/runtime/animation/euler'
import { qmul, type Quat } from '@/runtime/animation/quat'
import type { Transform, Vec3 } from './level'

/**
 * A child's transform carried into its parent's space, so it can leave the parent without moving:
 * what ungrouping needs, since a group the hand has moved or turned holds its children where they
 * stand. Rotations are the level's own: degrees, XYZ order (the engine's `rotation.set`).
 *
 * Scale composes per axis, which is exact for a uniform parent scale or an unturned child — the
 * one case a TRS cannot hold is a sheared one, which no actor has.
 */

export const quatOf = ([x, y, z]: Vec3): Quat => quatOfEuler({ x: x * DEG, y: y * DEG, z: z * DEG })

export function rotated([x, y, z]: Vec3, [qx, qy, qz, qw]: Quat): Vec3 {
  const turned = rotate({ x, y, z }, { x: qx, y: qy, z: qz, w: qw })
  return [turned.x, turned.y, turned.z]
}

/** A rotation's Euler angles in degrees, XYZ, as the level writes them. */
export function eulerOf(q: Quat): Vec3 {
  const { x, y, z } = eulerOfQuat(q)
  return [tidy(x / DEG), tidy(y / DEG), tidy(z / DEG)]
}

/** Rounded off the float noise a round trip leaves, so 90° reads 90 in the Details panel. */
export const tidy = (value: number): number => Math.round(value * 1e6) / 1e6 || 0

export function composedTransform(parent: Transform, child: Transform): Transform {
  const turn = quatOf(parent.rotation)
  const [sx, sy, sz] = parent.scale
  const [cx, cy, cz] = child.position
  const [ox, oy, oz] = rotated([cx * sx, cy * sy, cz * sz], turn)
  const [px, py, pz] = parent.position
  return {
    position: [tidy(px + ox), tidy(py + oy), tidy(pz + oz)],
    rotation: eulerOf(qmul(turn, quatOf(child.rotation))),
    scale: [tidy(sx * child.scale[0]), tidy(sy * child.scale[1]), tidy(sz * child.scale[2])],
  }
}

/**
 * Points of a child's space in its parent's — `composedTransform`'s position, to the same digits —
 * the parent's turn read once: a box's eight corners paid eight rotations composed and read back.
 */
export function placedPoints(parent: Transform, points: readonly Vec3[]): Vec3[] {
  const turn = quatOf(parent.rotation)
  const [sx, sy, sz] = parent.scale
  const [px, py, pz] = parent.position
  return points.map(([cx, cy, cz]): Vec3 => {
    const [ox, oy, oz] = rotated([cx * sx, cy * sy, cz * sz], turn)
    return [tidy(px + ox), tidy(py + oy), tidy(pz + oz)]
  })
}

/**
 * A heading then a tilt — turned `yaw` radians about Y, then `pitch` about X, no roll — as a
 * quaternion x y z w written into `out` from 3, after the place a rig's mount pose holds there.
 */
export function uprightTurn(yaw: number, pitch: number, out: Float64Array): Float64Array {
  // Half the angles: a quaternion turns by twice its own.
  const sy = Math.sin(yaw / 2)
  const cy = Math.cos(yaw / 2)
  const sp = Math.sin(pitch / 2)
  const cp = Math.cos(pitch / 2)
  out[3] = cy * sp
  out[4] = sy * cp
  out[5] = -sy * sp
  out[6] = cy * cp
  return out
}

/** A rig's mount pose — x y z, then its turn as a quaternion (`railPose`, `cranePose`) — as a
 *  level transform. */
export function poseTransform(pose: Float64Array): Transform {
  const [x = 0, y = 0, z = 0, qx = 0, qy = 0, qz = 0, qw = 1] = pose
  return {
    position: [tidy(x), tidy(y), tidy(z)],
    rotation: eulerOf([qx, qy, qz, qw]),
    scale: [1, 1, 1],
  }
}
