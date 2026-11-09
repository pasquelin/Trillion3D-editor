import type { PaintSurface } from '@/engines/canvas/canvasEngineSupport1'
import type { Size } from '@/engines/core/geometry'
import {
  NOISE_DISTRIBUTIONS,
  OFFSET_EDGES,
  PICTURE_FILTERS,
  type NoiseDistribution,
  type OffsetEdges,
  type PictureFilter,
  type PictureFilterId,
} from '@/engines/canvas/pictureFilter'
import { withinBounds } from '@shared/numeric'
import { MAX_PICTURE_SIDE } from './imageFiles'

/**
 * The settings of each filter of the Filter menu as a person and an agent set them — one table,
 * which the action's schema, its refusals, Details' rows and the defaults all read: what each
 * filter reads, in the order Details shows it, with its range and its default.
 */

/** The settings that are numbers, by name: a name means the same thing in every filter. */
export type NumberSetting =
  | 'radius'
  | 'amount'
  | 'threshold'
  | 'angle'
  | 'distance'
  | 'cell'
  | 'height'
  | 'horizontal'
  | 'vertical'
  | 'strength'
  | 'blur'
  | 'seed'

export type ToggleSetting = 'monochromatic' | 'invert' | 'wrap'

/** A filter's settings as given: each optional, the filter's default standing for what is not. */
export type FilterSettings = Partial<
  Record<NumberSetting, number> &
    Record<ToggleSetting, boolean> & { distribution: NoiseDistribution; edges: OffsetEdges }
>

type NumberSpec = {
  kind: 'number'
  name: NumberSetting
  min: number
  max: number
  step: number
  /** A value, or what it is worked out from: Offset moves by half the picture. */
  default: number | ((picture: Size) => number)
  /**
   * How far its slider reaches either side of zero when the picture bounds what is worth setting —
   * Offset's, across the picture: past it, the same pixels come round again. Without, the slider
   * spans the whole range.
   */
  within?: (picture: Size) => number
}

type ToggleSpec = { kind: 'toggle'; name: ToggleSetting; default: boolean }

type ChoiceSpec =
  | {
      kind: 'choice'
      name: 'distribution'
      options: readonly NoiseDistribution[]
      default: NoiseDistribution
    }
  | { kind: 'choice'; name: 'edges'; options: readonly OffsetEdges[]; default: OffsetEdges }

export type SettingSpec = NumberSpec | ToggleSpec | ChoiceSpec

export type SettingName = SettingSpec['name']

const pixels = (
  name: NumberSetting,
  min: number,
  max: number,
  step: number,
  value: NumberSpec['default'],
): NumberSpec => ({ kind: 'number', name, min, max, step, default: value })

const percent = (name: NumberSetting, min: number, max: number, value: number): NumberSpec => ({
  kind: 'number',
  name,
  min,
  max,
  step: min < 1 ? 0.1 : 1,
  default: value,
})

const angle = (value: number): NumberSpec => ({
  kind: 'number',
  name: 'angle',
  min: -180,
  max: 180,
  step: 1,
  default: value,
})

/** Which random pattern: the same seed, the same pixels — a call is repeated exactly. */
const SEED: NumberSpec = {
  kind: 'number',
  name: 'seed',
  min: 0,
  max: 9999,
  step: 1,
  default: 1,
}

const toggle = (name: ToggleSetting): ToggleSpec => ({ kind: 'toggle', name, default: false })

/** The settings of each filter, in the order Details shows them — none for one applied at once. */
export const FILTER_SETTINGS: Record<PictureFilterId, readonly SettingSpec[]> = {
  gaussianBlur: [pixels('radius', 0.1, 250, 0.1, 2)],
  motionBlur: [angle(0), pixels('distance', 1, 1000, 1, 10)],
  boxBlur: [pixels('radius', 1, 500, 1, 5)],
  unsharpMask: [
    percent('amount', 1, 500, 100),
    pixels('radius', 0.1, 250, 0.1, 1),
    { kind: 'number', name: 'threshold', min: 0, max: 255, step: 1, default: 0 },
  ],
  sharpen: [],
  addNoise: [
    percent('amount', 0.1, 100, 10),
    { kind: 'choice', name: 'distribution', options: NOISE_DISTRIBUTIONS, default: 'uniform' },
    toggle('monochromatic'),
    SEED,
  ],
  median: [pixels('radius', 1, 10, 1, 1)],
  mosaic: [pixels('cell', 2, 200, 1, 10)],
  emboss: [angle(135), pixels('height', 1, 10, 1, 3), percent('amount', 1, 500, 100)],
  findEdges: [],
  highPass: [pixels('radius', 0.1, 250, 0.1, 10)],
  offset: [
    {
      ...pixels('horizontal', -MAX_PICTURE_SIDE, MAX_PICTURE_SIDE, 1, ({ width }) =>
        Math.round(width / 2),
      ),
      within: ({ width }) => width,
    },
    {
      ...pixels('vertical', -MAX_PICTURE_SIDE, MAX_PICTURE_SIDE, 1, ({ height }) =>
        Math.round(height / 2),
      ),
      within: ({ height }) => height,
    },
    { kind: 'choice', name: 'edges', options: OFFSET_EDGES, default: 'wrap' },
  ],
  clouds: [SEED],
  normalMap: [
    pixels('strength', 0.1, 100, 0.1, 10),
    pixels('blur', 0, 20, 0.1, 0),
    toggle('invert'),
    toggle('wrap'),
  ],
}

/** The filters with something to set: their row sets them in Details; the others apply at once. */
export const SETTABLE_FILTERS: readonly PictureFilterId[] = PICTURE_FILTERS.filter(
  filter => FILTER_SETTINGS[filter].length > 0,
)

/**
 * A filter being set on a picture (`image.showFilter`), until ✓ applies it or ✕ lets it go: which,
 * every setting it reads, and the layer and the surface it lands on.
 */
export type PendingFilter = {
  filter: PictureFilterId
  settings: FilterSettings
  layerId: string
  surface: PaintSurface
}

/** `settings` with one of them set: a name of the union written through its own key. */
export function withSetting<Name extends SettingName>(
  settings: FilterSettings,
  name: Name,
  value: FilterSettings[Name],
): FilterSettings {
  const next = { ...settings }
  next[name] = value
  return next
}

/** Every setting `filter` reads: those given, and the filter's default for the rest. */
export function filterSettingsOf(
  filter: PictureFilterId,
  given: FilterSettings,
  picture: Size,
): FilterSettings {
  return FILTER_SETTINGS[filter].reduce<FilterSettings>((settings, spec) => {
    const fallback = typeof spec.default === 'function' ? spec.default(picture) : spec.default
    return withSetting(settings, spec.name, given[spec.name] ?? fallback)
  }, {})
}

/** What a setting's slider spans on `picture`: its range, or as far as the picture bounds it. */
export function sliderBounds(spec: NumberSpec, picture: Size): { min: number; max: number } {
  const reach = spec.within?.(picture) ?? Infinity
  return { min: Math.max(spec.min, -reach), max: Math.min(spec.max, reach) }
}

/** The widest range a setting has across the filters that read it: what the schema bounds. */
export function settingBounds(name: NumberSetting): { min: number; max: number } {
  const specs = PICTURE_FILTERS.flatMap(filter =>
    FILTER_SETTINGS[filter].filter(
      (spec): spec is NumberSpec => spec.kind === 'number' && spec.name === name,
    ),
  )
  return {
    min: Math.min(...specs.map(spec => spec.min)),
    max: Math.max(...specs.map(spec => spec.max)),
  }
}

/** Who reads `name`, with each one's range and default — what an agent reads in the schema. */
export function settingReaders(name: SettingName): string {
  return PICTURE_FILTERS.flatMap(filter =>
    FILTER_SETTINGS[filter].flatMap(spec => {
      if (spec.name !== name) return []
      const value = typeof spec.default === 'function' ? 'half the picture' : `${spec.default}`
      const range = spec.kind === 'number' ? ` ${spec.min} to ${spec.max},` : ''
      return [`${filter}${range} default ${value}`]
    }),
  ).join('; ')
}

/**
 * Why `given` is not settings `filter` reads — a setting it does not read, or one out of its range —
 * in the words an agent reads, or null.
 */
export function settingsRefusal(filter: PictureFilterId, given: FilterSettings): string | null {
  const specs = FILTER_SETTINGS[filter]
  const reads = specs.map(spec => spec.name)
  const stray = Object.entries(given)
    .filter(([name, value]) => value !== undefined && !reads.some(read => read === name))
    .map(([name]) => name)
  if (stray.length > 0)
    return `${filter} reads ${reads.join(', ') || 'no setting'}, not ${stray.join(', ')}`
  for (const spec of specs) {
    const value = given[spec.name]
    if (spec.kind !== 'number' || typeof value !== 'number') continue
    if (!withinBounds(value, spec))
      return `${filter}’s ${spec.name} goes from ${spec.min} to ${spec.max}, not ${value}`
  }
  return null
}

/** The colours Clouds runs between, packed: the tab's, or those a call names. */
type FilterColours = { foreground: number; background: number }

/**
 * `filter` as the engine runs it, every setting it reads taken from `settings` — complete, as
 * `filterSettingsOf` gives them — and Clouds between `colours`.
 */
export function pictureFilterOf(
  filter: PictureFilterId,
  settings: FilterSettings,
  colours: FilterColours,
): PictureFilter {
  // Complete already: the fallbacks only satisfy the type.
  const number = (name: NumberSetting): number => settings[name] ?? 0
  const flag = (name: ToggleSetting): boolean => settings[name] ?? false
  switch (filter) {
    case 'gaussianBlur':
    case 'boxBlur':
    case 'median':
    case 'highPass':
      return { filter, radius: number('radius') }
    case 'motionBlur':
      return { filter, angle: number('angle'), distance: number('distance') }
    case 'unsharpMask':
      return {
        filter,
        amount: number('amount'),
        radius: number('radius'),
        threshold: number('threshold'),
      }
    case 'sharpen':
    case 'findEdges':
      return { filter }
    case 'addNoise':
      return {
        filter,
        amount: number('amount'),
        distribution: settings.distribution ?? 'uniform',
        monochromatic: flag('monochromatic'),
        seed: number('seed'),
      }
    case 'mosaic':
      return { filter, cell: number('cell') }
    case 'emboss':
      return { filter, angle: number('angle'), height: number('height'), amount: number('amount') }
    case 'offset':
      return {
        filter,
        horizontal: number('horizontal'),
        vertical: number('vertical'),
        edges: settings.edges ?? 'wrap',
      }
    case 'clouds':
      return { filter, seed: number('seed'), ...colours }
    case 'normalMap':
      return {
        filter,
        strength: number('strength'),
        blur: number('blur'),
        invert: flag('invert'),
        wrap: flag('wrap'),
      }
  }
}
