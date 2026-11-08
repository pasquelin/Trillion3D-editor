import { MERGED_LAYER } from '@/model/hlodLayer'
import type { JsonValue } from '@/model/level'
import { withField, withoutKey } from '@shared/collections'
import { isPlainRecord } from '@shared/guards'

/**
 * A model's HLOD, partition grids and per-object settings, read from and written into its
 * compiler options — the compiler's `hlod`, `partitionGrids` and `objectSettings`
 * (docs/compiler/hlod.md, the-partitions-grids.md of the engine). None is an asset of its own:
 * they are all fields of the options a compile job receives, objects named by their node's name,
 * or by its rank when it has none or shares it.
 *
 * Pure: every function takes the options a job would get and returns new ones.
 */

export type Options = Record<string, JsonValue>
/** No options: one stable value, so a store's reader does not redraw on each change. */
export const NO_OPTIONS: Options = {}
type JsonRecord = { [key: string]: JsonValue }

export const isRecord = (value: JsonValue | undefined): value is JsonRecord => isPlainRecord(value)

const records = (value: JsonValue | undefined): JsonRecord[] =>
  Array.isArray(value) ? value.filter(isRecord) : []

const text = (value: JsonValue | undefined): string | null =>
  typeof value === 'string' ? value : null

// The simple form as the compiler writes it out (`expanded` and `merged` of
// asset-compiler-rust/src/hlod/options/simple.rs, the bounds `MIN_HLOD_LEVELS`, `MAX_HLOD_LEVELS`
// and `DEFAULT_HLOD_LEVELS` of hlodAbi.ts). A job carries the simple form as written; the window
// draws the layers it stands for and writes them out once one is edited, and no bundle exports
// that chain, hence the copy.
const DEFAULT_LEVELS = 4
const MIN_LEVELS = 1
const MAX_LEVELS = 256
const SIMPLE_FIELDS = ['levels', 'default', 'assign']
/** A layer's grid when it names none, metres (hlod.md). */
export const CELL_SIZE = 256
export const LOADING_RANGE = 512

type HlodForm = 'none' | 'simple' | 'expert'

export function hlodForm(options: Options): HlodForm {
  const hlod = options.hlod
  if (!isRecord(hlod)) return 'none'
  return 'layers' in hlod ? 'expert' : 'simple'
}

/**
 * Why the compiler would refuse the form of `hlod` (simple.rs, hlod/the-two-forms.md), found before
 * a job starts: the window says it in the reader's language, an action in the compiler's words
 * (`hlodRefusal`). A field set to null counts as left out, as the compiler reads it; the expert
 * form's layers are the compiler's to check.
 */
export type HlodProblem =
  | { reason: 'mixed' }
  | { reason: 'field'; field: string }
  | { reason: 'levels'; value: string; min: number; max: number }
  | { reason: 'default'; value: string }

const present = (value: unknown) => value !== undefined && value !== null

export function hlodProblem(hlod: unknown): HlodProblem | null {
  if (!isPlainRecord(hlod)) return null
  if ('layers' in hlod) return present(hlod.levels) ? { reason: 'mixed' } : null
  const unknown = Object.keys(hlod).find(field => !SIMPLE_FIELDS.includes(field))
  if (unknown !== undefined) return { reason: 'field', field: unknown }
  const levels = hlod.levels
  const whole = typeof levels === 'number' && Number.isInteger(levels)
  if (present(levels) && (!whole || levels < MIN_LEVELS || levels > MAX_LEVELS))
    return { reason: 'levels', value: String(levels), min: MIN_LEVELS, max: MAX_LEVELS }
  if (present(hlod.default) && hlod.default !== 'none')
    return { reason: 'default', value: String(hlod.default) }
  return null
}

/** `hlodProblem` in the compiler's words; null when it takes the form. */
export function hlodRefusal(hlod: unknown): string | null {
  const problem = hlodProblem(hlod)
  switch (problem?.reason) {
    case undefined:
      return null
    case 'mixed':
      return 'hlod: levels belongs to the simple form; with layers, set each layer instead'
    case 'field':
      return `hlod: the simple form has no field ${problem.field}: ${SIMPLE_FIELDS.join(', ')}`
    case 'levels':
      return `hlod: levels must be a whole number from ${problem.min} to ${problem.max}, got ${problem.value}`
    case 'default':
      return `hlod: default must be none or left out, got ${problem.value}`
  }
}

/** Throws `hlodRefusal`, when there is one. */
export function checkHlod(hlod: unknown): void {
  const refusal = hlodRefusal(hlod)
  if (refusal) throw new Error(refusal)
}

/**
 * The expert form `hlod` stands for, as the window draws and edits it: itself, or the layers of a
 * simple chain with its rules; none for none, nor for a simple form the compiler refuses
 * (`hlodRefusal`).
 */
export function expertHlod(hlod: JsonValue | undefined): JsonRecord | undefined {
  if (!isRecord(hlod)) return undefined
  if ('layers' in hlod) return hlod
  if (hlodRefusal(hlod)) return undefined
  const levels = typeof hlod.levels === 'number' ? hlod.levels : DEFAULT_LEVELS
  const layers: JsonRecord[] = Array.from({ length: levels }, (_, level) => ({
    name: `hlod${level}`,
    builder: level === 0 ? 'instanced' : 'merge',
    ...(level + 1 < levels ? { parent: `hlod${level + 1}` } : {}),
    cellSize: CELL_SIZE * 2 ** level,
    loadingRange: LOADING_RANGE * 2 ** level,
    ...(level === 0 ? {} : MERGED_LAYER),
  }))
  const expert: JsonRecord = hlod.default === 'none' ? { layers } : { layers, default: 'hlod0' }
  if (Array.isArray(hlod.assign)) expert.assign = hlod.assign
  return expert
}

/** One HLOD layer, as `hlod.layers` holds it: its name, its builder and its settings. */
export type HlodLayer = JsonRecord

/**
 * What a layer keeps across a change of builder, which refuses another's settings: where it
 * stands.
 */
export const LAYER_PLACE_FIELDS = ['name', 'parent', 'spatiallyLoaded', 'cellSize', 'loadingRange']

/** A layer built by `builder`, starting bare but for where it stands and the fields `kept`. */
export const layerWithBuilder = (
  layer: Readonly<Record<string, JsonValue | undefined>>,
  builder: string,
  kept: readonly string[] = [],
): HlodLayer => ({
  ...Object.fromEntries(
    Object.entries(layer).flatMap(([field, value]) =>
      value !== undefined && (LAYER_PLACE_FIELDS.includes(field) || kept.includes(field))
        ? [[field, value]]
        : [],
    ),
  ),
  builder,
})

export const layersOf = (options: Options): HlodLayer[] => records(expertHlod(options.hlod)?.layers)

export const layerName = (layer: HlodLayer): string => text(layer.name) ?? ''

/** The layers above `name`, nearest first, each once: a loop ends the walk. */
export function ancestorsOf(layers: readonly HlodLayer[], name: string): string[] {
  const parents = new Map(layers.map(layer => [layerName(layer), layer.parent]))
  const above: string[] = []
  let at = parents.get(name)
  while (typeof at === 'string' && parents.has(at) && !above.includes(at)) {
    above.push(at)
    at = parents.get(at)
  }
  return above
}

/**
 * What a layer may name as parent: neither itself nor what stands under it, whose parents would
 * come back to it. Its current one stays listed, even in a stored loop: from there it is repaired.
 */
export const parentChoices = (
  layers: readonly HlodLayer[],
  name: string,
  current: string,
): string[] =>
  layers
    .map(layerName)
    .filter(
      other => other === current || (other !== name && !ancestorsOf(layers, other).includes(name)),
    )

/** The engine's own default chain: the layers its compiler makes of a bare `hlod`. */
export const ENGINE_CHAIN: readonly HlodLayer[] = layersOf({ hlod: expertHlod({}) ?? null })

/** The layer an object no rule names enters; null when such an object has no HLOD. */
export const defaultLayerOf = (options: Options): string | null =>
  text(expertHlod(options.hlod)?.default)

/** The grids' `hlodLayers` lists, kept to the layers `names` holds. */
function gridsKeeping(options: Options, names: ReadonlySet<string>): Options {
  const keep = (grid: JsonRecord): JsonRecord =>
    Array.isArray(grid.hlodLayers)
      ? {
          ...grid,
          hlodLayers: grid.hlodLayers.filter(name => typeof name === 'string' && names.has(name)),
        }
      : grid
  const next = { ...options }
  if (Array.isArray(options.partitionGrids))
    next.partitionGrids = records(options.partitionGrids).map(keep)
  if (isRecord(options.partitionGrid)) next.partitionGrid = keep(options.partitionGrid)
  return next
}

/**
 * `options` with these layers, in the expert form: a parent, a rule, the default or a grid's
 * list naming a layer no longer there let go of it. `fallback` sets the default layer, null for
 * none; left out, the default stays if its layer does.
 */
export function withLayers(
  options: Options,
  layers: readonly HlodLayer[],
  fallback?: string | null,
): Options {
  const names = new Set(layers.map(layerName))
  const current = expertHlod(options.hlod) ?? {}
  const kept = layers.map(layer =>
    layer.parent === null || (typeof layer.parent === 'string' && !names.has(layer.parent))
      ? withoutKey(layer, 'parent')
      : layer,
  )
  const assign = records(current.assign).filter(
    rule => typeof rule.layer === 'string' && names.has(rule.layer),
  )
  const wanted = fallback === undefined ? text(current.default) : fallback
  const hlod: JsonRecord = {
    layers: kept,
    ...(assign.length ? { assign } : {}),
    ...(wanted !== null && names.has(wanted) ? { default: wanted } : {}),
  }
  return gridsKeeping({ ...options, hlod }, names)
}

/** `options` with layer `from` called `to` everywhere it is named. */
export function renameLayer(options: Options, from: string, to: string): Options {
  const current = expertHlod(options.hlod)
  if (!current) return options
  const named = (value: JsonValue | undefined) => (value === from ? to : value)
  const layers = records(current.layers).map(layer => ({
    ...layer,
    name: named(layer.name) ?? '',
    ...(layer.parent === from ? { parent: to } : {}),
  }))
  const assign = records(current.assign).map(rule =>
    rule.layer === from ? { ...rule, layer: to } : rule,
  )
  const hlod: JsonRecord = {
    ...current,
    layers,
    ...(assign.length ? { assign } : {}),
    ...(current.default === from ? { default: to } : {}),
  }
  const rename = (grid: JsonRecord): JsonRecord =>
    Array.isArray(grid.hlodLayers)
      ? { ...grid, hlodLayers: grid.hlodLayers.map(name => (name === from ? to : name)) }
      : grid
  const next: Options = { ...options, hlod }
  if (Array.isArray(options.partitionGrids))
    next.partitionGrids = records(options.partitionGrids).map(rename)
  if (isRecord(options.partitionGrid)) next.partitionGrid = rename(options.partitionGrid)
  return next
}

/** A streaming grid, as `partitionGrids` holds it: its name and the settings it names. */
export type PartitionGrid = JsonRecord

/** The first grid's name when it names none (the-partitions-grids.md). */
export const MAIN_GRID = 'MainPartition'
/** A grid's cells and range when it names none, metres (the-partitions-grids.md). */
export const GRID_CELL_SIZE = 128
export const GRID_LOADING_RANGE = 256

export const gridName = (grid: PartitionGrid, at: number): string =>
  text(grid.name) ?? (at === 0 ? MAIN_GRID : '')

/** Whether `partitionGrid: false` turns streaming off: no cells, no grid, no HLOD. */
export const streamingOff = (options: Options): boolean => options.partitionGrid === false

/** The model's grids: its `partitionGrids`, or its one `partitionGrid` as the first; none named. */
export function gridsOf(options: Options): PartitionGrid[] {
  if (Array.isArray(options.partitionGrids)) return records(options.partitionGrids)
  return isRecord(options.partitionGrid) ? [options.partitionGrid] : []
}

/** Whether two names are the same grid: case does not count (the-partitions-grids.md). */
export const sameGrid = (one: string, other: string) => one.toLowerCase() === other.toLowerCase()

/** A rule after grid `from` became `to`. */
export const ruleGridRenamed = (rule: JsonRecord, from: string, to: string): JsonRecord =>
  typeof rule.runtimeGrid === 'string' && sameGrid(rule.runtimeGrid, from)
    ? { ...rule, runtimeGrid: to }
    : rule

/** The object rules, each with `edit` applied, a rule left with no setting dropped. */
function editRules(options: Options, edit: (rule: JsonRecord) => JsonRecord): Options {
  const settings = options.objectSettings
  if (!isRecord(settings) || !Array.isArray(settings.objects)) return options
  const objects = records(settings.objects)
    .map(edit)
    .filter(rule => Object.keys(rule).some(key => key !== 'match'))
  return {
    ...options,
    objectSettings: objects.length ? { ...settings, objects } : withoutKey(settings, 'objects'),
  }
}

/**
 * `options` streaming on these grids (`partitionGrids`, never beside `partitionGrid`; none for
 * the one default grid): a rule sending an object to a grid no longer listed lets go of it.
 */
export function withGrids(options: Options, grids: readonly PartitionGrid[]): Options {
  const names = grids.map(gridName)
  const rest = withoutKey(withoutKey(options, 'partitionGrid'), 'partitionGrids')
  const next: Options = grids.length ? { ...rest, partitionGrids: [...grids] } : rest
  return editRules(next, rule =>
    typeof rule.runtimeGrid === 'string' &&
    !names.some(name => sameGrid(name, text(rule.runtimeGrid) ?? ''))
      ? withoutKey(rule, 'runtimeGrid')
      : rule,
  )
}

/** `options` with grid `from` called `to`, the objects streaming on it following it. */
export function renameGrid(options: Options, from: string, to: string): Options {
  const grids = gridsOf(options).map((grid, at) =>
    sameGrid(gridName(grid, at), from) ? { ...grid, name: to } : grid,
  )
  const renamed = Array.isArray(options.partitionGrids)
    ? { ...options, partitionGrids: grids }
    : withGrids(options, grids)
  return editRules(renamed, rule => ruleGridRenamed(rule, from, to))
}

/** A draw distance an object names: its two ends, metres, 0 for none at that end. */
type DrawDistance = { min?: number; max?: number }

/**
 * What an object of the model sets for itself, its HLOD and streaming settings: null where it
 * sets nothing, so the default — the scene's setting, the node's own extras, the engine's —
 * applies.
 */
export type ObjectSettings = {
  /** « HLOD layer »: the layer its own rule names, null for the default layer. */
  hlodLayer: string | null
  /** « Include in HLOD »: false keeps it out of every layer. */
  includeInHlod: boolean | null
  /** « Keep as itself »: it stands as itself, instanced, in every actor above, never merged in. */
  keepAsInstance: boolean | null
  /** « Spatially loaded »: true loads it with its cell, in view range; false, with the scene. */
  spatiallyLoaded: boolean | null
  /** « Runtime grid »: the streaming grid it loads on. */
  runtimeGrid: string | null
  /** Its min and max draw distances; false draws it at every distance. */
  drawDistance: DrawDistance | false | null
  /** « Far field »: drawn by a view's primed depth (`hizPrime`), culling early what it hides. */
  farField: boolean | null
}

/**
 * How the rules the editor writes for one object name it: its node's exact name, which reaches
 * every node of that name, or its rank in the scene the compile publishes (`match.index`, the
 * `index` of the node list), that node alone, named or not.
 */
export type ObjectKey = { node: string } | { index: number }

const matchOf = (key: ObjectKey): JsonRecord =>
  'index' in key ? { index: key.index } : { node: key.node }

/** The object as a message names it. */
export const keyText = (key: ObjectKey): string =>
  'index' in key ? `node ${key.index}` : `node named ${key.node}`

/** Whether a match names exactly the object `key`: the rule the editor writes for that object. */
function namesObject(match: JsonValue | undefined, key: ObjectKey): boolean {
  if ('node' in key && match === key.node) return true
  if (!isRecord(match) || Object.keys(match).length !== 1) return false
  return 'index' in key ? match.index === key.index : match.node === key.node
}

const ownAssign = (options: Options, key: ObjectKey): JsonRecord | undefined =>
  records(expertHlod(options.hlod)?.assign).find(rule => namesObject(rule.match, key))

function ownRule(options: Options, key: ObjectKey): JsonRecord | undefined {
  const settings = options.objectSettings
  return isRecord(settings)
    ? records(settings.objects).find(rule => namesObject(rule.match, key))
    : undefined
}

const flag = (value: JsonValue | undefined): boolean | null =>
  typeof value === 'boolean' ? value : null

/** What `objectSettings` sets for every object, under each object's own rule. */
export const sceneFlag = (options: Options, field: string): boolean | null =>
  isRecord(options.objectSettings) ? flag(options.objectSettings[field]) : null

function distanceOf(value: JsonValue | undefined): DrawDistance | false | null {
  if (value === false) return false
  if (!isRecord(value)) return null
  return {
    ...(typeof value.min === 'number' ? { min: value.min } : {}),
    ...(typeof value.max === 'number' ? { max: value.max } : {}),
  }
}

/** A rule's settings; `layer` when another rule names it, as a compiled model's `hlod.assign`. */
export const settingsOfRule = (
  rule: JsonRecord | undefined,
  layer = text(rule?.hlodLayer),
): ObjectSettings => ({
  hlodLayer: layer,
  includeInHlod: flag(rule?.hlodInclude),
  keepAsInstance: flag(rule?.hlodInstance),
  spatiallyLoaded: flag(rule?.spatiallyLoaded),
  runtimeGrid: text(rule?.runtimeGrid),
  drawDistance: distanceOf(rule?.drawDistance),
  farField: flag(rule?.farField),
})

export const objectSettingsOf = (options: Options, key: ObjectKey): ObjectSettings =>
  settingsOfRule(ownRule(options, key), text(ownAssign(options, key)?.layer))

/** A change to the draw distances: an end named changes, null takes it away, the other stays. */
type DrawDistancePatch = { min?: number | null; max?: number | null }

/** A change to one object's settings: a value sets it, null takes it back to the default. */
export type ObjectPatch = {
  [K in Exclude<keyof ObjectSettings, 'drawDistance'>]?: ObjectSettings[K] | null
} & { drawDistance?: DrawDistancePatch | false | null }

/** A draw distance as the rule writes it: its ends named, none when neither is. */
function distanceJson(
  current: JsonValue | undefined,
  change: DrawDistancePatch | false | null,
): JsonValue {
  if (change === null || change === false) return change
  let ends: JsonRecord = isRecord(current) ? current : {}
  if (change.min !== undefined) ends = withField(ends, 'min', change.min)
  if (change.max !== undefined) ends = withField(ends, 'max', change.max)
  if (Object.keys(ends).length) return ends
  // An end taken away from « at every distance » leaves it so.
  return current === false ? false : null
}

/** The fields of a rule `patch` changes, under the compiler's names; null takes one away. */
export function ruleFields(rule: JsonRecord | undefined, patch: ObjectPatch): JsonRecord {
  const fields: JsonRecord = {}
  if (patch.includeInHlod !== undefined) fields.hlodInclude = patch.includeInHlod
  if (patch.keepAsInstance !== undefined) fields.hlodInstance = patch.keepAsInstance
  if (patch.spatiallyLoaded !== undefined) fields.spatiallyLoaded = patch.spatiallyLoaded
  if (patch.runtimeGrid !== undefined) fields.runtimeGrid = patch.runtimeGrid
  if (patch.farField !== undefined) fields.farField = patch.farField
  if (patch.drawDistance !== undefined)
    fields.drawDistance = distanceJson(rule?.drawDistance, patch.drawDistance)
  return fields
}

export const ruleWith = (rule: JsonRecord, fields: JsonRecord): JsonRecord =>
  Object.entries(fields).reduce((next, [field, value]) => withField(next, field, value), rule)

/**
 * `options` with the object's own HLOD rule set to `layer`, first so it wins; null removes it.
 * Either form takes rules (`assign`): a simple form stays simple.
 */
function withAssign(options: Options, key: ObjectKey, layer: string | null): Options {
  const current = options.hlod
  if (!isRecord(current) || !expertHlod(current)) {
    if (layer === null) return options
    throw new Error(`No HLOD is built: name its layers before putting ${keyText(key)} in ${layer}`)
  }
  const others = records(current.assign).filter(rule => !namesObject(rule.match, key))
  const assign = layer === null ? others : [{ match: matchOf(key), layer }, ...others]
  const rest = withoutKey(current, 'assign')
  return { ...options, hlod: assign.length ? { ...rest, assign } : rest }
}

/** `options` with the object's own rule holding `fields`, first so it wins. */
function withRule(options: Options, key: ObjectKey, fields: JsonRecord): Options {
  const settings = isRecord(options.objectSettings) ? options.objectSettings : {}
  const current = ownRule(options, key)
  const rule = ruleWith(current ?? { match: matchOf(key) }, fields)
  const others = records(settings.objects).filter(other => other !== current)
  const objects = Object.keys(rule).some(key => key !== 'match') ? [rule, ...others] : others
  const next = objects.length ? { ...settings, objects } : withoutKey(settings, 'objects')
  return Object.keys(next).length
    ? { ...options, objectSettings: next }
    : withoutKey(options, 'objectSettings')
}

/**
 * The options with one object's settings changed, as its own rules — `hlod.assign` and
 * `objectSettings.objects`, matching that object alone (`ObjectKey`).
 */
export function withObjectSettings(options: Options, key: ObjectKey, patch: ObjectPatch): Options {
  let next = options
  if (patch.hlodLayer !== undefined) next = withAssign(next, key, patch.hlodLayer)
  const fields = ruleFields(ownRule(next, key), patch)
  return Object.keys(fields).length ? withRule(next, key, fields) : next
}
