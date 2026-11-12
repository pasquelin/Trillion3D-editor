import { describe, expect, it } from 'vitest'
import { fadeAt, fadeSamples } from './fades'

describe('the fader curves', () => {
  it('starts and ends where it is asked, whatever the curve', () => {
    for (const curve of ['linear', 'logarithmic', 'sCurve', 'sin'] satisfies Parameters<
      typeof fadeAt
    >[0][]) {
      expect(fadeAt(curve, 0.2, 0.8, 0)).toBeCloseTo(0.2)
      expect(fadeAt(curve, 0.2, 0.8, 1)).toBeCloseTo(0.8)
    }
  })

  it('crosses the middle at half the way for the straight line and the S-curve', () => {
    expect(fadeAt('linear', 0, 1, 0.5)).toBeCloseTo(0.5)
    expect(fadeAt('sCurve', 0, 1, 0.5)).toBeCloseTo(0.5)
    expect(fadeAt('sCurve', 0, 1, 0.25)).toBeLessThan(0.25)
  })

  it('rises fast for the equal-power sine, slow for the logarithm', () => {
    expect(fadeAt('sin', 0, 1, 0.5)).toBeCloseTo(Math.SQRT1_2)
    // Halfway in decibels between -80 dB and 0 dB: -40 dB.
    expect(fadeAt('logarithmic', 0, 1, 0.5)).toBeCloseTo(0.01)
  })

  it('is handed to Web Audio as samples, first and last exact', () => {
    const samples = fadeSamples('sCurve', 1, 0, 0, 8)
    expect(samples).toHaveLength(8)
    expect(samples[0]).toBe(1)
    expect(samples[7]).toBe(0)
  })

  it('picks a fade up midway on the same curve, from where it stands', () => {
    const rest = fadeSamples('sin', 0, 1, 0.5, 8)
    expect(rest[0]).toBeCloseTo(fadeAt('sin', 0, 1, 0.5))
    expect(rest[7]).toBe(1)
    expect(rest[3]).toBeCloseTo(fadeAt('sin', 0, 1, 0.5 + (0.5 * 3) / 7))
  })
})
