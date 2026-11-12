import type { TFunction } from 'i18next'
import { choiceOf, chosen, DEFAULT_CHOICE } from '@/components/selectChoice'
import { formatDecimal } from '@/helpers/format'
import { sameValues } from '@/helpers/objects'
import { isPlainRecord, readNumber } from '@shared/guards'
import {
  GRID_LOADING_RANGE,
  MAIN_GRID,
  gridAt,
  gridName,
  gridNamesOf,
  gridsOf,
  hasGrid,
  heldGrids,
  rankOf,
  sameGrid,
  streamingOff,
  withGrids,
  type ObjectPatch,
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

/** The choice that keeps an object loaded at every distance. */
export const ALWAYS = 'always'

/** The grid a distance makes: cells half its range, so a cell loads before its far side is near. */
const gridOfDistance = (name: string, range: number): PartitionGrid => ({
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
  readNumber(grid, 'loadingRange', GRID_LOADING_RANGE)

/**
 * The presets the grids do not hold yet, by name nor by distance: what « add » offers, and the
 * distances an object may pick beside its grids, which one of them already loads at.
 */
export function missingPresets(held: readonly PartitionGrid[]): typeof OFFERED_PRESETS {
  const names = held.map(gridName)
  const listed = listedGrids(held)
  return OFFERED_PRESETS.filter(
    preset =>
      !hasGrid(names, preset.name) && !listed.some(({ grid }) => gridRange(grid) === preset.range),
  )
}

/**
 * The grids an object can load on, with their ranks: an object names its grid by name, read as the
 * first of that name, so one written again after it, by hand, is none, nor one more choice.
 */
function listedGrids(held: readonly PartitionGrid[]): { grid: PartitionGrid; at: number }[] {
  const names = held.map(gridName)
  return held.flatMap((grid, at) =>
    rankOf(names, gridName(grid, at)) === at ? [{ grid, at }] : [],
  )
}

/** A grid's choice, alike in a list and as an object's value: the first grid's is the default. */
const gridChoice = (grid: PartitionGrid, at: number): string =>
  at === 0 ? DEFAULT_CHOICE : choiceOf(gridName(grid, at))

/**
 * Every distance an object can load at, nearest first: the grids the options hold, then the
 * presets none of them is yet, nor one at the same range. The first grid's value is
 * `DEFAULT_CHOICE`, the default an object names by setting no grid.
 */
function distanceChoices(t: TFunction, options: Options) {
  const held = heldGrids(options)
  const listed = listedGrids(held).map(({ grid, at }) => ({
    value: gridChoice(grid, at),
    name: gridLabel(t, grid, at),
    range: gridRange(grid),
  }))
  const offered = missingPresets(held).map(preset => ({
    value: choiceOf(preset.name),
    name: t(`compile.loading.presets.${preset.name}`),
    range: preset.range,
  }))
  return [...listed, ...offered].sort((one, other) => one.range - other.range)
}

/**
 * What a row of loading or HLOD waits on while loading by zones is off, which builds no cell nor
 * any HLOD over them; null while it is on.
 */
export const streamingWaits = (t: TFunction, options: Options): string | null =>
  streamingOff(options) ? t('compile.inspector.restoreStreamingFirst') : null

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
export const FOREVER = 'forever'

/**
 * « Visible up to », the simple reading: every distance an object can load at, by its metres,
 * then the HLOD, worded by the caller (`forever`). An object given a distance is drawn out to it
 * and then goes, with no stand-in (`includeInHlod: false` on the object); one in the HLOD goes
 * on as its stand-ins. « Always loaded » is offered only to an object already so (`always`): set
 * in Expert, as it costs memory at every distance, it is still read here as what it is.
 */
export function visibleChoices(
  t: TFunction,
  options: Options,
  forever: string,
  { always = false, language }: { always?: boolean; language?: string } = {},
): { value: string; label: string }[] {
  return [
    ...distanceChoices(t, options).map(({ value, range }) => ({
      value,
      label: distanceText(t, range, language),
    })),
    { value: FOREVER, label: forever },
    ...(always ? [{ value: ALWAYS, label: t('compile.loading.always') }] : []),
  ]
}

/**
 * The « Visible up to » an object's settings stand for: an object always loaded is drawn itself
 * at every distance, and goes into no HLOD (`compiler/tables/partition/candidates.rs`).
 */
export const visibleOf = (settings: ObjectSettings, options: Options): string =>
  settings.includeInHlod !== false && settings.spatiallyLoaded !== false
    ? FOREVER
    : loadingOf(settings, options)

/**
 * What a « Loads up to » choice sets: a grid, the first one, or loaded at every distance. Said
 * outright where what the object takes otherwise (`inherited`: a rule naming it among others, the
 * model's setting for every object) would undo it: the first grid by its name, loaded with its
 * cell.
 */
export function loadingPatch(
  choice: string,
  inherited: ObjectSettings,
  options: Options,
): ObjectPatch {
  if (choice === ALWAYS) return { spatiallyLoaded: false, runtimeGrid: null }
  return {
    spatiallyLoaded: inherited.spatiallyLoaded === false ? true : null,
    runtimeGrid:
      chosen(choice) ?? (inherited.runtimeGrid === null ? null : gridName(gridAt(options, 0), 0)),
  }
}

/** What a « Visible up to » choice sets: a distance and no stand-in, or the HLOD. */
export const visiblePatch = (
  choice: string,
  inherited: ObjectSettings,
  options: Options,
): ObjectPatch =>
  choice === FOREVER
    ? {
        includeInHlod: inherited.includeInHlod === false ? true : null,
        ...loadingPatch(DEFAULT_CHOICE, inherited, options),
      }
    : { includeInHlod: false, ...loadingPatch(choice, inherited, options) }

/** The rank of the grid an object loads on among `names`: the first one when it names none. */
export function gridIn(settings: ObjectSettings, names: readonly string[]): number | null {
  if (settings.spatiallyLoaded === false) return null
  const own = settings.runtimeGrid
  return own === null ? 0 : Math.max(0, rankOf(names, own))
}

/** The grid an object loads on, by its rank; null when it is always loaded. */
const gridOf = (settings: ObjectSettings, options: Options): number | null =>
  gridIn(settings, gridNamesOf(options))

/** How many of these objects load on each of the grids `names`, by rank. */
export function gridCountsOf(
  names: readonly string[],
  settings: Iterable<ObjectSettings>,
): number[] {
  const counts = names.map(() => 0)
  for (const one of settings) {
    const at = gridIn(one, names)
    if (at !== null) counts[at] = (counts[at] ?? 0) + 1
  }
  return counts
}

/** The choice an object's settings stand for. */
export function loadingOf(settings: ObjectSettings, options: Options): string {
  const at = gridOf(settings, options)
  if (at === null) return ALWAYS
  return gridChoice(gridAt(options, at), at)
}

/** How far an object's choice loads, metres; null when it is always loaded. */
export function loadingRangeOf(settings: ObjectSettings, options: Options): number | null {
  const at = gridOf(settings, options)
  if (at === null || streamingOff(options)) return null
  return gridRange(gridAt(options, at))
}

/**
 * The grid names a model's objects load on: by its options — every object's (`objectSettings`) and
 * each rule's — and by the `extras` of the nodes `extras` lists, the third source of a setting
 * (`extrasSettingsOf`). A node whose listing gives none names none.
 */
export function ruleGrids(options: Options, extras: readonly unknown[] = []): string[] {
  const settings = options.objectSettings
  const rules = isPlainRecord(settings) && Array.isArray(settings.objects) ? settings.objects : []
  const scene = isPlainRecord(settings) ? [settings] : []
  return [...scene, ...rules, ...extras].flatMap(rule =>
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
  // Off, its grids are kept as they are: an element's reset must not turn it back on.
  if (streamingOff(options)) return options
  const grids = gridsOf(options)
  const gone = (grid: PartitionGrid, name: string) =>
    hasGrid(left, name) && !hasGrid(used, name) && untouchedPreset(grid, name)
  const kept = grids.filter((grid, at) => at === 0 || !gone(grid, gridName(grid, at)))
  return kept.length === grids.length ? options : withGrids(options, kept)
}

/**
 * `options` holding the grid a preset names, made when none does: the default grid stays first,
 * the new one loads at the preset's distance. Anything else is left as it is.
 */
export function withPresetGrid(options: Options, name: string | null | undefined): Options {
  if (typeof name !== 'string' || streamingOff(options)) return options
  // Only one a list offers: a grid holding its name or its distance already, it is not made, and
  // an object named onto it is refused, the grid at that distance named instead.
  const held = heldGrids(options)
  const preset = missingPresets(held).find(one => sameGrid(one.name, name))
  return preset ? withGrids(options, [...held, gridOfDistance(preset.name, preset.range)]) : options
}
