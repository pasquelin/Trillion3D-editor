import type { ReliefMask, ReliefSculpt } from '@/model/world'
import type { HeightmapSamples } from './heightmap'
import {
  centralTilt,
  chunkCountAlong,
  texelStep,
  unpackDeltas,
  worldY,
  type ReliefExtent,
  type ReliefOverlay,
  type ReliefRead,
} from './relief'
import { clamp } from '../numeric'
import { TO_DEGREES } from '../vec3'

/**
 * AI Desktop Studio's `reliefReader` (`shared/domain/reliefRead.ts`), the same sums and the same
 * masks, without its per-read string key: a chunk is found by its number, and its decoded deltas
 * are kept in an array. A brush reads a few hundred thousand samples a second through this, and
 * the studio's reader spent most of that building `"column:row"` strings.
 */

/** One overlay as the fast reader sums it: its weight, its deltas, its mask. */
export type FastOverlay = {
  alpha: number
  delta: (sx: number, sz: number) => number
  mask?: ReliefMask
  /** A painted mask's weights. */
  painted?: (sx: number, sz: number) => number
}

/** Packed deltas at a sample, each chunk decoded once, on first read. */
export function chunkDeltaReader(
  width: number,
  height: number,
  grain: number,
  sculpt: ReliefSculpt | undefined,
): (sx: number, sz: number) => number {
  if (!sculpt || sculpt.chunks.length === 0) return () => 0
  const columns = chunkCountAlong(width, grain)
  const rows = chunkCountAlong(height, grain)
  const payloads = new Map<number, string>()
  // The first chunk listed at an address wins, as the studio's `find` does.
  for (const chunk of sculpt.chunks) {
    const key = chunk.row * columns + chunk.column
    if (!payloads.has(key)) payloads.set(key, chunk.payload)
  }
  const decoded: (Float32Array | null | undefined)[] = new Array(columns * rows)
  return (sx, sz) => {
    const column = Math.min(Math.floor(sx / grain), columns - 1)
    const row = Math.min(Math.floor(sz / grain), rows - 1)
    const key = row * columns + column
    let held = decoded[key]
    if (held === undefined) {
      const payload = payloads.get(key)
      const chunkWidth = clamp(width - 1 - column * grain, 0, grain) + 1
      const chunkHeight = clamp(height - 1 - row * grain, 0, grain) + 1
      held = payload ? unpackDeltas(payload, chunkWidth * chunkHeight) : null
      decoded[key] = held
    }
    if (!held) return 0
    const chunkWidth = clamp(width - 1 - column * grain, 0, grain) + 1
    return held[(sz - row * grain) * chunkWidth + (sx - column * grain)] ?? 0
  }
}

/** The fast form of an edit layer, or null when the studio's reader would skip it. */
export function fastOverlayOf(
  samples: HeightmapSamples,
  grain: number,
  overlay: ReliefOverlay,
): FastOverlay | null {
  if (!overlay.enabled || overlay.alpha === 0 || !overlay.sculpt) return null
  const { width, height } = samples
  return {
    alpha: overlay.alpha,
    delta: chunkDeltaReader(width, height, grain, overlay.sculpt),
    ...(overlay.mask ? { mask: overlay.mask } : {}),
    ...(overlay.mask?.kind === 'painted'
      ? { painted: chunkDeltaReader(width, height, grain, overlay.mask.weights) }
      : {}),
  }
}

/** `reliefReader` of the studio, over the same edit layers. */
export function fastReliefReader(
  samples: HeightmapSamples,
  grain: number,
  overlays: readonly ReliefOverlay[],
  extent?: ReliefExtent,
): ReliefRead {
  const active = overlays.flatMap(overlay => fastOverlayOf(samples, grain, overlay) ?? [])
  return combinedReader(samples, active, extent)
}

/** Base plus each overlay's alpha × mask × delta, the studio's sum, over prepared overlays. */
export function combinedReader(
  samples: HeightmapSamples,
  overlays: readonly FastOverlay[],
  extent?: ReliefExtent,
): ReliefRead {
  const { values, width, height } = samples
  if (overlays.length === 0) return (sx, sz) => values[sz * width + sx] ?? 0
  // Summed apart from the base and added last, in the studio's order: the same float, bit for bit.
  const unmaskedAt = (sx: number, sz: number, except: FastOverlay): number => {
    let added = 0
    for (const one of overlays) if (one !== except) added += one.alpha * one.delta(sx, sz)
    return (values[sz * width + sx] ?? 0) + added
  }
  if (overlays.every(overlay => !overlay.mask))
    return (sx, sz) => {
      let added = 0
      for (const one of overlays) added += one.alpha * one.delta(sx, sz)
      return (values[sz * width + sx] ?? 0) + added
    }
  const step = extent ? texelStep(extent.size, samples) : { x: 1, z: 1 }
  const weightOf = (one: FastOverlay, sx: number, sz: number): number => {
    const mask = one.mask
    if (!mask) return 1
    if (mask.kind === 'painted') return clamp(one.painted?.(sx, sz) ?? 0, 0, 1)
    if (!extent) return 1
    const low = Math.min(mask.min, mask.max)
    const high = Math.max(mask.min, mask.max)
    if (mask.kind === 'height') {
      const y = worldY(unmaskedAt(sx, sz, one), extent.elevation)
      return y >= low && y <= high ? 1 : 0
    }
    const at = (x: number, z: number) =>
      worldY(unmaskedAt(clamp(x, 0, width - 1), clamp(z, 0, height - 1), one), extent.elevation)
    const slope = Math.acos(clamp(1 / centralTilt(at, sx, sz, step).length, -1, 1)) * TO_DEGREES
    return slope >= low && slope <= high ? 1 : 0
  }
  return (sx, sz) => {
    let added = 0
    for (const one of overlays) added += one.alpha * weightOf(one, sx, sz) * one.delta(sx, sz)
    return (values[sz * width + sx] ?? 0) + added
  }
}
