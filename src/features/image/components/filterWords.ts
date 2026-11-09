import {
  mdiBlur,
  mdiBlurLinear,
  mdiCheckerboard,
  mdiContrastBox,
  mdiCubeOutline,
  mdiCubeScan,
  mdiDotsGrid,
  mdiFilterVariant,
  mdiFormatPaint,
  mdiGrain,
  mdiImageFilterCenterFocus,
  mdiImageFilterCenterFocusWeak,
  mdiArrowAll,
  mdiSquareOutline,
  mdiTexture,
  mdiVectorDifference,
  mdiWeatherCloudy,
} from '@mdi/js'
import type { PictureFilterId } from '@/engines/canvas/pictureFilter'
import type { SettingName } from '../filterSettings'

/**
 * The words of the Filter menu and of a filter being set, as static tables a key test can read:
 * each filter's name, its row — « … » where it is set in Details first — what it does, and its
 * glyph; each setting's name, and what it does in each filter that reads it.
 */

type FilterWords = { name: string; row: string; hint: string; icon: string }

export const FILTER_WORDS: Record<PictureFilterId, FilterWords> = {
  normalMap: {
    name: 'imageFilter.filters.normalMap',
    row: 'imageFilter.rows.normalMap',
    hint: 'imageFilter.hints.normalMap',
    icon: mdiCubeScan,
  },
  gaussianBlur: {
    name: 'imageFilter.filters.gaussianBlur',
    row: 'imageFilter.rows.gaussianBlur',
    hint: 'imageFilter.hints.gaussianBlur',
    icon: mdiBlur,
  },
  motionBlur: {
    name: 'imageFilter.filters.motionBlur',
    row: 'imageFilter.rows.motionBlur',
    hint: 'imageFilter.hints.motionBlur',
    icon: mdiBlurLinear,
  },
  boxBlur: {
    name: 'imageFilter.filters.boxBlur',
    row: 'imageFilter.rows.boxBlur',
    hint: 'imageFilter.hints.boxBlur',
    icon: mdiSquareOutline,
  },
  addNoise: {
    name: 'imageFilter.filters.addNoise',
    row: 'imageFilter.rows.addNoise',
    hint: 'imageFilter.hints.addNoise',
    icon: mdiGrain,
  },
  median: {
    name: 'imageFilter.filters.median',
    row: 'imageFilter.rows.median',
    hint: 'imageFilter.hints.median',
    icon: mdiDotsGrid,
  },
  mosaic: {
    name: 'imageFilter.filters.mosaic',
    row: 'imageFilter.rows.mosaic',
    hint: 'imageFilter.hints.mosaic',
    icon: mdiCheckerboard,
  },
  clouds: {
    name: 'imageFilter.filters.clouds',
    row: 'imageFilter.rows.clouds',
    hint: 'imageFilter.hints.clouds',
    icon: mdiWeatherCloudy,
  },
  unsharpMask: {
    name: 'imageFilter.filters.unsharpMask',
    row: 'imageFilter.rows.unsharpMask',
    hint: 'imageFilter.hints.unsharpMask',
    icon: mdiImageFilterCenterFocus,
  },
  sharpen: {
    name: 'imageFilter.filters.sharpen',
    row: 'imageFilter.filters.sharpen',
    hint: 'imageFilter.hints.sharpen',
    icon: mdiImageFilterCenterFocusWeak,
  },
  emboss: {
    name: 'imageFilter.filters.emboss',
    row: 'imageFilter.rows.emboss',
    hint: 'imageFilter.hints.emboss',
    icon: mdiTexture,
  },
  findEdges: {
    name: 'imageFilter.filters.findEdges',
    row: 'imageFilter.filters.findEdges',
    hint: 'imageFilter.hints.findEdges',
    icon: mdiVectorDifference,
  },
  highPass: {
    name: 'imageFilter.filters.highPass',
    row: 'imageFilter.rows.highPass',
    hint: 'imageFilter.hints.highPass',
    icon: mdiContrastBox,
  },
  offset: {
    name: 'imageFilter.filters.offset',
    row: 'imageFilter.rows.offset',
    hint: 'imageFilter.hints.offset',
    icon: mdiArrowAll,
  },
}

/** The submenus of the Filter menu, in Photoshop's order, each a family of filters. */
export const FILTER_FAMILIES: readonly {
  label: string
  icon: string
  filters: readonly PictureFilterId[]
}[] = [
  { label: 'imageFilter.families.threeD', icon: mdiCubeOutline, filters: ['normalMap'] },
  {
    label: 'imageFilter.families.blur',
    icon: mdiBlur,
    filters: ['gaussianBlur', 'motionBlur', 'boxBlur'],
  },
  { label: 'imageFilter.families.noise', icon: mdiGrain, filters: ['addNoise', 'median'] },
  { label: 'imageFilter.families.pixelate', icon: mdiCheckerboard, filters: ['mosaic'] },
  { label: 'imageFilter.families.render', icon: mdiWeatherCloudy, filters: ['clouds'] },
  {
    label: 'imageFilter.families.sharpen',
    icon: mdiImageFilterCenterFocus,
    filters: ['unsharpMask', 'sharpen'],
  },
  { label: 'imageFilter.families.stylize', icon: mdiFormatPaint, filters: ['emboss', 'findEdges'] },
  { label: 'imageFilter.families.other', icon: mdiFilterVariant, filters: ['highPass', 'offset'] },
]

/** Each setting's name in Details, its unit said after it. */
export const SETTING_WORDS: Record<SettingName, string> = {
  radius: 'imageFilter.settings.radius',
  amount: 'imageFilter.settings.amount',
  threshold: 'imageFilter.settings.threshold',
  angle: 'imageFilter.settings.angle',
  distance: 'imageFilter.settings.distance',
  cell: 'imageFilter.settings.cell',
  height: 'imageFilter.settings.height',
  horizontal: 'imageFilter.settings.horizontal',
  vertical: 'imageFilter.settings.vertical',
  strength: 'imageFilter.settings.strength',
  blur: 'imageFilter.settings.blur',
  seed: 'imageFilter.settings.seed',
  monochromatic: 'imageFilter.settings.monochromatic',
  invert: 'imageFilter.settings.invert',
  wrap: 'imageFilter.settings.wrap',
  distribution: 'imageFilter.settings.distribution',
  edges: 'imageFilter.settings.edges',
}

/**
 * What each setting does in each filter that reads it: one name can mean another thing elsewhere
 * — an unsharp mask's amount is how much detail comes back, a noise's how far a pixel strays.
 */
export const SETTING_HINTS: Record<PictureFilterId, Partial<Record<SettingName, string>>> = {
  normalMap: {
    strength: 'imageFilter.settingHints.normalMap.strength',
    blur: 'imageFilter.settingHints.normalMap.blur',
    invert: 'imageFilter.settingHints.normalMap.invert',
    wrap: 'imageFilter.settingHints.normalMap.wrap',
  },
  gaussianBlur: { radius: 'imageFilter.settingHints.gaussianBlur.radius' },
  motionBlur: {
    angle: 'imageFilter.settingHints.motionBlur.angle',
    distance: 'imageFilter.settingHints.motionBlur.distance',
  },
  boxBlur: { radius: 'imageFilter.settingHints.boxBlur.radius' },
  addNoise: {
    amount: 'imageFilter.settingHints.addNoise.amount',
    distribution: 'imageFilter.settingHints.addNoise.distribution',
    monochromatic: 'imageFilter.settingHints.addNoise.monochromatic',
    seed: 'imageFilter.settingHints.addNoise.seed',
  },
  median: { radius: 'imageFilter.settingHints.median.radius' },
  mosaic: { cell: 'imageFilter.settingHints.mosaic.cell' },
  clouds: { seed: 'imageFilter.settingHints.clouds.seed' },
  unsharpMask: {
    amount: 'imageFilter.settingHints.unsharpMask.amount',
    radius: 'imageFilter.settingHints.unsharpMask.radius',
    threshold: 'imageFilter.settingHints.unsharpMask.threshold',
  },
  sharpen: {},
  emboss: {
    angle: 'imageFilter.settingHints.emboss.angle',
    height: 'imageFilter.settingHints.emboss.height',
    amount: 'imageFilter.settingHints.emboss.amount',
  },
  findEdges: {},
  highPass: { radius: 'imageFilter.settingHints.highPass.radius' },
  offset: {
    horizontal: 'imageFilter.settingHints.offset.horizontal',
    vertical: 'imageFilter.settingHints.offset.vertical',
    edges: 'imageFilter.settingHints.offset.edges',
  },
}
