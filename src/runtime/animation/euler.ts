import type { Vector3 } from '@shared/domain/transform'
import { clamp } from '@shared/numeric'
import type { Quat } from './quat'

/**
 * Euler angles in radians and the turn they make, in three.js's default `XYZ` order: the order
 * AI Desktop Studio writes a skeleton profile's rest pose in (`RetargetAlignment`), so a
 * correction made there turns a bone here exactly as it did there.
 */

export function quatOfEuler({ x, y, z }: Vector3): Quat {
  const [c1, c2, c3] = [Math.cos(x / 2), Math.cos(y / 2), Math.cos(z / 2)]
  const [s1, s2, s3] = [Math.sin(x / 2), Math.sin(y / 2), Math.sin(z / 2)]
  return [
    s1 * c2 * c3 + c1 * s2 * s3,
    c1 * s2 * c3 - s1 * c2 * s3,
    c1 * c2 * s3 + s1 * s2 * c3,
    c1 * c2 * c3 - s1 * s2 * s3,
  ]
}

export function eulerOfQuat([x, y, z, w]: Quat): Vector3 {
  const m11 = 1 - 2 * (y * y + z * z)
  const m12 = 2 * (x * y - z * w)
  const m13 = 2 * (x * z + y * w)
  const m22 = 1 - 2 * (x * x + z * z)
  const m23 = 2 * (y * z - x * w)
  const m32 = 2 * (y * z + x * w)
  const m33 = 1 - 2 * (x * x + y * y)
  const pitch = Math.asin(clamp(m13, -1, 1))
  // Past this the turn about Y is a quarter: X and Z spin about one axis and only their sum counts.
  if (Math.abs(m13) < 0.9999999)
    return { x: Math.atan2(-m23, m33), y: pitch, z: Math.atan2(-m12, m11) }
  return { x: Math.atan2(m32, m22), y: pitch, z: 0 }
}
