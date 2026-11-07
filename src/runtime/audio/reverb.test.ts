import { describe, expect, it } from 'vitest'
import { REVERB_DEFAULTS } from '@/model/sound'
import { reverbImpulse, reverbSettingsOf, wetLevel } from './reverb'

const RATE = 8000

const energy = (samples: Float32Array, from: number, to: number) => {
  let sum = 0
  for (let at = from; at < to; at++) sum += (samples[at] ?? 0) ** 2
  return sum / Math.max(1, to - from)
}

describe('the room of an Audio Volume', () => {
  it('lasts the decay time after the late delay, an array per ear', () => {
    const settings = reverbSettingsOf({ decayTime: 2, lateDelay: 0.05 })
    const [left, right] = reverbImpulse(settings, RATE)
    expect(left).toHaveLength(Math.round(0.05 * RATE) + 2 * RATE)
    expect(right).toHaveLength(left?.length ?? 0)
    expect(left?.[0]).toBe(0)
  })

  it('falls by about 60 dB over the decay time', () => {
    const [left] = reverbImpulse(reverbSettingsOf({ decayTime: 1, lateDelay: 0 }), RATE)
    if (!left) throw new Error('no impulse')
    const head = energy(left, 0, RATE / 10)
    const tail = energy(left, RATE * 0.9, RATE)
    // The last tenth lies some 54 dB under the first, its trebles a little lower still.
    const drop = 10 * Math.log10(tail / head)
    expect(drop).toBeLessThan(-50)
    expect(drop).toBeGreaterThan(-70)
  })

  it('sounds the same each time it is made', () => {
    const settings = reverbSettingsOf(undefined)
    expect(reverbImpulse(settings, RATE)[0]).toEqual(reverbImpulse(settings, RATE)[0])
  })

  it('plays at its volume times its gain, and not at all when it does not apply', () => {
    expect(wetLevel(REVERB_DEFAULTS)).toBeCloseTo(0.5 * 0.32)
    expect(wetLevel({ ...REVERB_DEFAULTS, apply: false })).toBe(0)
  })
})
