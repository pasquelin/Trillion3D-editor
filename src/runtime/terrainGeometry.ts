import type { PixelRect } from '@/shared/domain/groundPaint'
import type { HeightmapSamples } from '@/shared/domain/heightmap'
import type { ReliefChunkLayout, ReliefExtent, ReliefRead } from '@/shared/domain/relief'
import { clamp } from '@/shared/numeric'

/**
 * The rectangles of samples a terrain's writes are made of: what a dab, a ramp or a spline covers,
 * and where a stroke moved the combined height, chunk by chunk — the engine's terrain takes the
 * heights of that rectangle alone (`terrainSurface.ts`).
 */

export type SampleRect = PixelRect

/**
 * The samples whose world position lies within [minX, maxX] × [minZ, maxZ], `margin` samples more
 * on each side, cut to the terrain: what a dab, a ramp, a paste or a spline covers.
 */
export function sampleRect(
  grid: { samples: HeightmapSamples; extent: ReliefExtent; step: { x: number; z: number } },
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  margin = 0,
): SampleRect {
  const { samples, extent, step } = grid
  const lastX = samples.width - 1
  const lastZ = samples.height - 1
  return {
    minX: clamp(Math.floor((minX - extent.origin.x) / step.x) - margin, 0, lastX),
    maxX: clamp(Math.ceil((maxX - extent.origin.x) / step.x) + margin, 0, lastX),
    minZ: clamp(Math.floor((minZ - extent.origin.z) / step.z) - margin, 0, lastZ),
    maxZ: clamp(Math.ceil((maxZ - extent.origin.z) / step.z) + margin, 0, lastZ),
  }
}

/** Where sample (sx, sz) sits in an array laid row by row over `rect`. */
export const indexIn = (rect: SampleRect, sx: number, sz: number): number =>
  (sz - rect.minZ) * (rect.maxX - rect.minX + 1) + (sx - rect.minX)

/** Every sample of a grid — a chunk's, a terrain's — `width` × `height`. */
export function wholeRect(grid: { width: number; height: number }): SampleRect {
  return { minX: 0, maxX: grid.width - 1, minZ: 0, maxZ: grid.height - 1 }
}

export function expandRect(
  rect: SampleRect,
  layout: ReliefChunkLayout,
  amount: number,
): SampleRect {
  return {
    minX: Math.max(0, rect.minX - amount),
    maxX: Math.min(layout.width - 1, rect.maxX + amount),
    minZ: Math.max(0, rect.minZ - amount),
    maxZ: Math.min(layout.height - 1, rect.maxZ + amount),
  }
}

/** `rect` grown to hold a sample, in place: a new one from none. */
export function grownTo(rect: SampleRect | null, x: number, z: number): SampleRect {
  if (!rect) return { minX: x, maxX: x, minZ: z, maxZ: z }
  if (x < rect.minX) rect.minX = x
  if (x > rect.maxX) rect.maxX = x
  if (z < rect.minZ) rect.minZ = z
  if (z > rect.maxZ) rect.maxZ = z
  return rect
}

/**
 * Where `before` and `after` disagree inside the chunk, or null when nothing moved; only inside
 * `within` when given, the samples that may have moved.
 */
export function changedRect(
  layout: ReliefChunkLayout,
  before: ReliefRead,
  after: ReliefRead,
  within: SampleRect = wholeRect(layout),
): SampleRect | null {
  let rect: SampleRect | null = null
  for (let z = within.minZ; z <= within.maxZ; z++) {
    for (let x = within.minX; x <= within.maxX; x++) {
      const sampleX = layout.sampleX + x
      const sampleZ = layout.sampleZ + z
      if (before(sampleX, sampleZ) !== after(sampleX, sampleZ)) rect = grownTo(rect, x, z)
    }
  }
  return rect
}
