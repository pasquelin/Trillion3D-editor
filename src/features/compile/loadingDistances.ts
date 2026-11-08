import type { TFunction } from 'i18next'
import { formatDecimal } from '@/helpers/format'
import { sameValues } from '@/helpers/objects'
import { isPlainRecord } from '@shared/guards'
import {
  GRID_LOADING_RANGE,
  MAIN_GRID,
  gridName,
  gridsOf,
  sameGrid,
  streamingOff,
  withGrids,
  type ObjectSettings,
  type Options,
  type PartitionGrid,
} from './hlodModel'

/**
 * The loading distances a person picks from, over the engine's streaming grids: each grid is a
 * distance at which its objects load, shared by every object on it, and « always loaded » is an
 * object kept out of every grid (`spatiallyLoaded: false`). A distance picked that no grid holds
 * yet becomes one, named after it: the presets below, from a room's props to a mountain range.
 */

/** A preset distance: the grid's name, and how far it loads, metres. */
type Preset = { name: string; range: number }

/** The first grid's, when it names none: the engine's default range. */
const NORMAL = 'Normal'

export const LOADING_PRESETS: readonly Preset[] = [
  { name: 'VeryNear', range: 50 },
  { name: 'Near', range: 100 },
  { name: NORMAL, range: GRID_LOADING_RANGE },
  { name: 'Medium', range: 500 },
  { name: 'Far', range: 1000 },
  { name: 'VeryFar', range: 2000 },
  { name: 'Horizon', range: 4000 },
  { name: 'Distant', range: 8000 },
]

/** The farthest a distance loads, metres: past it, a world is better kept loaded (`ALWAYS`). */
export const MAX_LOADING_RANGE = 20000

/** The presets an object may pick beside the first grid, which « Normal » stands for. */
export const OFFERED_PRESETS = LOADING_PRESETS.filter(preset => preset.name !== NORMAL)

/** The choice that keeps an object loaded at every distance: a space first, as no grid's name. */
export const ALWAYS = ' always'

/** The grid a distance makes: cells half its range, so a cell loads before its far side is near. */
export const gridOfDistance = (name: string, range: number): PartitionGrid => ({
  name,
  cellSize: Math.max(1, Math.round(range / 2)),
  loadingRange: range,
})

/** A distance in metres as one reads it: `250 m`, `1 km`, `2,5 km`. */
export function distanceText(t: TFunction, metres: number, language?: string): string {
  return metres >= 1000
    ? t('compile.loading.kilometres', {
        value: formatDecimal(metres / 1000, language, { digits: 1 }),
      })
    : t('compile.loading.metres', { value: formatDecimal(metres, language, { digits: 0 }) })
}

const presetOf = (name: string): Preset | undefined =>
  LOADING_PRESETS.find(preset => sameGrid(preset.name, name))

/** A grid's name as one reads it: a preset's in the reader's words, the first's as « Normal ». */
export function gridLabel(t: TFunction, grid: PartitionGrid, at: number): string {
  const name = gridName(grid, at)
  const preset = at === 0 && sameGrid(name, MAIN_GRID) ? NORMAL : presetOf(name)?.name
  return preset ? t(`compile.loading.presets.${preset}`) : name
}

/** How far a grid loads, metres. */
export const gridRange = (grid: PartitionGrid): number =>
  typeof grid.loadingRange === 'number' ? grid.loadingRange : GRID_LOADING_RANGE

/** Where `name` stands among the grids, case aside; -1 when none is called so. */
const rankOf = (grids: readonly PartitionGrid[], name: string): number =>
  grids.findIndex((grid, at) => sameGrid(gridName(grid, at), name))

/** The rank of the grid `name` loads on: the first when no grid is called so. */
const gridAt = (options: Options, name: string): number =>
  Math.max(0, rankOf(gridsOf(options), name))

/**
 * Every distance an object can load at, nearest first: the grids the options hold, then the
 * presets none of them is yet, nor one at the same range. The first grid's value is `''`, the
 * default an object names by setting no grid.
 */
function distanceChoices(t: TFunction, options: Options) {
  const grids = gridsOf(options)
  const held = grids.length ? grids : [{}]
  const listed = held.map((grid, at) => ({
    value: at === 0 ? '' : gridName(grid, at),
    name: gridLabel(t, grid, at),
    range: gridRange(grid),
  }))
  const offered = OFFERED_PRESETS.filter(
    preset => rankOf(held, preset.name) < 0 && !listed.some(grid => grid.range === preset.range),
  ).map(preset => ({
    value: preset.name,
    name: t(`compile.loading.presets.${preset.name}`),
    range: preset.range,
  }))
  return [...listed, ...offered].sort((one, other) => one.range - other.range)
}

/** Every distance an object can load at, by its name and metres, then « always loaded ». */
export function loadingChoices(
  t: TFunction,
  options: Options,
  language?: string,
): { value: string; label: string }[] {
  return [
    ...distanceChoices(t, options).map(({ value, name, range }) => ({
      value,
      label: t('compile.loading.choice', { name, distance: distanceText(t, range, language) }),
    })),
    { value: ALWAYS, label: t('compile.loading.always') },
  ]
}

/** The choice of « Visible up to » that never lets an object go: it enters the HLOD. */
export const FOREVER = ' forever'

/**
 * « Visible up to », the simple reading: every distance an object can load at, by its metres,
 * then the HLOD, worded by the caller (`forever`). An object given a distance is drawn out to it
 * and then goes, with no stand-in (`includeInHlod: false` on the object); one in the HLOD goes
 * on as its stand-ins.
 */
export function visibleChoices(
  t: TFunction,
  options: Options,
  forever: string,
  language?: string,
): { value: string; label: string }[] {
  return [
    ...distanceChoices(t, options).map(({ value, range }) => ({
      value,
      label: distanceText(t, range, language),
    })),
    { value: FOREVER, label: forever },
  ]
}

/** The « Visible up to » an object's settings stand for. */
export function visibleOf(settings: ObjectSettings, options: Options): string {
  if (settings.includeInHlod !== false || settings.spatiallyLoaded === false) return FOREVER
  return loadingOf(settings, options)
}

/** What a « Visible up to » choice sets: a distance and no stand-in, or the HLOD. */
export const visiblePatch = (choice: string) =>
  choice === FOREVER
    ? { includeInHlod: null, runtimeGrid: null, spatiallyLoaded: null }
    : { includeInHlod: false, runtimeGrid: choice || null, spatiallyLoaded: null }

/** The grid an object loads on, by its rank; null when it is always loaded. */
export function gridOf(settings: ObjectSettings, options: Options): number | null {
  if (settings.spatiallyLoaded === false) return null
  const own = settings.runtimeGrid
  return own === null ? 0 : gridAt(options, own)
}

/** The choice an object's settings stand for. */
export function loadingOf(settings: ObjectSettings, options: Options): string {
  const at = gridOf(settings, options)
  if (at === null) return ALWAYS
  return at === 0 ? '' : gridName(gridsOf(options)[at] ?? {}, at)
}

/** How far an object's choice loads, metres; null when it is always loaded. */
export function loadingRangeOf(settings: ObjectSettings, options: Options): number | null {
  const at = gridOf(settings, options)
  if (at === null || streamingOff(options)) return null
  return gridRange(gridsOf(options)[at] ?? {})
}

/**
 * The grid names a model's objects load on by its options: every object's (`objectSettings`) and
 * each rule's. A node's own glTF `extras` are not seen here.
 */
export function ruleGrids(options: Options): string[] {
  const settings = options.objectSettings
  if (!isPlainRecord(settings)) return []
  const rules = Array.isArray(settings.objects) ? settings.objects : []
  return [settings, ...rules].flatMap(rule =>
    isPlainRecord(rule) && typeof rule.runtimeGrid === 'string' ? [rule.runtimeGrid] : [],
  )
}

/** Whether a grid is still a preset as it was made: no setting of it changed since. */
function untouchedPreset(grid: PartitionGrid, name: string): boolean {
  const preset = presetOf(name)
  return preset !== undefined && sameValues(grid, gridOfDistance(preset.name, preset.range))
}

/**
 * `options` once objects left the distances `left`: a preset no object loads on any more (`used`)
 * goes, as it came — with the object that picked it. A grid one set by hand stays; the first, the
 * default, always stays, and left alone as the engine's default it goes too.
 */
export function withGridsLeft(
  options: Options,
  left: readonly string[],
  used: readonly string[],
): Options {
  const grids = gridsOf(options)
  const gone = (grid: PartitionGrid, name: string) =>
    left.some(one => sameGrid(one, name)) &&
    !used.some(one => sameGrid(one, name)) &&
    untouchedPreset(grid, name)
  const kept = grids.filter((grid, at) => at === 0 || !gone(grid, gridName(grid, at)))
  if (kept.length === grids.length) return options
  const bare = kept.length === 1 && Object.keys(kept[0] ?? {}).length === 0
  return withGrids(options, bare ? [] : kept)
}

/**
 * `options` holding the grid a preset names, made when none does: the default grid stays first,
 * the new one loads at the preset's distance. Anything else is left as it is.
 */
export function withPresetGrid(options: Options, name: string | null | undefined): Options {
  const preset = typeof name === 'string' ? presetOf(name) : undefined
  if (!preset || preset.name === NORMAL || streamingOff(options)) return options
  const grids = gridsOf(options)
  if (rankOf(grids, preset.name) >= 0) return options
  const held = grids.length ? grids : [{}]
  return withGrids(options, [...held, gridOfDistance(preset.name, preset.range)])
}
