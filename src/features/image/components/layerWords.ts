import type { ToneChannel } from '@/engines/canvas/adjustmentParams'
import {
  mdiBorderOutside,
  mdiBoxShadow,
  mdiBrightness6,
  mdiFlare,
  mdiFolderOutline,
  mdiFormatColorFill,
  mdiFormatText,
  mdiImageOutline,
  mdiShimmer,
  mdiTune,
} from '@mdi/js'
import type { BlendMode } from '@shared/domain/canvasBlend'
import {
  textLayer,
  type AdjustmentKind,
  type Layer,
  type LayerKind,
  type LayerLocks,
  type LayerStyleKind,
  type LayerShape,
  type Subpath,
  type TextLayer,
  type TextSide,
} from '@/engines/canvas/canvasState'
import type { StyleField } from '@/engines/canvas/layerStyles'
import type { Point, Size } from '@/engines/core/geometry'
import { i18n } from '@/i18n/i18n'
import { safeFileName } from '@/model/project'
import { shapeTool } from '../imageTools'

/**
 * The words and glyphs the image panels name a layer's parts by, as static tables: a key composed
 * at runtime is one `known-keys.i18n.test.ts` cannot see, and these it reads. And the names a new
 * caption or shape is born with, the same by hand and by call.
 */

export const BLEND_NAMES: Record<BlendMode, string> = {
  normal: 'blend.normal',
  darken: 'blend.darken',
  multiply: 'blend.multiply',
  'color-burn': 'blend.color-burn',
  'linear-burn': 'blend.linear-burn',
  lighten: 'blend.lighten',
  screen: 'blend.screen',
  'color-dodge': 'blend.color-dodge',
  'linear-dodge': 'blend.linear-dodge',
  overlay: 'blend.overlay',
  'soft-light': 'blend.soft-light',
  'hard-light': 'blend.hard-light',
  'vivid-light': 'blend.vivid-light',
  'linear-light': 'blend.linear-light',
  'pin-light': 'blend.pin-light',
  'hard-mix': 'blend.hard-mix',
  difference: 'blend.difference',
  exclusion: 'blend.exclusion',
  subtract: 'blend.subtract',
  divide: 'blend.divide',
  hue: 'blend.hue',
  saturation: 'blend.saturation',
  color: 'blend.color',
  luminosity: 'blend.luminosity',
}

/** The operations of a layer's mask, each with what it does. */
export type MaskWord = 'reveal' | 'hide' | 'selection' | 'invert' | 'apply' | 'delete'

export const MASK_WORDS: Record<MaskWord, { label: string; hint: string }> = {
  reveal: { label: 'imageDetails.maskReveal', hint: 'imageDetails.maskRevealHint' },
  hide: { label: 'imageDetails.maskHide', hint: 'imageDetails.maskHideHint' },
  selection: { label: 'imageDetails.maskSelection', hint: 'imageDetails.maskSelectionHint' },
  invert: { label: 'imageDetails.maskInvert', hint: 'imageDetails.maskInvertHint' },
  apply: { label: 'imageDetails.maskApply', hint: 'imageDetails.maskApplyHint' },
  delete: { label: 'imageDetails.maskDelete', hint: 'imageDetails.maskDeleteHint' },
}

/** The settings of an adjustment layer, each with what it does. */
export type ParamWord =
  | 'exposure'
  | 'brightness'
  | 'contrast'
  | 'hue'
  | 'saturation'
  | 'lightness'
  | 'colorize'
  | 'temperature'
  | 'channel'
  | 'inputBlack'
  | 'gamma'
  | 'inputWhite'
  | 'outputBlack'
  | 'outputWhite'
  | 'curve'
  | 'reds'
  | 'yellows'
  | 'greens'
  | 'cyans'
  | 'blues'
  | 'magentas'
  | 'threshold'
  | 'tones'

export const PARAM_WORDS: Record<ParamWord, { label: string; hint: string }> = {
  exposure: { label: 'adjustment.set_exposure', hint: 'adjustment.set_exposureHint' },
  brightness: { label: 'adjustment.set_brightness', hint: 'adjustment.set_brightnessHint' },
  contrast: { label: 'adjustment.set_contrast', hint: 'adjustment.set_contrastHint' },
  hue: { label: 'adjustment.set_hue', hint: 'adjustment.set_hueHint' },
  saturation: { label: 'adjustment.set_saturation', hint: 'adjustment.set_saturationHint' },
  lightness: { label: 'adjustment.set_lightness', hint: 'adjustment.set_lightnessHint' },
  colorize: { label: 'adjustment.set_colorize', hint: 'adjustment.set_colorizeHint' },
  temperature: { label: 'adjustment.set_temperature', hint: 'adjustment.set_temperatureHint' },
  channel: { label: 'adjustment.set_channel', hint: 'adjustment.set_channelHint' },
  inputBlack: { label: 'adjustment.set_inputBlack', hint: 'adjustment.set_inputBlackHint' },
  gamma: { label: 'adjustment.set_gamma', hint: 'adjustment.set_gammaHint' },
  inputWhite: { label: 'adjustment.set_inputWhite', hint: 'adjustment.set_inputWhiteHint' },
  outputBlack: { label: 'adjustment.set_outputBlack', hint: 'adjustment.set_outputBlackHint' },
  outputWhite: { label: 'adjustment.set_outputWhite', hint: 'adjustment.set_outputWhiteHint' },
  curve: { label: 'adjustment.set_curve', hint: 'adjustment.set_curveHint' },
  reds: { label: 'adjustment.set_reds', hint: 'adjustment.set_redsHint' },
  yellows: { label: 'adjustment.set_yellows', hint: 'adjustment.set_yellowsHint' },
  greens: { label: 'adjustment.set_greens', hint: 'adjustment.set_greensHint' },
  cyans: { label: 'adjustment.set_cyans', hint: 'adjustment.set_cyansHint' },
  blues: { label: 'adjustment.set_blues', hint: 'adjustment.set_bluesHint' },
  magentas: { label: 'adjustment.set_magentas', hint: 'adjustment.set_magentasHint' },
  threshold: { label: 'adjustment.set_threshold', hint: 'adjustment.set_thresholdHint' },
  tones: { label: 'adjustment.set_tones', hint: 'adjustment.set_tonesHint' },
}

/** A levels or curves channel, by name. */
export const CHANNEL_NAMES: Record<ToneChannel, string> = {
  rgb: 'adjustment.channel_rgb',
  red: 'adjustment.channel_red',
  green: 'adjustment.channel_green',
  blue: 'adjustment.channel_blue',
}

/** Each kind of adjustment: its name — what a new layer of it is called — and what it does. */
export const ADJUSTMENT_WORDS: Record<AdjustmentKind, { label: string; hint: string }> = {
  brightnessContrast: {
    label: 'adjustment.brightnessContrast',
    hint: 'adjustment.brightnessContrastHint',
  },
  levels: { label: 'adjustment.levels', hint: 'adjustment.levelsHint' },
  curves: { label: 'adjustment.curves', hint: 'adjustment.curvesHint' },
  exposure: { label: 'adjustment.exposure', hint: 'adjustment.exposureHint' },
  contrast: { label: 'adjustment.contrast', hint: 'adjustment.contrastHint' },
  hueSaturation: { label: 'adjustment.hueSaturation', hint: 'adjustment.hueSaturationHint' },
  saturation: { label: 'adjustment.saturation', hint: 'adjustment.saturationHint' },
  temperature: { label: 'adjustment.temperature', hint: 'adjustment.temperatureHint' },
  blackWhite: { label: 'adjustment.blackWhite', hint: 'adjustment.blackWhiteHint' },
  invert: { label: 'adjustment.invert', hint: 'adjustment.invertHint' },
  posterize: { label: 'adjustment.posterize', hint: 'adjustment.posterizeHint' },
  threshold: { label: 'adjustment.threshold', hint: 'adjustment.thresholdHint' },
}

/** Each layer style: its name, what it draws, and its glyph in the menus. */
export const STYLE_WORDS: Record<LayerStyleKind, { label: string; hint: string; icon: string }> = {
  dropShadow: {
    label: 'layerStyle.dropShadow',
    hint: 'layerStyle.dropShadowHint',
    icon: mdiBoxShadow,
  },
  innerShadow: {
    label: 'layerStyle.innerShadow',
    hint: 'layerStyle.innerShadowHint',
    icon: mdiBrightness6,
  },
  outerGlow: { label: 'layerStyle.outerGlow', hint: 'layerStyle.outerGlowHint', icon: mdiFlare },
  innerGlow: { label: 'layerStyle.innerGlow', hint: 'layerStyle.innerGlowHint', icon: mdiShimmer },
  stroke: { label: 'layerStyle.stroke', hint: 'layerStyle.strokeHint', icon: mdiBorderOutside },
  colorOverlay: {
    label: 'layerStyle.colorOverlay',
    hint: 'layerStyle.colorOverlayHint',
    icon: mdiFormatColorFill,
  },
}

/** Each setting of a style, with what it does. */
const STYLE_FIELD_WORDS: Record<StyleField, { label: string; hint: string }> = {
  color: { label: 'layerStyle.color', hint: 'layerStyle.colorHint' },
  opacity: { label: 'layerStyle.opacity', hint: 'layerStyle.opacityHint' },
  angle: { label: 'layerStyle.angle', hint: 'layerStyle.angleHint' },
  distance: { label: 'layerStyle.distance', hint: 'layerStyle.distanceHint' },
  spread: { label: 'layerStyle.spread', hint: 'layerStyle.spreadHint' },
  size: { label: 'layerStyle.size', hint: 'layerStyle.sizeHint' },
  position: { label: 'layerStyle.position', hint: 'layerStyle.positionHint' },
  source: { label: 'layerStyle.source', hint: 'layerStyle.sourceHint' },
  blend: { label: 'layerStyle.blend', hint: 'layerStyle.blendHint' },
}

/** Where a kind names a setting its own way: an inner effect chokes, a stroke's size is its width. */
const OWN_FIELD_WORDS: Partial<
  Record<LayerStyleKind, Partial<Record<StyleField, { label: string; hint: string }>>>
> = {
  innerShadow: { spread: { label: 'layerStyle.choke', hint: 'layerStyle.chokeHint' } },
  innerGlow: { spread: { label: 'layerStyle.choke', hint: 'layerStyle.chokeHint' } },
  stroke: { size: { label: 'layerStyle.width', hint: 'layerStyle.widthHint' } },
}

/** What `field` of a style of `kind` is called, and what it does. */
export const styleFieldWords = (
  kind: LayerStyleKind,
  field: StyleField,
): { label: string; hint: string } => OWN_FIELD_WORDS[kind]?.[field] ?? STYLE_FIELD_WORDS[field]

export const KIND_NAMES: Record<LayerKind, string> = {
  pixel: 'imageDetails.layerKind_pixel',
  group: 'imageDetails.layerKind_group',
  adjustment: 'imageDetails.layerKind_adjustment',
  text: 'imageDetails.layerKind_text',
  shape: 'imageDetails.layerKind_shape',
}

/** The three padlocks as the row's menu and the Details' Locks section both name them. */
/** The operations of the Paths section, each with what it does. */
export type PathWord = 'add' | 'selection' | 'fill' | 'stroke' | 'shape' | 'delete'

export const PATH_WORDS: Record<PathWord, { label: string; hint: string }> = {
  add: { label: 'imageDetails.pathAdd', hint: 'imageDetails.pathAddHint' },
  selection: { label: 'imageDetails.pathSelection', hint: 'imageDetails.pathSelectionHint' },
  fill: { label: 'imageDetails.pathFill', hint: 'imageDetails.pathFillHint' },
  stroke: { label: 'imageDetails.pathStroke', hint: 'imageDetails.pathStrokeHint' },
  shape: { label: 'imageDetails.pathShape', hint: 'imageDetails.pathShapeHint' },
  delete: { label: 'imageDetails.pathDelete', hint: 'imageDetails.pathDeleteHint' },
}

export const LOCK_WORDS: Record<keyof LayerLocks, { label: string; hint: string }> = {
  pixels: { label: 'imageDetails.lock_pixels', hint: 'imageDetails.lock_pixelsHint' },
  position: { label: 'imageDetails.lock_position', hint: 'imageDetails.lock_positionHint' },
  alpha: { label: 'imageDetails.lock_alpha', hint: 'imageDetails.lock_alphaHint' },
}

const KIND_ICONS: Record<Exclude<LayerKind, 'shape'>, string> = {
  pixel: mdiImageOutline,
  group: mdiFolderOutline,
  adjustment: mdiTune,
  text: mdiFormatText,
}

/**
 * The file a slice's name is exported to, as two names are told apart: what `safeFileName` keeps
 * of it, in any case — « a/b » and « a:b » are one file, and so are « Coin » and « coin » on a
 * folder that ignores case.
 */
export const sliceFileKey = (name: string): string => safeFileName(name).toLowerCase()

/** How two names of a list are told apart: a slice's by the file it is exported to. */
const NAME_KEYS = {
  'imageTools.pathName': (name: string): string => name,
  'imageTools.sliceName': sliceFileKey,
}

/**
 * What a new path or slice is called, by hand or by call: « Path n », the first n no other of the
 * picture is called — its slices name the files they are exported to, and two alike would collide.
 */
export function numberedName(
  key: keyof typeof NAME_KEYS,
  taken: readonly { name: string }[],
): string {
  const keyOf = NAME_KEYS[key]
  const names = new Set(taken.map(one => keyOf(one.name)))
  let count = taken.length + 1
  while (names.has(keyOf(i18n.t(key, { n: count })))) count += 1
  return i18n.t(key, { n: count })
}

/** What a new shape layer is called, by hand or by call: its tool's name in the column. */
export const shapeName = (shape: LayerShape): string => i18n.t(shapeTool(shape).labelKey)

/**
 * A caption as the text tool makes one, by hand or by call: in `color`, named after its kind —
 * a caption typed on the canvas is born empty, and a nameless row is one nobody finds it by.
 */
export const newCaption = (
  id: string,
  text: string,
  at: Point,
  box: Size | null,
  color: number,
): TextLayer => ({ ...textLayer(id, text, at, box), color, name: i18n.t('imageTools.textName') })

/**
 * A caption set along a path, by the text on path tool or by call: as `newCaption`, born at the
 * picture's origin so its own space is the picture's, on a copy of the subpath — the path can go
 * and the words stay as they are.
 */
export const captionAlong = (
  id: string,
  text: string,
  subpath: Subpath,
  along: { offset: number; side: TextSide },
  color: number,
): TextLayer => ({
  ...newCaption(id, text, { x: 0, y: 0 }, null, color),
  along: { subpath, ...along },
})

/** A layer's glyph: its kind's, or for a shape the one its tool wears in the column. */
export const layerIcon = (layer: Layer): string =>
  layer.kind === 'shape' ? shapeTool(layer.shape).icon : KIND_ICONS[layer.kind]
