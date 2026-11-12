import { clamp } from '../numeric'

/**
 * Which chunk, by grid address. Here rather than beside either half that wears it: the layout
 * and the packed payload both extend it, and a type re-imported from a parent is a cycle.
 */
export type ReliefChunkKey = { column: number; row: number }

export type ReliefChunkLayout = ReliefChunkKey & {
  sampleX: number
  sampleZ: number
  width: number
  height: number
}

type ReliefOrigin = { x: number; z: number }
export type ReliefSize = { x: number; z: number }

/**
 * Where a relief sits and what its samples are worth. Down here with the arithmetic that reads
 * it — `relief.ts` republishes it, and declaring it up there is what closed the loop.
 */
export type ReliefExtent = {
  origin: ReliefOrigin
  size: ReliefSize
  elevation: { min: number; max: number }
}

export const RELIEF_CHUNK_TEXELS = 64

/**
 * Quads per component side the engine's terrain cuts by (`TERRAIN_GRAIN`): powers of two, where
 * the usual 63, 127… leave out the seam.
 */
export const COMPONENT_SIZES: readonly number[] = [16, 32, 64, 128, 256]

export function chunkCountAlong(samples: number, grain: number): number {
  return Math.max(1, Math.ceil((Math.max(1, samples) - 1) / grain))
}

export function texelStep(
  size: ReliefSize,
  samples: { width: number; height: number },
): ReliefSize {
  return {
    x: size.x / Math.max(1, samples.width - 1),
    z: size.z / Math.max(1, samples.height - 1),
  }
}

export function worldY(sample: number, elevation: { min: number; max: number }): number {
  return elevation.min + sample * (elevation.max - elevation.min)
}

export function sampleOfWorldY(y: number, elevation: { min: number; max: number }): number {
  const span = elevation.max - elevation.min
  return span === 0 ? 0 : (y - elevation.min) / span
}

export function chunkLayout(
  column: number,
  row: number,
  width: number,
  height: number,
  grain: number,
): ReliefChunkLayout {
  const sampleX = column * grain
  const sampleZ = row * grain
  return {
    column,
    row,
    sampleX,
    sampleZ,
    width: clamp(width - 1 - sampleX, 0, grain) + 1,
    height: clamp(height - 1 - sampleZ, 0, grain) + 1,
  }
}
