import { act } from '@/core/actions/registry'
import type { BrushTool } from './landscapeStore'
import type { RampEnd, SculptSettings } from './sculptSettings'

/**
 * The numeric settings of the sculpt tools, as the Landscape panel lists them under each tool's
 * « Réglages de l'outil », in the panel's order. The bounds are the sliders' usual bounds; the
 * choices and switches are drawn apart.
 */

type KeyOf<V> = {
  [K in keyof SculptSettings]: SculptSettings[K] extends V ? K : never
}[keyof SculptSettings]

type NumericKey = KeyOf<number | null>

/**
 * The switches and choices the panel draws with `SculptToggle` and `SculptSelect`, each worded
 * `world.<setting>` and `world.<setting>Hint`: listed here so the translation guard reads them.
 */
export const SCULPT_TOGGLES = [
  'applyWithoutMoving',
  'brushAutoRotate',
  'clay',
  'erosionUseLayerHardness',
  'flattenUseTarget',
  'flattenShowPreview',
  'flattenPickPerDab',
  'flattenSlope',
  'useRegion',
  'negativeRegion',
  'weightTargetUse',
] satisfies readonly KeyOf<boolean>[]
export type SculptToggleSetting = (typeof SCULPT_TOGGLES)[number]

export const SCULPT_SELECTS = [
  'brushKind',
  'brushChannel',
  'falloffShape',
  'flattenMode',
  'noiseMode',
  'erosionNoiseMode',
  'hydroRainMode',
  'groundMode',
  'pasteMode',
  'mirrorOperation',
] satisfies readonly KeyOf<string>[]
export type SculptSelectSetting = (typeof SCULPT_SELECTS)[number]

export type SculptSlider = {
  key: Exclude<NumericKey, 'mirrorPoint' | 'flattenTarget'>
  /** Also the row's `scId`. */
  labelKey: string
  hintKey: string
  min: number
  max: number
  step: number
}

/** A slider worded `world.<name>` and `world.<name>Hint`, the setting's own name unless said. */
const slider = (
  key: SculptSlider['key'],
  min: number,
  max: number,
  step: number,
  name: string = key,
): SculptSlider => ({
  key,
  labelKey: `world.${name}`,
  hintKey: `world.${name}Hint`,
  min,
  max,
  step,
})

export const SCULPT_SLIDERS: Partial<Record<BrushTool, readonly SculptSlider[]>> = {
  smooth: [slider('smoothKernel', 1, 7, 1)],
  erosion: [
    slider('erosionThreshold', 0, 128, 1),
    slider('erosionIterations', 1, 150, 1),
    slider('erosionNoiseScale', 1.1, 256, 0.1),
  ],
  hydro: [
    slider('hydroRain', 1, 256, 1),
    slider('hydroSediment', 0.1, 1, 0.01),
    slider('hydroIterations', 1, 150, 1),
    slider('hydroRainScale', 1.1, 256, 0.1),
  ],
  noise: [slider('noiseScale', 1.1, 256, 0.1, 'bumpScale')],
}

export const TERRACE_SLIDERS: readonly SculptSlider[] = [
  slider('terraceInterval', 0.1, 50, 0.1),
  slider('terraceSmooth', 0.0001, 1, 0.01),
]

export const RAMP_SLIDERS: readonly SculptSlider[] = [
  slider('rampWidth', 0.5, 200, 0.5),
  slider('rampSideFalloff', 0, 1, 0.05),
]

export const MIRROR_SLIDERS: readonly SculptSlider[] = [slider('mirrorSmoothing', 0, 20, 1)]

/** Peindre le sol's target value for painting. */
export const WEIGHT_TARGET_SLIDERS: readonly SculptSlider[] = [slider('weightTarget', 0, 1, 0.01)]

/** How much detail Detail smooth takes out, Smooth's and Hydro's, worded alike. */
export const DETAIL_SLIDERS = {
  smooth: [slider('smoothDetailScale', 0, 0.99, 0.01, 'detailScale')],
  hydro: [slider('hydroDetailScale', 0, 0.99, 0.01, 'detailScale')],
} satisfies Record<string, readonly SculptSlider[]>

/** The brush types' own sliders: the component brush's count is not the Create tool's size. */
export const BRUSH_KIND_SLIDERS = {
  rotation: [slider('brushRotation', -180, 180, 1)],
  pattern: [
    slider('brushScale', 0.005, 5, 0.005),
    slider('brushPanU', 0, 1, 0.01),
    slider('brushPanV', 0, 1, 0.01),
  ],
  component: [slider('componentSize', 1, 64, 1, 'brushComponents')],
} satisfies Record<string, readonly SculptSlider[]>

/** Sets tool settings or the ramp's ends through their action, as an agent would. */
export function setToolSettings(
  patch: Partial<SculptSettings> & { rampEnds?: readonly RampEnd[] },
): void {
  act('terrain.setToolSettings', patch)
}
