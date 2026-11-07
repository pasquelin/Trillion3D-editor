import { directionFromAngles, type SphericalAngles } from '@shared/domain/angles'

/**
 * Which gesture a drag inside a skybox is — ported from AI Desktop Studio. There is no widget to
 * aim at, the sun is a bright patch of the picture, so the pointer decides by where it is looking:
 * close enough to the sun and the drag moves it, anywhere else and the drag turns the head.
 *
 * No raycast against a sphere: with the camera at the centre, the ray's direction IS the direction
 * being looked at, the same thing the sun is stored as.
 */
export type SkyboxGesture = 'sun' | 'look'

/** Radians. About fifteen degrees: a comfortable target without stealing ordinary drags. */
export const SUN_GRAB_ANGLE = 0.26

/** A unit direction. */
type Ray = { x: number; y: number; z: number }

export function gestureFor(
  rayDirection: Ray,
  sun: SphericalAngles,
  tolerance: number = SUN_GRAB_ANGLE,
): SkyboxGesture {
  const { x, y, z } = directionFromAngles(sun)
  // As a cosine rather than an angle: no `acos` per pointer move, and it flips the same way.
  const alignment = rayDirection.x * x + rayDirection.y * y + rayDirection.z * z
  return alignment >= Math.cos(tolerance) ? 'sun' : 'look'
}
