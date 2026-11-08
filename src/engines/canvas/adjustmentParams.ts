import { NEUTRAL_ADJUSTMENTS, type AdjustmentStack } from '@shared/domain/adjustments'
import { isRecord, readNumber } from '@shared/guards'
import { bound, clamp } from '@shared/numeric'
import { curveAt, type CurvePoint } from '@/model/curve'

/**
 * The settings of an adjustment layer — ADS's four dials (exposure, contrast, saturation,
 * temperature) and the editor's own kinds past them: brightness and contrast,
 * hue/saturation/lightness, levels, curves, invert, black & white, threshold, posterize. A
 * description, never pixels: each layer carries its own, the GPU applies them on the way to the
 * screen (`layerFilters.ts`), and the `.ora` keeps them in its studio stack.
 */

type AdjustmentPass = 'dial' | 'tone' | 'hsl' | 'mixer'

/**
 * The pass each grading a layer can be is drawn by (`gradingFor`): one of ADS's four dials
 * (`adjustFilter.ts`), a table of 256 tones per channel that says all of it, hue/saturation/
 * lightness, or the black & white mix. Every kind is here, so the kinds and their families are
 * read off this one table.
 */
export const KIND_PASS = {
  exposure: 'dial',
  contrast: 'dial',
  saturation: 'dial',
  temperature: 'dial',
  brightnessContrast: 'tone',
  levels: 'tone',
  curves: 'tone',
  invert: 'tone',
  threshold: 'tone',
  posterize: 'tone',
  hueSaturation: 'hsl',
  blackWhite: 'mixer',
} satisfies Record<string, AdjustmentPass>

/** Every grading a layer can be: the four dials, and the editor's own past them. */
export type AdjustmentKind = keyof typeof KIND_PASS

/** The kinds drawn by `pass`. */
type KindsOf<P extends AdjustmentPass> = {
  [K in AdjustmentKind]: (typeof KIND_PASS)[K] extends P ? K : never
}[AdjustmentKind]

/** ADS's four: one dial each, drawn by its grading pass. */
export type DialKind = KindsOf<'dial'>

/** The kinds a table of 256 tones per channel says all of. */
export type ToneKind = KindsOf<'tone'>

/** Whether a grading is one of ADS's four dials, drawn by ADS's grading pass. */
export const isDialKind = (kind: AdjustmentKind): kind is DialKind => KIND_PASS[kind] === 'dial'

/** Whether a grading is a table of tones. */
export const isToneKind = (kind: AdjustmentKind): kind is ToneKind => KIND_PASS[kind] === 'tone'

/** A levels or curves channel: all three together, or one of them. */
export type ToneChannel = 'rgb' | 'red' | 'green' | 'blue'

export const TONE_CHANNELS: readonly ToneChannel[] = ['rgb', 'red', 'green', 'blue']

/** One channel's levels, as image editors set them: input black, gamma, white; output range. */
type Levels = {
  inputBlack: number
  gamma: number
  inputWhite: number
  outputBlack: number
  outputWhite: number
}

export const LEVEL_FIELDS: readonly (keyof Levels)[] = [
  'inputBlack',
  'gamma',
  'inputWhite',
  'outputBlack',
  'outputWhite',
]

/** The six hues black & white weighs the grey of a colour by. */
type MixerHue = 'reds' | 'yellows' | 'greens' | 'cyans' | 'blues' | 'magentas'

export const MIXER_HUES: readonly MixerHue[] = [
  'reds',
  'yellows',
  'greens',
  'cyans',
  'blues',
  'magentas',
]

export type AdjustmentParams = {
  /** Stops, -3 to 3: the light doubled or halved. */
  exposure: number
  /** -100 to 100: added light. */
  brightness: number
  /** -100 to 100: spread around the middle grey. */
  contrast: number
  /** Degrees, -180 to 180: turned round the colour wheel — or, colorized, the one hue. */
  hue: number
  /** -100 grey to 100 vivid. */
  saturation: number
  /** -100 to 100: towards black or white. */
  lightness: number
  /** One hue over the picture's greys, rather than its hues turned. */
  colorize: boolean
  /** -100 cooler, towards blue, to 100 warmer, towards orange. */
  temperature: number
  levels: Record<ToneChannel, Levels>
  curves: Record<ToneChannel, CurvePoint[]>
  /** Per cent, -200 to 300: how light each hue turns in grey. */
  mixer: Record<MixerHue, number>
  /** 1 to 255: the grey above which a pixel turns white. */
  threshold: number
  /** 2 to 255: how many tones each channel keeps — posterize. */
  tones: number
}

/** The settings that are one number each. */
type Amount =
  | 'exposure'
  | 'brightness'
  | 'contrast'
  | 'hue'
  | 'saturation'
  | 'lightness'
  | 'temperature'
  | 'threshold'
  | 'tones'

const AMOUNTS: readonly Amount[] = [
  'exposure',
  'brightness',
  'contrast',
  'hue',
  'saturation',
  'lightness',
  'temperature',
  'threshold',
  'tones',
]

/**
 * The settings each kind reads: what its pass redraws on, what `image.get` reports, what
 * `image.setAdjustment` takes and what Details shows. Every other one stays neutral.
 */
export const KIND_SETTINGS: Readonly<Record<AdjustmentKind, readonly (keyof AdjustmentParams)[]>> =
  {
    exposure: ['exposure'],
    contrast: ['contrast'],
    saturation: ['saturation'],
    temperature: ['temperature'],
    brightnessContrast: ['brightness', 'contrast'],
    hueSaturation: ['hue', 'saturation', 'lightness', 'colorize'],
    levels: ['levels'],
    curves: ['curves'],
    blackWhite: ['mixer'],
    invert: [],
    threshold: ['threshold'],
    posterize: ['tones'],
  }

/** One value per key of a list, so the list stays the one place its keys are spelt. */
function eachOf<K extends string, T>(keys: readonly K[], make: (key: K) => T): Record<K, T> {
  // `as`: `fromEntries` widens its keys to string; the entries are one per key of `keys`.
  return Object.fromEntries(keys.map(key => [key, make(key)])) as Record<K, T>
}

const NEUTRAL_LEVELS: Levels = {
  inputBlack: 0,
  gamma: 1,
  inputWhite: 255,
  outputBlack: 0,
  outputWhite: 255,
}

const STRAIGHT: readonly CurvePoint[] = [
  { t: 0, value: 0 },
  { t: 1, value: 1 },
]

/** What each new layer starts at — and the black & white mix image editors open on. */
export function neutralParams(): AdjustmentParams {
  return {
    exposure: 0,
    brightness: 0,
    contrast: 0,
    hue: 0,
    saturation: 0,
    lightness: 0,
    colorize: false,
    temperature: 0,
    levels: eachOf(TONE_CHANNELS, () => ({ ...NEUTRAL_LEVELS })),
    curves: eachOf(TONE_CHANNELS, () => [...STRAIGHT]),
    mixer: { reds: 40, yellows: 60, greens: 40, cyans: 60, blues: 20, magentas: 80 },
    threshold: 128,
    tones: 4,
  }
}

const NEUTRAL = neutralParams()

/** How far each number swings: the action's schema, the panel's sliders and the reading agree. */
export const PARAM_RANGE: Readonly<
  Record<Amount | keyof Levels | 'mixer', { min: number; max: number }>
> = {
  // Stops, so ±3 is the range a photograph is recoverable within.
  exposure: { min: -3, max: 3 },
  brightness: { min: -100, max: 100 },
  contrast: { min: -100, max: 100 },
  hue: { min: -180, max: 180 },
  saturation: { min: -100, max: 100 },
  lightness: { min: -100, max: 100 },
  temperature: { min: -100, max: 100 },
  inputBlack: { min: 0, max: 253 },
  gamma: { min: 0.1, max: 9.99 },
  inputWhite: { min: 2, max: 255 },
  outputBlack: { min: 0, max: 255 },
  outputWhite: { min: 0, max: 255 },
  mixer: { min: -200, max: 300 },
  threshold: { min: 1, max: 255 },
  tones: { min: 2, max: 255 },
}

function readLevels(raw: unknown): Levels {
  const source = isRecord(raw) ? raw : {}
  return eachOf(LEVEL_FIELDS, field =>
    bound(readNumber(source, field, NEUTRAL_LEVELS[field]), PARAM_RANGE[field]),
  )
}

const UNIT = { min: 0, max: 1 }

function readCurve(raw: unknown): CurvePoint[] {
  if (!Array.isArray(raw)) return [...STRAIGHT]
  const points = raw.flatMap(point =>
    isRecord(point)
      ? [
          {
            t: bound(readNumber(point, 't', 0), UNIT),
            value: bound(readNumber(point, 'value', 0), UNIT),
          },
        ]
      : [],
  )
  return points.length >= 2 ? points : [...STRAIGHT]
}

/**
 * Settings read back from a file, or held as a command writes them: every number held to its
 * range, what is missing neutral.
 */
export function readParams(raw: unknown): AdjustmentParams {
  if (!isRecord(raw)) return neutralParams()
  const levels = isRecord(raw.levels) ? raw.levels : {}
  const curves = isRecord(raw.curves) ? raw.curves : {}
  const mixer = isRecord(raw.mixer) ? raw.mixer : {}
  // `posterize` was the tones' name in pictures saved before it read as the action's field.
  const source: Record<string, unknown> = { tones: raw.posterize, ...raw }
  const amounts = eachOf(AMOUNTS, key =>
    bound(readNumber(source, key, NEUTRAL[key]), PARAM_RANGE[key]),
  )
  return {
    ...amounts,
    // Whole tones: a channel keeps 4 of them, never 3.6.
    tones: Math.round(amounts.tones),
    colorize: raw.colorize === true,
    levels: eachOf(TONE_CHANNELS, channel => readLevels(levels[channel])),
    curves: eachOf(TONE_CHANNELS, channel => readCurve(curves[channel])),
    mixer: eachOf(MIXER_HUES, hue =>
      bound(readNumber(mixer, hue, NEUTRAL.mixer[hue]), PARAM_RANGE.mixer),
    ),
  }
}

/** The settings a layer of `kind` reads, by name: what an agent reads back of it. */
export function settingsOf(
  kind: AdjustmentKind,
  params: AdjustmentParams,
): Record<string, unknown> {
  return Object.fromEntries(KIND_SETTINGS[kind].map(key => [key, params[key]]))
}

/**
 * How far one unit of each dial's setting moves ADS's grading stack, which is neutral at its own
 * value (an exposure of 0, a contrast of 1…): the dials read in the editor's units, -100 to 100,
 * and in stops for the exposure.
 */
const DIAL_UNIT: Readonly<Record<DialKind, number>> = {
  exposure: 1,
  contrast: 0.01,
  saturation: 0.01,
  temperature: 0.01,
}

/** A dial's setting as the grading pass reads it: the stack neutral but for that one dial. */
export function dialStack(kind: DialKind, params: AdjustmentParams): AdjustmentStack {
  return {
    ...NEUTRAL_ADJUSTMENTS,
    [kind]: NEUTRAL_ADJUSTMENTS[kind] + params[kind] * DIAL_UNIT[kind],
  }
}

/** The other way: a dial's value in the stack of a picture saved before the dials were settings. */
export function dialSetting(kind: DialKind, stacked: number): number {
  // Hundredths, the slider's step: 1.3 - 1 is 0.30000000000000004.
  return Math.round(((stacked - NEUTRAL_ADJUSTMENTS[kind]) / DIAL_UNIT[kind]) * 100) / 100
}

/** One tone through one channel's levels, 0 to 1 in and out. */
export function leveled(value: number, levels: Levels): number {
  const black = levels.inputBlack / 255
  const white = Math.max(black + 1 / 255, levels.inputWhite / 255)
  const spread = clamp((value - black) / (white - black), 0, 1)
  const curved = spread ** (1 / levels.gamma)
  return (levels.outputBlack + curved * (levels.outputWhite - levels.outputBlack)) / 255
}

/**
 * The table the GPU looks each channel up in: 256 tones of red, green and blue, as RGBA bytes.
 * Built on the page, where it is tested, and handed to the pass as a texture.
 */
export function toneTable(kind: ToneKind, params: AdjustmentParams): Uint8Array {
  const table = new Uint8Array(256 * 4)
  const channels: readonly ('red' | 'green' | 'blue')[] = ['red', 'green', 'blue']
  for (let tone = 0; tone < 256; tone += 1) {
    const value = tone / 255
    channels.forEach((channel, at) => {
      table[tone * 4 + at] = Math.round(toneOf(kind, params, value, channel) * 255)
    })
    table[tone * 4 + 3] = 255
  }
  return table
}

function toneOf(
  kind: ToneKind,
  params: AdjustmentParams,
  value: number,
  channel: 'red' | 'green' | 'blue',
): number {
  switch (kind) {
    case 'brightnessContrast': {
      const brightened = value + params.brightness / 200
      const spread = params.contrast >= 0 ? 1 + params.contrast / 50 : 1 + params.contrast / 100
      return clamp((brightened - 0.5) * spread + 0.5, 0, 1)
    }
    case 'levels':
      return leveled(leveled(value, params.levels[channel]), params.levels.rgb)
    case 'curves':
      return clamp(curveAt(params.curves[channel], curveAt(params.curves.rgb, value)), 0, 1)
    case 'invert':
      return 1 - value
    case 'threshold':
      return value * 255 >= params.threshold ? 1 : 0
    case 'posterize': {
      const steps = params.tones - 1
      return Math.round(value * steps) / steps
    }
  }
}
