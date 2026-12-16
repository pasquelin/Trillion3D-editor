import type { Vector3 } from '@shared/domain/transform'
import { eulerFromRotationMatrix } from '#engine/packages/math/src/matrix/euler.ts'
import { localTurnQuaternion } from '#engine/packages/math/src/quaternion/quaternion.ts'
import type { Quat } from './quat'

/**
 * Euler angles in radians and the turn they make, in three.js's default `XYZ` order: the order
 * AI Desktop Studio writes a skeleton profile's rest pose in (`RetargetAlignment`), so a
 * correction made there turns a bone here exactly as it did there.
 */

export function quatOfEuler({ x, y, z }: Vector3): Quat {
  const [qx, qy, qz, qw] = localTurnQuaternion(new Float64Array(4), x, y, z)
  return [qx, qy, qz, qw]
}

/**
 * The angles are the engine's reading of the turn's matrix. The matrix is written here rather than
 * by the engine's `rotationMatrix4`, which doubles before it multiplies: in the subnormal range a
 * product rounds otherwise there, and an angle would differ in its last bit.
 */
export function eulerOfQuat([x, y, z, w]: Quat): Vector3 {
  const m11 = 1 - 2 * (y * y + z * z)
  const m12 = 2 * (x * y - z * w)
  const m13 = 2 * (x * z + y * w)
  const m22 = 1 - 2 * (x * x + z * z)
  const m23 = 2 * (y * z - x * w)
  const m32 = 2 * (y * z + x * w)
  const m33 = 1 - 2 * (x * x + y * y)
  // Column-major; the entries the XYZ reading never looks at stay zero.
  const columns = [m11, 0, 0, 0, m12, m22, m32, 0, m13, m23, m33, 0, 0, 0, 0, 1]
  const [ax, ay, az] = eulerFromRotationMatrix([0, 0, 0], columns)
  return { x: ax, y: ay, z: az }
}
