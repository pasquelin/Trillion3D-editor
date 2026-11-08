import { isRecord } from '../guards'

/**
 * Non-destructive colour grading — ported from AI Desktop Studio. A description, never pixels: the
 * stack travels with the document, it is applied on the way to the screen, and the source file on
 * disk is never rewritten.
 */
export type AdjustmentStack = {
  /** Exposure in stops. Multiplies by `2 ** exposure`, so 0 is untouched. */
  exposure: number
  /** 1 is untouched. Below 1 flattens, above 1 hardens. */
  contrast: number
  /** 1 is untouched. 0 is greyscale. */
  saturation: number
  /** -1 cold, 0 untouched, +1 warm. */
  temperature: number
  /** -1 green, 0 untouched, +1 magenta. */
  tint: number
  /** Radians. The horizon's rotation. */
  rotationY: number
  /** 0 sharp, 1 fully softened. */
  blur: number
}

export const NEUTRAL_ADJUSTMENTS: AdjustmentStack = {
  exposure: 0,
  contrast: 1,
  saturation: 1,
  temperature: 0,
  tint: 0,
  rotationY: 0,
  blur: 0,
}

/** A stack read back from a file: every dial narrowed to a number, missing ones left neutral. */
export function readAdjustments(raw: unknown): AdjustmentStack {
  if (!isRecord(raw)) return NEUTRAL_ADJUSTMENTS
  const number = (key: keyof AdjustmentStack): number => {
    const value = raw[key]
    return typeof value === 'number' ? value : NEUTRAL_ADJUSTMENTS[key]
  }
  return {
    exposure: number('exposure'),
    contrast: number('contrast'),
    saturation: number('saturation'),
    temperature: number('temperature'),
    tint: number('tint'),
    rotationY: number('rotationY'),
    blur: number('blur'),
  }
}

/** How far a full swing of the temperature or tint slider pushes a channel. */
const TEMPERATURE_GAIN = 0.25
const TINT_GAIN = 0.15

const TWO_PI = Math.PI * 2

/**
 * The uniforms a stack becomes — ADS's `adjustUniformsOf`: the one grading contract of the editor,
 * which the image editor's pass (`adjustFilter.ts`) and the sky's pixels (`runtime/sky/grading.ts`)
 * both read. Pure arithmetic, so the two conversions that are not identities — stops into a
 * multiplier, radians into a texture offset — are testable without a GL context.
 */
export function adjustUniformsOf(stack: AdjustmentStack): {
  exposure: number
  contrast: number
  saturation: number
  temperature: number
  tint: number
  offsetU: number
} {
  return {
    // Stops are doublings, which is what makes +1 EV mean "twice the light".
    exposure: 2 ** stack.exposure,
    contrast: stack.contrast,
    saturation: stack.saturation,
    temperature: stack.temperature * TEMPERATURE_GAIN,
    tint: stack.tint * TINT_GAIN,
    // A full turn is the whole width of an equirectangular picture.
    offsetU: stack.rotationY / TWO_PI,
  }
}

/** The bounds and step of each dial, as data: the panel and an agent's input read the same ranges. */
type AdjustmentField = {
  key: keyof AdjustmentStack
  labelKey: string
  hintKey: string
  min: number
  max: number
  step: number
}

export const ADJUSTMENT_FIELDS: readonly AdjustmentField[] = [
  {
    key: 'exposure',
    labelKey: 'skybox.exposure',
    hintKey: 'skybox.exposureHint',
    min: -4,
    max: 4,
    step: 0.05,
  },
  {
    key: 'contrast',
    labelKey: 'skybox.contrast',
    hintKey: 'skybox.contrastHint',
    min: 0,
    max: 2,
    step: 0.01,
  },
  {
    key: 'saturation',
    labelKey: 'skybox.saturation',
    hintKey: 'skybox.saturationHint',
    min: 0,
    max: 2,
    step: 0.01,
  },
  {
    key: 'temperature',
    labelKey: 'skybox.temperature',
    hintKey: 'skybox.temperatureHint',
    min: -1,
    max: 1,
    step: 0.01,
  },
  { key: 'tint', labelKey: 'skybox.tint', hintKey: 'skybox.tintHint', min: -1, max: 1, step: 0.01 },
  {
    key: 'rotationY',
    labelKey: 'skybox.rotation',
    hintKey: 'skybox.rotationHint',
    min: 0,
    max: Math.PI * 2,
    step: 0.01,
  },
  { key: 'blur', labelKey: 'skybox.blur', hintKey: 'skybox.blurHint', min: 0, max: 1, step: 0.01 },
]
