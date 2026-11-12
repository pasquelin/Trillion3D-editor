import type { GroundMaterialChannel } from '@/model/world'
import {
  eachDiskPixel,
  type GroundPaint,
  type GroundPaintDisk,
  type PixelRect,
} from '@/shared/domain/groundPaint'
import type { ReliefExtent } from '@/shared/domain/relief'
import { groundMaterialChannelOffset } from '@/shared/domain/world'
import { clamp } from '@/shared/numeric'
import { landscapeNoise, noiseOf } from './sculptNoise'
import type { NoiseMode } from './sculptSettings'

/**
 * Smooth, Flatten and Noise with a paint layer for target, on the studio's ground weights: one
 * channel of the RGBA picture, the other three left as they are, as the studio's paint brush
 * leaves them. The brush weighs a pixel as the studio's `paintGroundDisk` does, so the four
 * ground modes fade alike.
 */

/** The channel's weight at a pixel, 0 to 255. */
const weightAt = (paint: GroundPaint, offset: number, px: number, pz: number) =>
  paint.pixels[(pz * paint.width + px) * 4 + offset] ?? 0

/** What a dab of Peindre le sol does besides painting; not `GroundMode`, the setting that picks. */
export type GroundDabMode =
  | { kind: 'smooth'; kernel: number }
  | { kind: 'flatten'; target: number }
  | { kind: 'noise'; mode: NoiseMode; scale: number }

/** One dab of Smooth, Flatten or Noise on one channel; returns a new picture. */
export function groundModeDab(
  before: GroundPaint,
  extent: ReliefExtent,
  disk: Omit<GroundPaintDisk, 'color'>,
  channel: GroundMaterialChannel,
  mode: GroundDabMode,
  reach?: PixelRect,
): GroundPaint {
  const offset = groundMaterialChannelOffset(channel)
  const pixels = before.pixels.slice()
  const { width, height } = before
  eachDiskPixel(
    before,
    extent,
    disk,
    (px, pz, strength) => {
      const here = weightAt(before, offset, px, pz)
      let goal = here
      if (mode.kind === 'flatten') goal = mode.target
      else if (mode.kind === 'smooth') {
        // Read from `before`: a smooth never averages a pixel it has already moved.
        let sum = 0
        let count = 0
        for (
          let z = Math.max(0, pz - mode.kernel);
          z <= Math.min(height - 1, pz + mode.kernel);
          z++
        )
          for (
            let x = Math.max(0, px - mode.kernel);
            x <= Math.min(width - 1, px + mode.kernel);
            x++
          ) {
            sum += weightAt(before, offset, x, z)
            count++
          }
        goal = sum / count
      } else {
        // Weightmap noise: a full-strength dab is a whole weight (255) tall.
        const amplitude = strength * 255
        goal = here + noiseOf(mode.mode, amplitude, landscapeNoise(px, pz, mode.scale) * amplitude)
      }
      const next = mode.kind === 'noise' ? goal : here + (goal - here) * strength
      pixels[(pz * width + px) * 4 + offset] = Math.round(clamp(next, 0, 255))
    },
    reach,
  )
  return { ...before, pixels }
}
