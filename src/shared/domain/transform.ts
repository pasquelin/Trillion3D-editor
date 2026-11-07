import { isRecord } from '../guards'

/**
 * The part of AI Desktop Studio's `shared/domain/transform.ts` a skeleton profile's rest pose is
 * read with (`skeletonProfile.ts`), word for word; the camera views and moved parts it also holds
 * have no caller here.
 */

export type Vector3 = { x: number; y: number; z: number }

export type Transform = {
  position: Vector3
  /** Euler angles, in radians. */
  rotation: Vector3
  scale: Vector3
}

function isVector3(value: unknown): value is Vector3 {
  if (!isRecord(value)) return false
  return typeof value.x === 'number' && typeof value.y === 'number' && typeof value.z === 'number'
}

export function isTransform(value: unknown): value is Transform {
  if (!isRecord(value)) return false
  return isVector3(value.position) && isVector3(value.rotation) && isVector3(value.scale)
}

export function finiteTransform(transform: Transform): boolean {
  return (
    finiteVector3(transform.position) &&
    finiteVector3(transform.rotation) &&
    finiteVector3(transform.scale)
  )
}

const finiteVector3 = (vector: Vector3): boolean =>
  Number.isFinite(vector.x) && Number.isFinite(vector.y) && Number.isFinite(vector.z)
