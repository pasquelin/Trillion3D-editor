import { z } from 'zod'

/**
 * The circle brush's four falloff shapes: full strength out to `(1 - falloff) × radius`, then a
 * fade over the rest of the radius. `linear` is AI Desktop Studio's `diskFalloff` exactly, which
 * is why it stays the default rather than the more usual `smooth`.
 */
export const FalloffShape = z.enum(['linear', 'smooth', 'spherical', 'tip'])
export type FalloffShape = z.infer<typeof FalloffShape>

export const FALLOFF_SHAPES: readonly FalloffShape[] = FalloffShape.options

export const DEFAULT_FALLOFF_SHAPE: FalloffShape = 'linear'

/** The brush's weight, 0 to 1, at `distance` from its centre. */
export function falloffWeight(
  distance: number,
  radius: number,
  falloff: number,
  shape: FalloffShape,
): number {
  if (distance > radius) return 0
  if (falloff <= 0 || radius <= 0) return 1
  const band = Math.min(falloff, 1) * radius
  const inner = radius - band
  if (distance <= inner) return 1
  const t = (distance - inner) / band
  switch (shape) {
    case 'linear':
      return 1 - t
    case 'smooth': {
      const y = 1 - t
      return y * y * (3 - 2 * y)
    }
    case 'spherical':
      return Math.sqrt(Math.max(0, 1 - t * t))
    case 'tip': {
      const y = 1 - t
      return 1 - Math.sqrt(Math.max(0, 1 - y * y))
    }
  }
}
