import type { QualityResolution, World } from 'trillion3d'

/**
 * The names of the quality that have words: a label and a `…Hint` each, keyed the way AI Desktop
 * Studio keys its choices (`environment.quality_balanced`, `…Hint`). The forms draw their lists
 * from the engine schema; these records are held to the engine's own unions by the compiler, so a
 * name the engine adds is a type error here before it is a raw key on screen, and
 * `dynamic-keys.i18n.test.ts` composes every key from them.
 */

type Preset = World['quality']['preset']
type Level = Exclude<Parameters<World['quality']['set']>[1], object>
type Group = Parameters<World['quality']['get']>[0]
type Mode = QualityResolution['mode']

const PRESETS: Record<Preset, null> = {
  auto: null,
  smooth: null,
  balanced: null,
  fine: null,
  max: null,
  cinematic: null,
  custom: null,
}
const LEVELS: Record<Level, null> = {
  preset: null,
  smooth: null,
  balanced: null,
  fine: null,
  max: null,
  cinematic: null,
}
const GROUPS: Record<Group, null> = {
  viewDistance: null,
  edgeSmoothing: null,
  imageEffects: null,
  shadows: null,
  textures: null,
  effects: null,
  indirectLight: null,
  foliage: null,
}
const MODES: Record<Mode, null> = {
  native: null,
  sharp: null,
  mixed: null,
  fast: null,
  turbo: null,
}

/** The resolution row's first choice: no mode asked, the engine's own, the display's default. */
export const STANDARD_MODE = 'standard'

export const QUALITY_WORDS = {
  presets: Object.keys(PRESETS),
  levels: Object.keys(LEVELS),
  groups: Object.keys(GROUPS),
  modes: [STANDARD_MODE, ...Object.keys(MODES)],
}
