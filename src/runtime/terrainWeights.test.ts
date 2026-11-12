import { describe, expect, it } from 'vitest'
import type { GroundPaint } from '@/shared/domain/groundPaint'
import { changedWeightsRect } from './terrainWeights'

describe('the samples a weights picture moves', () => {
  it('finds the samples a changed pixel reaches, and nothing when none changed', () => {
    const samples = { width: 33, height: 33 }
    const picture = (at: number): GroundPaint => {
      const pixels = new Uint8ClampedArray(9 * 9 * 4)
      pixels[at] = 255
      return { width: 9, height: 9, pixels }
    }
    const centre = 4 * 9 * 4 + 4 * 4
    const before = picture(centre)
    expect(changedWeightsRect(undefined, before, samples)).toEqual({
      minX: 0,
      maxX: 32,
      minZ: 0,
      maxZ: 32,
    })
    expect(changedWeightsRect(before, picture(centre), samples)).toBeNull()
    // The centre pixel's green: the samples within a pixel of it, one more each side.
    const moved = picture(centre + 1)
    const rect = changedWeightsRect(before, moved, samples)
    expect(rect).toEqual({ minX: 11, maxX: 21, minZ: 11, maxZ: 21 })
    // A brush that names its pixels is believed.
    const named = { minX: 0, maxX: 0, minZ: 0, maxZ: 0 }
    expect(changedWeightsRect(before, moved, samples, named)?.minX).toBe(0)
    // One pixel is read by every sample.
    const one = { width: 1, height: 1, pixels: new Uint8ClampedArray([1, 0, 0, 0]) }
    const other = { width: 1, height: 1, pixels: new Uint8ClampedArray([2, 0, 0, 0]) }
    expect(changedWeightsRect(one, other, samples)).toEqual({
      minX: 0,
      maxX: 32,
      minZ: 0,
      maxZ: 32,
    })
  })
})
