import { describe, expect, it } from 'vitest'
import type { EngineSchema } from '@/engine/engineSchema'
import schemaText from '../../../public/engine/schema.json?raw'
import { motionBlurFields, motionBlurWaits } from './motionBlurFields'

const schema: EngineSchema = JSON.parse(schemaText)
/** The engine's own settings, `set` over them. */
const waits = (values: Record<string, unknown>, set: Record<string, unknown> = {}) => {
  const settings: Record<string, unknown> = {
    motionBlurQuality: 'veryHigh',
    motionBlurScale: 1,
    motionBlurAmountOverride: -1,
    motionBlurMaxOverride: -1,
    motionBlurTargetFpsOverride: -1,
    ...set,
  }
  return motionBlurWaits(schema, values, name => settings[name])
}
const need = (name: string) => `details.post.needs.${name}`
const gate = (name: string) => `engineFields.gates.image.${name}`

describe("the scene's motion blur, from the engine's schema", () => {
  it('draws the four settings of the pass with their bounds, none it only reads', () => {
    expect(motionBlurFields(schema)).toMatchObject({
      amount: { minimum: 0, maximum: 1, default: 0.05 },
      max: { minimum: 0, maximum: 100, default: 5 },
      motionBlurTargetFrameRate: { type: 'integer', maximum: 120, default: 30 },
      cameraMotion: { default: true },
    })
    expect(Object.keys(motionBlurFields(schema))).toHaveLength(4)
  })

  it('greys nothing as the engine starts, everything without its quality', () => {
    expect(waits({})).toEqual({})
    const off = waits({}, { motionBlurQuality: 'off' })
    expect(Object.keys(off)).toHaveLength(4)
    expect(off.amount).toBe(gate('motionBlurOn'))
  })

  it('greys each value the engine’s settings impose, alone', () => {
    expect(waits({}, { motionBlurAmountOverride: 0.5 })).toEqual({
      amount: gate('blurAmountReset'),
    })
    expect(waits({}, { motionBlurMaxOverride: 3 })).toEqual({ max: need('blurMaxReset') })
    expect(waits({}, { motionBlurTargetFpsOverride: 0 })).toEqual({
      motionBlurTargetFrameRate: need('blurFrameRateReset'),
    })
  })

  it('leaves the strength to raise when nothing is blurred', () => {
    expect(waits({ amount: 0, max: 0 })).toEqual({
      max: need('blurAmount'),
      motionBlurTargetFrameRate: need('blurAmount'),
      cameraMotion: need('blurAmount'),
    })
    expect(waits({ max: 0 })).toEqual({
      motionBlurTargetFrameRate: need('blurMax'),
      cameraMotion: need('blurMax'),
    })
    expect(waits({}, { motionBlurScale: 0 }).amount).toBe(need('blurScale'))
  })
})
