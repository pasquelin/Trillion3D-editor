import { clamp } from '../numeric'

/**
 * Spherical angles and the direction they stand for — ported from AI Desktop Studio: the sun of a
 * skybox, and a camera that turns its head in place.
 *
 * Convention, shared with `domain/skybox`: azimuth `0` aims at `+Z` and grows towards `+X`;
 * elevation is `0` at the horizon, `+PI/2` at the zenith.
 */
export type SphericalAngles = {
  elevation: number
  azimuth: number
}

type Direction = { x: number; y: number; z: number }

const TWO_PI = Math.PI * 2

/**
 * Just short of the pole. Exactly at it the direction is vertical and the azimuth stops meaning
 * anything, so a camera clamped to the pole loses which way it was facing.
 */
export const POLE_LIMIT = Math.PI / 2 - 1e-3

/** Wraps an angle into `[0, 2PI)`, so two azimuths aiming the same way compare equal. */
export function normalizeAzimuth(azimuth: number): number {
  const wrapped = azimuth % TWO_PI
  return wrapped < 0 ? wrapped + TWO_PI : wrapped
}

export function clampElevation(elevation: number): number {
  return clamp(elevation, -POLE_LIMIT, POLE_LIMIT)
}

/** Unit vector pointing from the origin along the given angles. */
export function directionFromAngles({ elevation, azimuth }: SphericalAngles): Direction {
  const horizontal = Math.cos(elevation)
  return {
    x: horizontal * Math.sin(azimuth),
    y: Math.sin(elevation),
    z: horizontal * Math.cos(azimuth),
  }
}

/**
 * The angles a direction stands for — the inverse of `directionFromAngles`. Normalized here: a ray
 * off unit length by a rounding error would push `asin` out of range and answer `NaN`. `fallback`
 * answers the ray of no length, where no angle is more true than another.
 */
export function anglesFromDirection(
  direction: Direction,
  fallback: SphericalAngles,
): SphericalAngles {
  const { x, y, z } = direction
  const length = Math.hypot(x, y, z)
  if (length === 0) return fallback
  return {
    elevation: Math.asin(clamp(y / length, -1, 1)),
    azimuth: normalizeAzimuth(Math.atan2(x, z)),
  }
}
