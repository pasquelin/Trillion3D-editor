/**
 * How a layer composites onto what is under it.
 *
 * Under `shared/` because the engine, the actions' schema and the files all read the one list.
 *
 * The names are CSS's `mix-blend-mode`, which makes most of the ORA mapping a prefix
 * (`svg:multiply`). Photoshop spells its own: `BLEND_KEYS` in `psdDocument.ts`.
 */
export type BlendMode =
  | 'normal'
  | 'darken'
  | 'multiply'
  | 'color-burn'
  | 'linear-burn'
  | 'lighten'
  | 'screen'
  | 'color-dodge'
  | 'linear-dodge'
  | 'overlay'
  | 'soft-light'
  | 'hard-light'
  | 'vivid-light'
  | 'linear-light'
  | 'pin-light'
  | 'hard-mix'
  | 'difference'
  | 'exclusion'
  | 'subtract'
  | 'divide'
  | 'hue'
  | 'saturation'
  | 'color'
  | 'luminosity'

/** Every mode the canvas draws, in the families image editors list them in. */
export const BLEND_MODES: readonly BlendMode[] = [
  'normal',
  'darken',
  'multiply',
  'color-burn',
  'linear-burn',
  'lighten',
  'screen',
  'color-dodge',
  'linear-dodge',
  'overlay',
  'soft-light',
  'hard-light',
  'vivid-light',
  'linear-light',
  'pin-light',
  'hard-mix',
  'difference',
  'exclusion',
  'subtract',
  'divide',
  'hue',
  'saturation',
  'color',
  'luminosity',
]

/**
 * The OpenRaster `composite-op` of the modes the format has no `svg:` name for: its own `svg:plus`
 * for an addition, and Krita's for the rest — the reader most likely to open the `.ora` after this
 * editor. Any other reader draws them as `normal`; this editor reads its exact stack back.
 */
const COMPOSITE_OPS: Partial<Record<BlendMode, string>> = {
  normal: 'svg:src-over',
  'linear-dodge': 'svg:plus',
  'linear-burn': 'krita:linear_burn',
  'vivid-light': 'krita:vivid_light',
  'linear-light': 'krita:linear light',
  'pin-light': 'krita:pin_light',
  'hard-mix': 'krita:hard mix',
  subtract: 'krita:subtract',
  divide: 'krita:divide',
}

/** A blend as an OpenRaster `composite-op`: CSS's name behind `svg:`, or the table above. */
export const compositeOfBlend = (blend: BlendMode): string => COMPOSITE_OPS[blend] ?? `svg:${blend}`

/**
 * An OpenRaster `composite-op` back to a blend this studio knows — `svg:multiply` is `multiply`,
 * and anything the union does not hold falls back to `normal`.
 *
 * Narrowed against the union rather than cast: a value outside it would reach the engine and the
 * `.psd` writer as a mode neither knows.
 */
export function blendOfComposite(composite: string): BlendMode {
  const named = BLEND_MODES.find(mode => COMPOSITE_OPS[mode] === composite)
  if (named) return named
  const name = composite.replace(/^svg:/, '')
  return BLEND_MODES.find(mode => mode === name) ?? 'normal'
}
