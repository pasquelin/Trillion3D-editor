import { DEG } from '@shared/vec3'
import type { ActorOf, Transform } from './level'
import { poseTransform, uprightTurn } from './transforms'

/**
 * A camera crane's arm and mount, the reference editor's Camera Rig Crane: the arm swings round a
 * pivot above the base (yaw, about Y), tilts on it (pitch, about X) and reaches out along its −Z;
 * the mount hangs under its end. Unlocked, the mount keeps level and faces the base's −Z, as the
 * reference's mount does by default; each lock turns it with the arm on that axis.
 */

/** Metres: the pivot's height above the base, the reference's 70 cm. */
export const CRANE_PIVOT = 0.7
/** Metres: how far under the arm's end the mount hangs, the reference's 15 cm underslung mount. */
export const CRANE_DROP = 0.15

/** What places a crane's mount: its arm, degrees and metres, and its two locks. */
export type CraneArm = Pick<
  ActorOf<'cameraCrane'>,
  'armLength' | 'armPitch' | 'armYaw' | 'lockMountPitch' | 'lockMountYaw'
>

/**
 * The mount of a crane whose arm is `arm`, into `out`: where it stands in the crane's frame, x y z,
 * then its turn as a quaternion x y z w. Writes into `out` alone, every frame a sequence moves the
 * arm; a length below 0 reaches nowhere.
 */
export function cranePose(arm: CraneArm, out: Float64Array): Float64Array {
  const length = Math.max(arm.armLength, 0)
  const pitch = arm.armPitch * DEG
  const yaw = arm.armYaw * DEG
  // The mount's place in the arm's frame, (0, −drop, −length), tilted about X, then swung about Y.
  const y = length * Math.sin(pitch) - CRANE_DROP * Math.cos(pitch)
  const z = -length * Math.cos(pitch) - CRANE_DROP * Math.sin(pitch)
  out[0] = z * Math.sin(yaw)
  out[1] = CRANE_PIVOT + y
  out[2] = z * Math.cos(yaw)
  return uprightTurn(
    arm.lockMountYaw === true ? yaw : 0,
    arm.lockMountPitch === true ? pitch : 0,
    out,
  )
}

/** Where a camera crane's mount stands in its frame, as its document says: what its children hang
 *  at (`mountOf`). */
export const craneMount = (crane: ActorOf<'cameraCrane'>): Transform =>
  poseTransform(cranePose(crane, new Float64Array(7)))
