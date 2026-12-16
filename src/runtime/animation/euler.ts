import type { Vector3 } from '@shared/domain/transform'
import { eulerFromRotationMatrix } from '#engine/packages/math/src/matrix/euler.ts'
import { localTurnQuaternion } from '#engine/packages/math/src/quaternion/quaternion.ts'
import type { Quat } from './quat'

/**
 * Euler angles in radians and the turn they make, in three.js's default `XYZ` order: the order
 * AI Desktop Studio writes a skeleton profile's rest pose in (`RetargetAlignment`), so a
 * correction made there turns a bone here exactly as it did there.
 */

/** The engine's answers, written here and copied out: no buffer made per call. */
const TURN = new Float64Array(4)
const ANGLES = new Float64Array(3)
/** Column-major; the entries the XYZ reading never looks at stay zero. */
const COLUMNS = Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1)

export function quatOfEuler({ x, y, z }: Vector3): Quat {
  localTurnQuaternion(TURN, x, y, z)
  return [TURN[0], TURN[1], TURN[2], TURN[3]]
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
  COLUMNS[0] = m11
  COLUMNS[4] = m12
  COLUMNS[5] = m22
  COLUMNS[6] = m32
  COLUMNS[8] = m13
  COLUMNS[9] = m23
  COLUMNS[10] = m33
  eulerFromRotationMatrix(ANGLES, COLUMNS)
  return { x: ANGLES[0], y: ANGLES[1], z: ANGLES[2] }
}
