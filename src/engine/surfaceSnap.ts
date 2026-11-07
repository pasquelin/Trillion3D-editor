/**
 * Laying what is dragged onto whatever is under it — AI Desktop Studio's `surfaceSnap.ts`, on
 * plain numbers rather than three.js objects. The turn is applied first and the lift measured
 * after it, or an object tipped onto a slope sinks by however much its own rotation just changed
 * its lowest point.
 */

import { cross, dot, multiply, normalize, rotate, type Quat, type V3 } from '@shared/vec3'

/** Metres above the box a downward ray starts from, so a face flush with it is not missed. */
const RAY_LIFT = 0.001

/** Where a downward ray starts to find what a box is standing over. */
export function surfaceRayFrom(min: V3, max: V3): V3 {
  return { x: (min.x + max.x) / 2, y: max.y + RAY_LIFT, z: (min.z + max.z) / 2 }
}

/** Metres to raise what is dragged so its lowest point rests `offset` above `surfaceY`. */
export function surfaceLift(bottomY: number, surfaceY: number, offset: number): number {
  return surfaceY + offset - bottomY
}

const Y: V3 = { x: 0, y: 1, z: 0 }

/** The shortest turn taking unit vector `from` onto unit vector `to`. */
function turnBetween(from: V3, to: V3): Quat {
  const along = dot(from, to)
  // Opposite: any axis square to `from` will do.
  if (along < -0.999999)
    return { ...normalize(cross(from, Math.abs(from.x) > 0.9 ? Y : { x: 1, y: 0, z: 0 })), w: 0 }
  const half = { ...cross(from, to), w: 1 + along }
  const length = Math.hypot(half.x, half.y, half.z, half.w)
  return { x: half.x / length, y: half.y / length, z: half.z / length, w: half.w / length }
}

/**
 * The world turn that lays what is dragged along a slope: composed onto what it already wears,
 * from where ITS up points, so a prop dropped on a ramp keeps its heading and only its up leaves
 * the vertical.
 */
export function surfaceTurn(normal: V3, held: Quat): Quat {
  return multiply(turnBetween(normalize(rotate(Y, held)), normalize(normal)), held)
}
