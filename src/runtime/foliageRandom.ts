import type { FoliagePainting, Interval } from '@/model/foliage'
import { createRandom } from '@shared/random'

/**
 * The draws that place a foliage instance, the same for the brush, a procedural volume and the
 * landscape grass: one seed gives the same forest.
 */

/** A draw in [0, 1). */
export type Random = () => number

/** A stream of draws from a seed. */
export const randomStream = (seed: number): Random => createRandom(seed).next

/** The value a range takes at a draw. */
export const interpolate = (range: Interval, unit: number) =>
  range.min + (range.max - range.min) * unit

/** A random scale by the type's scaling mode, X and Y across, Z up (the editor's y). */
export function randomScale(
  {
    scaling,
    scaleX,
    scaleY,
    scaleZ,
  }: Pick<FoliagePainting, 'scaling' | 'scaleX' | 'scaleY' | 'scaleZ'>,
  random: Random,
): { sx: number; sy: number; sz: number } {
  if (scaling === 'uniform') {
    const value = interpolate(scaleX, random())
    return { sx: value, sy: value, sz: value }
  }
  if (scaling === 'free')
    return {
      sx: interpolate(scaleX, random()),
      sz: interpolate(scaleY, random()),
      sy: interpolate(scaleZ, random()),
    }
  const lock = random()
  // lockXZ locks X and Z, as it says, and never falls through to lockYZ.
  if (scaling === 'lockXY')
    return {
      sx: interpolate(scaleX, lock),
      sz: interpolate(scaleY, lock),
      sy: interpolate(scaleZ, random()),
    }
  if (scaling === 'lockXZ')
    return {
      sx: interpolate(scaleX, lock),
      sz: interpolate(scaleY, random()),
      sy: interpolate(scaleZ, lock),
    }
  return {
    sx: interpolate(scaleX, random()),
    sz: interpolate(scaleY, lock),
    sy: interpolate(scaleZ, lock),
  }
}
