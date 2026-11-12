import { MERGED_LAYER } from '@/model/hlodLayer'
import { JsonValue } from '@/model/level'
import { withField, withoutKey } from '@shared/collections'
import { isPlainRecord } from '@shared/guards'
import { sameValues } from '@/helpers/objects'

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

/** `isPlainRecord`, narrowed to what a JSON value holds: the options' members are read by it. */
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
type HlodProblem =
  | { reason: 'mixed' }
  | { reason: 'field'; field: string }
  | { reason: 'levels'; value: string; min: number; max: number }
  | { reason: 'default'; value: string }

const present = (value: unknown) => value !== undefined && value !== null

function hlodProblem(hlod: unknown): HlodProblem | null {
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
  // Carried whole, read or not: a rule of a form it does not read is never lost to a change.
  if (hlod.assign !== undefined) expert.assign = hlod.assign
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

/**
 * A layer and the layers that build it again farther, nearest first, by `layerOf` (undefined: a
 * layer it does not know) — a model's layers by name, a project's layer files by path. `next` is
 * where the walk stopped: null past the top, one of `chain` when it comes back to it, else the
 * layer not known.
 */
export function walkChain(
  start: string,
  layerOf: (key: string) => { parent?: JsonValue } | undefined,
): { chain: string[]; next: string | null } {
  const chain: string[] = []
  let next: string | null = start
  while (next !== null && !chain.includes(next)) {
    const layer = layerOf(next)
    if (!layer) break
    chain.push(next)
    next = text(layer.parent)
  }
  return { chain, next }
}

/** A model's layers by name, as `walkChain` reads them. */
const byName = (layers: readonly HlodLayer[]) => {
  const named = new Map(layers.map(layer => [layerName(layer), layer]))
  return (name: string) => named.get(name)
}

/** The layers above `name`, nearest first, each once: a loop ends the walk. */
export const ancestorsOf = (layers: readonly HlodLayer[], name: string): string[] =>
  walkChain(name, byName(layers)).chain.slice(1)

/** Whether `name`'s parents come back to it. */
export const loopsBack = (layers: readonly HlodLayer[], name: string): boolean =>
  walkChain(name, byName(layers)).next === name

/** The engine's own default chain: the layers its compiler makes of a bare `hlod`. */
export const ENGINE_CHAIN: readonly HlodLayer[] = layersOf({ hlod: {} })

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

/** `hlod.assign` as written, of either form, read or not. */
const rawAssign = (options: Options): JsonValue | undefined =>
  isRecord(options.hlod) ? options.hlod.assign : undefined

/**
 * `hlod.assign` with each rule through `edit`, null dropping one, as the fields it stands in: none
 * for no rule left. Rules of a form it does not read stay as they are, never lost to an edit.
 */
function assignEdited(
  assign: JsonValue | undefined,
  edit: (rule: JsonRecord) => JsonRecord | null,
): JsonRecord {
  if (assign !== undefined && oddList(assign)) return { assign }
  const kept = records(assign).flatMap(rule => edit(rule) ?? [])
  return kept.length ? { assign: kept } : {}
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
  const kept = layers.map(layer =>
    layer.parent === null || (typeof layer.parent === 'string' && !names.has(layer.parent))
      ? withoutKey(layer, 'parent')
      : layer,
  )
  // A simple form the compiler refuses names no default, but its rules are kept all the same.
  const wanted = fallback === undefined ? defaultLayerOf(options) : fallback
  const hlod: JsonRecord = {
    layers: kept,
    ...assignEdited(rawAssign(options), rule =>
      typeof rule.layer === 'string' && names.has(rule.layer) ? rule : null,
    ),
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
  const hlod: JsonRecord = {
    ...withoutKey(current, 'assign'),
    layers,
    ...assignEdited(current.assign, rule => (rule.layer === from ? { ...rule, layer: to } : rule)),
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

/** The grid of rank `rank`, the engine's default grid when none is written there. */
export const gridAt = (options: Options, rank: number): PartitionGrid =>
  gridsOf(options)[rank] ?? {}

/** `grids`, the default grid, unwritten, standing first when none is: an empty list brings it. */
const orDefaultGrid = (grids: readonly PartitionGrid[]): PartitionGrid[] =>
  grids.length ? [...grids] : [{}]

/** The grids as one edits them: the default grid, unwritten, stands first when none is. */
export const heldGrids = (options: Options): PartitionGrid[] => orDefaultGrid(gridsOf(options))

/** The names of `grids`, by rank: the default grid's when the list is empty. */
export const gridNamesIn = (grids: readonly PartitionGrid[]): string[] =>
  orDefaultGrid(grids).map(gridName)

/** The grids' names, by rank: all an object's grid is read by. */
export const gridNamesOf = (options: Options): string[] => gridNamesIn(gridsOf(options))

/** Where `name` stands among the grids `names`, case aside; -1 when none is called so. */
export const rankOf = (names: readonly string[], name: string): number =>
  names.findIndex(one => sameGrid(one, name))

/** Whether `names` holds a grid called `name`, case aside. */
export const hasGrid = (names: readonly string[], name: string): boolean => rankOf(names, name) >= 0

/**
 * Whether the options hold a grid called `name`: the default one, written or not, among them; none
 * while loading by zones is off.
 */
export const holdsGrid = (options: Options, name: string): boolean =>
  !streamingOff(options) && hasGrid(gridNamesOf(options), name)

/** Whether two names are the same grid: case does not count (the-partitions-grids.md). */
export const sameGrid = (one: string, other: string) => one.toLowerCase() === other.toLowerCase()

/** A rule once `names` are the grids: a grid gone is let go of. */
export const ruleAmongGrids = (rule: JsonRecord, names: readonly string[]): JsonRecord =>
  typeof rule.runtimeGrid === 'string' && !hasGrid(names, rule.runtimeGrid)
    ? withoutKey(rule, 'runtimeGrid')
    : rule

/** Why no grid can be set nor named while loading by zones is off, and what turns it back on. */
export const STREAMING_OFF =
  'loading by zones is off (partitionGrid false): an empty grid list turns it back on'

/** A rule after grid `from` became `to`. */
export const ruleGridRenamed = (rule: JsonRecord, from: string, to: string): JsonRecord =>
  typeof rule.runtimeGrid === 'string' && sameGrid(rule.runtimeGrid, from)
    ? { ...rule, runtimeGrid: to }
    : rule

/** The object rules, each with `edit` applied, a rule left with no setting dropped. */
function editRules(options: Options, edit: (rule: JsonRecord) => JsonRecord): Options {
  const settings = options.objectSettings
  // Rules of a form it does not read stay as they are, never lost to an edit of grids.
  if (!isRecord(settings) || oddList(settings.objects)) return options
  // The setting for every object is a rule too, matching all: it follows the same edit.
  const { objects: listed, ...every } = settings
  return withObjectRules(options, edit(every), records(listed).map(edit))
}

/** Whether rules (`objects`, `assign`) are no list: the compiler refuses them, the editor keeps. */
const oddList = (rules: JsonValue | undefined): boolean =>
  rules != null && (!Array.isArray(rules) || rules.some(rule => !isRecord(rule)))

/** Whether `objectSettings` is of a form the editor does not read: written by hand. */
export const oddObjectSettings = (settings: JsonValue | undefined): boolean =>
  settings != null && (!isRecord(settings) || oddList(settings.objects))

/**
 * Whether a draw distance is none the compiler reads (`draw_distance.rs`): false, or its `min` and
 * `max` in metres and `perInstance`, each left out or null for its default.
 */
const oddDistance = (value: JsonValue | undefined): boolean =>
  value != null &&
  value !== false &&
  !(
    isRecord(value) &&
    Object.entries(value).every(([field, at]) =>
      field === 'perInstance'
        ? at === null || typeof at === 'boolean'
        : (field === 'min' || field === 'max') &&
          (at === null || (typeof at === 'number' && at >= 0)),
    )
  )

/** Refuses to write over what it does not read: put right by hand, it is never lost. */
function refuseOdd(odd: boolean, what: string, form = 'a list of rules'): void {
  if (odd) throw new Error(`${what} is not ${form}: put it right in the JSON first`)
}

/**
 * `options` with `objectSettings` written from the setting for every object and the rules, in
 * order: a rule left with no setting dropped, an empty list or setting gone.
 */
function withObjectRules(options: Options, every: JsonRecord, rules: JsonRecord[]): Options {
  const objects = rules.filter(rule => Object.keys(rule).some(key => key !== 'match'))
  const next: JsonRecord = objects.length ? { ...every, objects } : every
  return withField<JsonValue>(options, 'objectSettings', Object.keys(next).length ? next : null)
}

/**
 * `options` streaming on these grids (`partitionGrids`, never beside `partitionGrid`; none for
 * the one default grid, also when it is the only grid, back to the engine's own settings): a rule
 * sending an object to a grid no longer listed lets go of it.
 */
export function withGrids(options: Options, grids: readonly PartitionGrid[]): Options {
  // Grids written then would turn it back on unasked: it is turned on first, on purpose, by the
  // one default grid (« Restore »: no grid given).
  if (streamingOff(options) && grids.length) throw new Error(`No grid can be set: ${STREAMING_OFF}`)
  const rest = withoutKey(withoutKey(options, 'partitionGrid'), 'partitionGrids')
  const bare = grids.length === 1 && Object.keys(grids[0] ?? {}).length === 0
  const next: Options = grids.length && !bare ? { ...rest, partitionGrids: [...grids] } : rest
  // No grid given brings back the default one: a rule naming it keeps it.
  const names = gridNamesIn(grids)
  return editRules(next, rule => ruleAmongGrids(rule, names))
}

/** `options` with grid `from` called `to`, the objects streaming on it following it. */
export function renameGrid(options: Options, from: string, to: string): Options {
  // The default grid, unwritten, is written down once it has a name of its own.
  const grids = heldGrids(options).map((grid, at) =>
    sameGrid(gridName(grid, at), from) ? { ...grid, name: to } : grid,
  )
  // The rules first: grids set before would let go of every rule still naming the old name.
  const named = editRules(options, rule => ruleGridRenamed(rule, from, to))
  return Array.isArray(options.partitionGrids)
    ? { ...named, partitionGrids: grids }
    : withGrids(named, grids)
}

/**
 * A draw distance an object names: its two ends, metres, 0 for none at that end, and whether it is
 * tested at its bounds' centre, as one instance of an instanced mesh (`perInstance`).
 */
type DrawDistance = { min?: number; max?: number; perInstance?: boolean }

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

/** Some of an object's settings, by name: what a count or a check reads of it. */
export type SettingFields = readonly (keyof ObjectSettings)[]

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

/** The one object a match names, as a key: a node's name or its rank; null for another match. */
function matchKey(match: JsonValue | undefined): string | null {
  if (typeof match === 'string') return `node:${match}`
  if (!isRecord(match) || Object.keys(match).length !== 1) return null
  if (typeof match.node === 'string') return `node:${match.node}`
  return typeof match.index === 'number' ? `index:${match.index}` : null
}

const objectKeyText = (key: ObjectKey): string =>
  'index' in key ? `index:${key.index}` : `node:${key.node}`

/**
 * Whether a rule besides the object's own may set `field` of the object `key` names, read with no
 * listing: any setting it but an exact rule naming another object the same way, by another name
 * or another rank.
 */
export function othersMaySet(options: Options, key: ObjectKey, field: keyof ObjectSettings) {
  const settings = options.objectSettings
  if (!isRecord(settings)) return false
  const own = ownRule(options, key)
  const mine = objectKeyText(key)
  const kind = 'index' in key ? 'index:' : 'node:'
  return records(settings.objects).some(rule => {
    if (rule === own || settingsOfRule(rule)[field] === null) return false
    const other = matchKey(rule.match)
    return other === null || !other.startsWith(kind) || other === mine
  })
}

/** Whether a match names exactly the object `key`: the rule the editor writes for that object. */
const namesObject = (match: JsonValue | undefined, key: ObjectKey): boolean =>
  matchKey(match) === objectKeyText(key)

/** The `hlod.assign` rules, of either form: a simple form the compiler refuses holds them too. */
const assignRules = (options: Options): JsonRecord[] => records(rawAssign(options))

const ownAssign = (options: Options, key: ObjectKey): JsonRecord | undefined =>
  assignRules(options).find(rule => namesObject(rule.match, key))

function ownRule(options: Options, key: ObjectKey): JsonRecord | undefined {
  const settings = options.objectSettings
  return isRecord(settings)
    ? records(settings.objects).find(rule => namesObject(rule.match, key))
    : undefined
}

const flag = (value: JsonValue | undefined): boolean | null =>
  typeof value === 'boolean' ? value : null

function distanceOf(value: JsonValue | undefined): DrawDistance | false | null {
  if (value === false) return false
  // One the compiler does not read reads as none: no distance is taken, nor shadowed, from it.
  if (!isRecord(value) || oddDistance(value)) return null
  return {
    ...(typeof value.min === 'number' ? { min: value.min } : {}),
    ...(typeof value.max === 'number' ? { max: value.max } : {}),
    ...(typeof value.perInstance === 'boolean' ? { perInstance: value.perInstance } : {}),
  }
}

/**
 * The compiler's name of each setting a rule or a node's `extras` holds, the HLOD layer apart: the
 * one list `settingsOfRule` reads and a world actor's settings are written from.
 */
const RULE_FIELD = {
  includeInHlod: 'hlodInclude',
  keepAsInstance: 'hlodInstance',
  spatiallyLoaded: 'spatiallyLoaded',
  runtimeGrid: 'runtimeGrid',
  drawDistance: 'drawDistance',
  farField: 'farField',
}
export const OBJECT_SETTING_FIELDS: readonly string[] = Object.values(RULE_FIELD)

/** A rule's settings; `layer` when another rule names it, as a compiled model's `hlod.assign`. */
export const settingsOfRule = (
  rule: JsonRecord | undefined,
  layer = text(rule?.hlodLayer),
): ObjectSettings => ({
  hlodLayer: layer,
  includeInHlod: flag(rule?.[RULE_FIELD.includeInHlod]),
  keepAsInstance: flag(rule?.[RULE_FIELD.keepAsInstance]),
  spatiallyLoaded: flag(rule?.[RULE_FIELD.spatiallyLoaded]),
  runtimeGrid: text(rule?.[RULE_FIELD.runtimeGrid]),
  drawDistance: distanceOf(rule?.[RULE_FIELD.drawDistance]),
  farField: flag(rule?.[RULE_FIELD.farField]),
})

export const objectSettingsOf = (options: Options, key: ObjectKey): ObjectSettings =>
  settingsOfRule(ownRule(options, key), text(ownAssign(options, key)?.layer))

/**
 * What a rule may name an object by, as the node list gives it (`listNodes`): its mesh's name, its
 * primitives' material names and its `extras` where the listing holds them, unknown otherwise.
 */
type ObjectNames = {
  index: number
  name: string | null
  meshName?: string | null
  materials?: readonly (string | null)[]
  extras?: unknown
}

/** Whether an object is named by a rule: null when it may be, by what a listing does not give. */
type Names = (object: ObjectNames) => boolean | null

/** An object a rule may name, or not: what a rule the compiler would refuse says of every one. */
const MAYBE = () => null

/** A letter past ASCII: what the compiler's case folding and classes do not reach. */
const PAST_ASCII = /[^\x00-\x7f]/

/**
 * A pattern as the compiler reads one (`name_match.rs`): the exact text, or a regular expression
 * `{ regex, flags }`, compiled here once. A name none is never named. One the compiler refuses —
 * a flag past i, m, s, g, u, y, `i` on a source past ASCII, a key past `regex` and `flags` — or
 * that this runtime reads otherwise may name anything: null.
 */
function patternOf(pattern: JsonValue | undefined): (name: string | null) => boolean | null {
  if (typeof pattern === 'string') return name => name === pattern
  if (!isRecord(pattern) || typeof pattern.regex !== 'string') return MAYBE
  if (Object.keys(pattern).some(key => key !== 'regex' && key !== 'flags')) return MAYBE
  if (pattern.flags != null && typeof pattern.flags !== 'string') return MAYBE
  // The compiler honours i, m and s, as flags or set inline at the start (`(?i)`), which this
  // runtime only takes as flags; g, u and y mean nothing to a single test.
  const inline = /^\(\?([ims]+)\)/.exec(pattern.regex)
  const source = pattern.regex.slice(inline?.[0].length ?? 0)
  // What `regex_lite` refuses — looking around, a group named again or by number, a Unicode
  // class — this runtime takes: the compiler would refuse the whole option.
  if (/\(\?<?[=!]|\\k<|\\[1-9]|\\[pP]\{/.test(source)) return MAYBE
  const letters = new Set([...(text(pattern.flags) ?? ''), ...(inline?.[1] ?? '')])
  if ([...letters].some(letter => !'imsguy'.includes(letter))) return MAYBE
  if (letters.has('i') && PAST_ASCII.test(source)) return MAYBE
  let regex: RegExp
  try {
    // `u`: an escape this runtime does not know (`\A`, `\z`) is refused, never read as a letter.
    const flags = [...letters].filter(letter => 'ims'.includes(letter)).join('')
    regex = new RegExp(source, `${flags}u`)
  } catch {
    return MAYBE
  }
  // `\s` takes every Unicode space here, ASCII's alone in the compiler: past ASCII, either may be.
  const spaces = /\\[sS]/.test(source)
  return name => {
    if (name === null) return false
    if (spaces && PAST_ASCII.test(name)) return null
    return regex.test(name)
  }
}

/** What a match may name an object by (`name_match.rs`). */
const MATCH_FIELDS = ['index', 'node', 'mesh', 'material', 'extras']

/**
 * A rule's match as the compiler reads it, against what a listing says of an object. One naming
 * nothing, or by a field it does not know, the compiler refuses: it may name anything.
 */
function namesOf(match: JsonValue | undefined): Names {
  if (typeof match === 'string' || (isRecord(match) && typeof match.regex === 'string')) {
    const node = patternOf(match)
    return object => node(object.name)
  }
  // No match at all the compiler refuses too (`match is required`).
  if (!isRecord(match)) return MAYBE
  const keys = Object.keys(match).filter(key => match[key] != null)
  if (!keys.length || keys.some(key => !MATCH_FIELDS.includes(key))) return MAYBE
  // A field of the wrong kind the compiler refuses, the whole option with it.
  const index = match.index ?? null
  if (index !== null && !(typeof index === 'number' && Number.isSafeInteger(index) && index >= 0))
    return MAYBE
  if (match.extras != null && !isRecord(match.extras)) return MAYBE
  const node = match.node == null ? null : patternOf(match.node)
  const mesh = match.mesh == null ? null : patternOf(match.mesh)
  const material = match.material == null ? null : patternOf(match.material)
  // An object value of `extras` is a pattern for a text; any other the exact value (`name_match.rs`).
  const patterns = Object.entries(match.extras ?? {}).map(([key, wanted]) => ({
    key,
    wanted,
    pattern: isRecord(wanted) ? patternOf(wanted) : null,
  }))
  // A pattern the compiler refuses refuses the whole option: it may name anything.
  if (patterns.some(({ pattern }) => pattern === MAYBE)) return MAYBE
  const extras = patterns.map(
    ({ key, wanted, pattern }): ((held: Record<string, unknown>) => boolean | null) =>
      held =>
        pattern
          ? typeof held[key] === 'string' && pattern(String(held[key]))
          : held[key] !== undefined && sameValues(held[key], wanted),
  )
  // Read for thousands of objects at each step of a drag: settled at the first field that refuses
  // the object, with nothing made on the way; what the listing does not hold may be anything.
  return object => {
    if (index !== null && index !== object.index) return false
    let maybe = false
    const weigh = (verdict: boolean | null) => {
      maybe ||= verdict === null
      return verdict !== false
    }
    if (node && !weigh(node(object.name))) return false
    if (mesh && !weigh(object.meshName === undefined ? null : mesh(object.meshName))) return false
    if (
      material &&
      !weigh(object.materials === undefined ? null : anyOf(object.materials, material))
    )
      return false
    if (extras.length) {
      const held = object.extras
      const record = held === undefined ? null : isPlainRecord(held) ? held : NO_EXTRAS
      for (const test of extras) if (!weigh(record === null ? null : test(record))) return false
    }
    return maybe ? null : true
  }
}

/** The `extras` of a node whose listing gives none, or no object. */
const NO_EXTRAS: Record<string, unknown> = {}

/** Whether one of `names` matches `pattern`: unknown while one may and none does. */
function anyOf(
  names: readonly (string | null)[],
  pattern: (name: string | null) => boolean | null,
): boolean | null {
  let maybe = false
  for (const name of names) {
    const verdict = pattern(name)
    if (verdict) return true
    maybe ||= verdict === null
  }
  return maybe ? null : false
}

/** No setting named: what an object with no rule sets for itself. */
export const NO_SETTINGS: ObjectSettings = settingsOfRule(undefined)

/**
 * What a node's own glTF `extras` set, under the compiler's names: the third source of each
 * setting, after the rules and the setting for every object. Its HLOD mark (`hlod`) is no setting
 * of this kind — it wins over the rules, assigning the layer — and is left to `hlod.assign`; an
 * object whose listing gives no `extras` sets nothing here.
 */
function extrasSettingsOf(extras: unknown): ObjectSettings {
  // Most nodes name none: asked of every object at each step of a drag.
  if (!isPlainRecord(extras) || !OBJECT_SETTING_FIELDS.some(field => field in extras))
    return NO_SETTINGS
  // Each setting read as JSON apart: the listing hands `extras` as the source wrote them.
  const named: JsonRecord = {}
  for (const field of OBJECT_SETTING_FIELDS) {
    const read = JsonValue.safeParse(extras[field])
    if (read.success) named[field] = read.data
  }
  return settingsOfRule(named, null)
}

/** Each setting from `own` where it names one, else from `under`: the compiler's precedence. */
const settingsOver = (own: ObjectSettings, under: ObjectSettings): ObjectSettings => ({
  hlodLayer: own.hlodLayer ?? under.hlodLayer,
  includeInHlod: own.includeInHlod ?? under.includeInHlod,
  keepAsInstance: own.keepAsInstance ?? under.keepAsInstance,
  spatiallyLoaded: own.spatiallyLoaded ?? under.spatiallyLoaded,
  runtimeGrid: own.runtimeGrid ?? under.runtimeGrid,
  drawDistance: own.drawDistance ?? under.drawDistance,
  farField: own.farField ?? under.farField,
})

/**
 * The job's `materials` setting from its layers, later over earlier, entry by entry: the settings
 * the project's defaults give a material stay beside those the scene gives it, and its graph.
 */
export function mergedMaterials(
  ...layers: readonly (JsonValue | undefined)[]
): Record<string, JsonValue> | undefined {
  let merged: Record<string, JsonValue> | undefined
  for (const layer of layers) {
    if (!isRecord(layer)) continue
    merged ??= {}
    for (const [name, entry] of Object.entries(layer)) {
      const was = merged[name]
      merged[name] = isRecord(was) && isRecord(entry) ? { ...was, ...entry } : entry
    }
  }
  return merged
}

/** What `objectSettings` sets for every object, under each object's rules. */
export const everyObjectOf = (options: Options): ObjectSettings =>
  settingsOfRule(isRecord(options.objectSettings) ? options.objectSettings : undefined)

/**
 * An actor as the build reads it, among the scene's `options`: what it sets, else what the scene
 * sets for every object. Read once per `options`, then for each actor.
 */
export function asBuilt(options: Options): (own: ObjectSettings) => ObjectSettings {
  const besides = everyObjectBesides(options)
  return own => resolvedWith(own, besides)
}

/** The settings `settings` names, by field. */
const namedFields = (settings: ObjectSettings) =>
  Object.entries(settings).flatMap(([field, value]) => (value === null ? [] : [field]))

/**
 * `objectSettings` read once, as the compiler resolves it for each object (`objects.rs`): each
 * setting from the first rule naming the object, in order — its own rule, which the editor writes
 * first —, then the one for every object. Each rule's match is compiled once: a model of thousands
 * of objects is counted at each step of a drag. The settings a node writes in its own `extras`
 * come after, as the third source (`extrasSettingsOf`), for an object whose listing gives them.
 */
export function objectRulesOf(objectSettings: JsonValue | undefined) {
  const settings = isRecord(objectSettings) ? objectSettings : undefined
  const every = settingsOfRule(settings)
  // Each rule read once, with the fields it names: the counts only read them.
  const rules = records(settings?.objects).map(rule => {
    const named = settingsOfRule(rule)
    return {
      key: matchKey(rule.match),
      names: namesOf(rule.match),
      settings: named,
      fields: namedFields(named),
    }
  })
  // Each object's own rule, by its key, the first one as `ownRule` finds it.
  const owns = new Map<string, number>()
  rules.forEach(({ key }, at) => {
    if (key !== null && !owns.has(key)) owns.set(key, at)
  })

  /**
   * What the object takes besides its own rule (`ownAt`), in the compiler's order: `over`, from the
   * rules before it, which win over it — the editor writes its own first, a hand may not —, and
   * `settings`, from those after, under it. `unsure`: a rule that may name the object leaves one
   * of `fields` (every one by default) open, no rule before it having settled that one.
   */
  function besides(
    object: ObjectNames,
    ownAt: number | undefined,
    fields?: SettingFields,
  ): Besides & { unsure: boolean } {
    const settled = new Set<string>()
    let over = NO_SETTINGS
    let taken = NO_SETTINGS
    let unsure = false
    rules.forEach((rule, at) => {
      const named = at === ownAt || rule.names(object)
      if (named === null)
        unsure ||= rule.fields.some(
          field => !settled.has(field) && (!fields || fields.some(one => one === field)),
        )
      else if (named) {
        if (ownAt !== undefined && at < ownAt) over = settingsOver(over, rule.settings)
        else if (at !== ownAt) taken = settingsOver(taken, rule.settings)
        // Its own rule settles nothing it takes besides: a Reset shows what lies under it.
        if (at !== ownAt) for (const field of rule.fields) settled.add(field)
      }
    })
    // The node's own extras come last: they set what no rule and no scene setting did.
    return {
      settings: settingsOver(settingsOver(taken, every), extrasSettingsOf(object.extras)),
      over,
      unsure,
    }
  }

  return {
    /**
     * What the object takes besides its own rule, `own` its key as the editor writes it; unsure
     * of `fields` alone when named.
     */
    inherited: (object: ObjectNames, own: ObjectKey, fields?: SettingFields) =>
      besides(object, owns.get(objectKeyText(own)), fields),
    /**
     * The object's settings as the compiler resolves them: every rule naming it in order, its own
     * among them — an exact match, which names it as any other rule does.
     */
    of: (object: ObjectNames, fields?: SettingFields) => besides(object, undefined, fields),
  }
}

/** A change to the draw distances: an end named changes, null takes it away, the other stays. */
export type DrawDistancePatch = { min?: number | null; max?: number | null }

/** A change to one object's settings: a value sets it, null takes it back to the default. */
export type ObjectPatch = {
  [K in Exclude<keyof ObjectSettings, 'drawDistance'>]?: ObjectSettings[K] | null
} & { drawDistance?: DrawDistancePatch | false | null }

/**
 * The draw distance an object's own rule holds once `change` is written, built on the one it draws
 * at (from `own`, and what it takes `besides`): its ends named, none when neither is. The compiler
 * takes a draw distance whole, from the first rule naming one: an end named alone keeps the other
 * end drawn, whichever rule gives it.
 */
export function writtenDistance(
  own: ObjectSettings,
  change: DrawDistancePatch | false | null,
  besides: Besides,
): JsonValue {
  if (change === null || change === false) return change
  const drawn = resolvedWith(own, besides).drawDistance
  // Its other keys (`perInstance`) stay with it: no end typed changes how it is tested. Both ends
  // taken away, it names no distance of its own, nor how one is tested: the rules after it decide.
  let ends: JsonRecord = drawn ? { ...drawn } : {}
  if (change.min !== undefined) ends = withField(ends, 'min', change.min)
  if (change.max !== undefined) ends = withField(ends, 'max', change.max)
  if ('min' in ends || 'max' in ends) return ends
  // An end taken away from « at every distance » leaves it so.
  return drawn === false ? false : null
}

/**
 * What an object takes besides its own rule: `settings` under it, the other rules naming it then
 * the setting for every object, and `over`, the rules before it, which win over it.
 */
export type Besides = { settings: ObjectSettings; over: ObjectSettings }

/** What an object no rule names takes besides its own: the setting for every object, a scene's. */
export const everyObjectBesides = (options: Options): Besides => ({
  settings: everyObjectOf(options),
  over: NO_SETTINGS,
})

/** An object's settings as the build resolves them: the rules before its own, its own, the rest. */
export const resolvedWith = (own: ObjectSettings, besides: Besides): ObjectSettings =>
  settingsOver(besides.over, settingsOver(own, besides.settings))

/** The fields of a rule `patch` changes, under the compiler's names; null takes one away. */
export function ruleFields(
  rule: JsonRecord | undefined,
  patch: ObjectPatch,
  besides: Besides,
): JsonRecord {
  const fields: JsonRecord = {}
  if (patch.includeInHlod !== undefined) fields.hlodInclude = patch.includeInHlod
  if (patch.keepAsInstance !== undefined) fields.hlodInstance = patch.keepAsInstance
  if (patch.spatiallyLoaded !== undefined) fields.spatiallyLoaded = patch.spatiallyLoaded
  if (patch.runtimeGrid !== undefined) fields.runtimeGrid = patch.runtimeGrid
  if (patch.farField !== undefined) fields.farField = patch.farField
  if (patch.drawDistance !== undefined) {
    // Ends named build on the distance there: one it does not read is put right, or set whole.
    if (patch.drawDistance)
      refuseOdd(oddDistance(rule?.drawDistance), 'drawDistance', 'min and max metres, or false')
    fields.drawDistance = writtenDistance(settingsOfRule(rule), patch.drawDistance, besides)
  }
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
  if (!isRecord(current)) {
    if (layer === null) return options
    throw new Error(`No HLOD is built: name its layers before putting ${keyText(key)} in ${layer}`)
  }
  // A form the compiler refuses still holds its rules: one is taken away, none is added.
  if (layer !== null) checkHlod(current)
  refuseOdd(oddList(current.assign), 'hlod.assign')
  const others = records(current.assign).filter(rule => !namesObject(rule.match, key))
  const assign = layer === null ? others : [{ match: matchOf(key), layer }, ...others]
  const rest = withoutKey(current, 'assign')
  return { ...options, hlod: assign.length ? { ...rest, assign } : rest }
}

/** `options` with the object's own rule holding `fields`, first so it wins. */
function withRule(options: Options, key: ObjectKey, fields: JsonRecord): Options {
  const held = options.objectSettings
  refuseOdd(oddObjectSettings(held), 'objectSettings')
  const settings = isRecord(held) ? held : {}
  const current = ownRule(options, key)
  const rule = ruleWith(current ?? { match: matchOf(key) }, fields)
  const others = records(settings.objects).filter(other => other !== current)
  return withObjectRules(options, withoutKey(settings, 'objects'), [rule, ...others])
}

/**
 * The options with one object's settings changed, as its own rules — `hlod.assign` and
 * `objectSettings.objects`, matching that object alone (`ObjectKey`).
 */
export function withObjectSettings(
  options: Options,
  key: ObjectKey,
  patch: ObjectPatch,
  besides: Besides = everyObjectBesides(options),
): Options {
  let next = options
  if (patch.hlodLayer !== undefined) next = withAssign(next, key, patch.hlodLayer)
  const fields = ruleFields(ownRule(next, key), patch, besides)
  return Object.keys(fields).length ? withRule(next, key, fields) : next
}
