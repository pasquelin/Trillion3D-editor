import { describe, expect, it } from 'vitest'
import { NEUTRAL_ADJUSTMENTS } from '@shared/domain/adjustments'
import {
  dialSetting,
  dialStack,
  leveled,
  neutralParams,
  readParams,
  settingsOf,
  toneTable,
  type ToneKind,
} from './adjustmentParams'

/** The red tone a table gives for `tone`. */
const red = (table: Uint8Array, tone: number) => table[tone * 4]

describe('the tone table of an adjustment', () => {
  it('inverts, holds a threshold, and posterizes into the tones asked', () => {
    const params = { ...neutralParams(), threshold: 100, tones: 2 }

    expect(red(toneTable('invert', params), 0)).toBe(255)
    expect(red(toneTable('invert', params), 200)).toBe(55)
    expect([99, 100].map(tone => red(toneTable('threshold', params), tone))).toEqual([0, 255])
    expect(
      new Set([0, 60, 130, 255].map(tone => red(toneTable('posterize', params), tone))),
    ).toEqual(new Set([0, 255]))
  })

  it('is the identity for neutral levels, curves and brightness/contrast', () => {
    const neutral = neutralParams()
    const kinds: ToneKind[] = ['levels', 'curves', 'brightnessContrast']
    for (const kind of kinds) expect(red(toneTable(kind, neutral), 77)).toBe(77)
  })

  it('applies a channel’s levels then the three channels’ together', () => {
    const params = neutralParams()
    params.levels.red = { ...params.levels.red, inputWhite: 128 }
    const table = toneTable('levels', params)

    expect(red(table, 128)).toBe(255)
    // Green keeps its own neutral levels.
    expect(table[128 * 4 + 1]).toBe(128)
  })

  it('joins a curve’s points with straight lines, flat past the ends, whatever their order', () => {
    const params = neutralParams()
    params.curves.rgb = [
      { t: 0.6, value: 1 },
      { t: 0.2, value: 0 },
    ]
    const table = toneTable('curves', params)

    expect(red(table, 0)).toBe(0)
    expect(red(table, 102)).toBe(128)
    expect(red(table, 230)).toBe(255)
  })
})

describe('a tone through levels', () => {
  it('lifts the middle with a gamma above 1', () => {
    expect(
      leveled(0.5, { inputBlack: 0, gamma: 2, inputWhite: 255, outputBlack: 0, outputWhite: 255 }),
    ).toBeGreaterThan(0.7)
  })
})

describe('settings read back from a file', () => {
  it('holds each number to its range, and gives the missing ones neutral', () => {
    const read = readParams({ brightness: 900, tones: 3.6, levels: { red: { gamma: 0 } } })

    expect(read.brightness).toBe(100)
    expect(read.tones).toBe(4)
    expect(read.levels.red.gamma).toBe(0.1)
    expect(read.levels.green).toEqual(neutralParams().levels.green)
    expect(read.curves.rgb).toEqual(neutralParams().curves.rgb)
    expect(read.mixer).toEqual(neutralParams().mixer)
  })

  it('reads the tones of a picture saved when the field was called posterize', () => {
    expect(readParams({ posterize: 6 }).tones).toBe(6)
  })
})

describe('the four dials', () => {
  it('hand the grading pass a stack neutral but for the one dial, in its own units', () => {
    const params = { ...neutralParams(), exposure: 1.5, contrast: 50, saturation: -100 }

    expect(dialStack('exposure', params)).toEqual({ ...NEUTRAL_ADJUSTMENTS, exposure: 1.5 })
    expect(dialStack('contrast', params)).toEqual({ ...NEUTRAL_ADJUSTMENTS, contrast: 1.5 })
    expect(dialStack('saturation', params)).toEqual({ ...NEUTRAL_ADJUSTMENTS, saturation: 0 })
    expect(dialStack('temperature', params)).toEqual(NEUTRAL_ADJUSTMENTS)
  })

  it('read a value of the stack back as the setting that gives it', () => {
    expect(dialSetting('contrast', 1.3)).toBe(30)
    expect(dialSetting('temperature', -0.4)).toBe(-40)
    expect(dialSetting('exposure', 2)).toBe(2)
  })
})

describe('what an agent reads of a layer', () => {
  it('is the settings its kind reads, and nothing else', () => {
    const params = neutralParams()

    expect(settingsOf('hueSaturation', params)).toEqual({
      hue: 0,
      saturation: 0,
      lightness: 0,
      colorize: false,
    })
    expect(settingsOf('posterize', params)).toEqual({ tones: 4 })
    expect(Object.keys(settingsOf('levels', params))).toEqual(['levels'])
    expect(settingsOf('invert', params)).toEqual({})
  })
})
