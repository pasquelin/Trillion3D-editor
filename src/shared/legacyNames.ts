import { z } from 'zod'
import {
  RENAMED,
  RENAMED_VALUES as ENGINE_RENAMED_VALUES,
} from '#engine/packages/sdk-core/src/contracts/renamedNames.ts'
import { LEGACY_NAVIGATION_PRESETS } from './domain/legacyNavigationPresets'
import { isPlainRecord } from './guards'

/**
 * The names a project file was saved under before the engine and the editor gave them their own
 * words. A file saved now writes the new names; a file saved before is read as if it had, once,
 * where it is read (`model/documentNames.ts`), so a project laid down earlier opens whole, and what
 * it saves next carries the new names.
 *
 * Read by its schema (`currentNames`), as no version dates a file from before the rename: a key is
 * renamed only to one its object names, a value only to one its list takes, and only what a
 * schema says is the engine's (`engineFields`, `engineKey`) is read through the engine's tables
 * whole. What the user wrote — a script's props, a table's rows, an event's payload, any free
 * text — is never renamed, whatever words it holds.
 */

/** A table of names, each earlier one by the one it took. */
type Words = Readonly<Record<string, string>>

/** `table`'s own entry for `key`, never one its prototype holds. */
const ownOf = <T>(table: Readonly<Record<string, T>>, key: string): T | undefined =>
  Object.hasOwn(table, key) ? table[key] : undefined

/**
 * Keys: the engine's renamed settings, object fields, families and modules, read from its own
 * table in its checkout as it publishes none (docs/fr/ecarts-moteur.md « Les anciens noms des
 * réglages »), then the rows that table has not: the editor's own words, the settings it leaves
 * out, a name a setting held between two of the engine's.
 */
const RENAMED_KEYS: Words = {
  ...RENAMED.key,
  ...RENAMED.family,
  ...RENAMED.module,
  ambientOcclusionComputeSoftening: 'ambientOcclusionAsComputeSoftening',
  fogScreenSpaceScatteringMaxLuminance: 'fogScatterInScreenSpaceMaxLuminance',
  fogScreenSpaceScatteringTemporal: 'fogScatterInScreenSpaceTemporal',
  fogScreenSpaceScatteringTemporalWeight: 'fogScatterInScreenSpaceTemporalWeight',
  lightGridDebugSlice: 'lightGridHeatmapSlice',
  pathTracingDenoiserOutputVarianceTexture: 'pathTracingDenoiseKindOutputVarianceTexture',
  pathTracingDenoiserRankedLuminanceVariance: 'pathTracingDenoiseKindRankedLuminanceVariance',
  pathTracingDenoiserVarianceType: 'pathTracingDenoiseKindVarianceType',
  pathTracingTemporalDenoiserSubPixelOffset: 'pathTracingHistoryDenoiseSubPixelOffset',
  pathTracingTemporalDenoiserVisualizeWarp: 'pathTracingHistoryDenoiseVisualizeWarp',
  rectLightAtlasDebugClear: 'rectLightAtlasViewClear',
  // A model actor's ragdoll asset, under its earlier name; as a value (`LATER_NAMES`), a
  // document's kind too.
  physicsAsset: 'ragdollAsset',
}

/** The values of the engine's fields, by the key that holds them (its new name), in what is the
 *  engine's (`engineFields`): its own tables, a body's collision (its profile, its channel, what it
 *  takes part in; a ragdoll's channels it is struck by; an arm's probe channel), the view mode, a
 *  material's domain (an actor's material override may hold one). A list held under such a key
 *  has each of its words renamed. */
const RENAMED_VALUES: Readonly<Record<string, Words>> = {
  ...ENGINE_RENAMED_VALUES,
  profile: RENAMED.collisionProfile,
  channel: RENAMED.collisionChannel,
  struckBy: RENAMED.collisionChannel,
  armProbeChannel: RENAMED.collisionChannel,
  enabled: RENAMED.collisionEnabled,
  diagnosticView: RENAMED.diagnosticMode,
  domain: RENAMED.materialDomain,
}

/** The fields an engine object renamed its own way, by the key that holds it: the engine reads
 *  each apart, a field's name meaning another thing in each (`RenamedFields`). */
const OWN_FIELDS: Readonly<Record<string, Words>> = {
  collision: RENAMED.collisionField,
}

/** The records whose keys are the engine's words, not its fields, by the key that holds them: a
 *  collision's responses, a channel's name each, and the response each one answers. */
const RENAMED_RECORDS: Readonly<Record<string, { keys: Words; values: Words }>> = {
  responses: { keys: RENAMED.collisionChannel, values: RENAMED.collisionResponse },
}

/** The editor's own words a list of its schemas took: an actor's kind, an avatar file's format
 *  and a ragdoll asset file's format (a document's kind is `RENAMED_KEYS`' row), a navigation
 *  preset's id. */
const EDITOR_VALUES: Words = {
  springArm: 'armCamera',
  'trillion3d-pawn': 'trillion3d-avatar',
  'trillion3d.physicsAsset': 'trillion3d.ragdollAsset',
  ...LEGACY_NAVIGATION_PRESETS,
}

/** Each field's names before, by its name now (`RENAMED_KEYS` read backwards). */
export const FORMER_NAMES: ReadonlyMap<string, readonly string[]> = (() => {
  const formers = new Map<string, string[]>()
  for (const [old, name] of Object.entries(RENAMED_KEYS)) {
    const known = formers.get(name)
    if (known) known.push(old)
    else formers.set(name, [old])
  }
  return formers
})()

/** Every name an earlier name may have taken, whatever it named: what a value of one of the
 *  editor's lists (an enum, a literal) is renamed to, where that list takes exactly one of them. */
const LATER_NAMES: ReadonlyMap<string, readonly string[]> = (() => {
  const later = new Map<string, Set<string>>()
  const tables = [
    RENAMED_KEYS,
    ...Object.values(RENAMED_VALUES),
    RENAMED.sceneTexture,
    EDITOR_VALUES,
  ]
  for (const table of tables)
    for (const [old, name] of Object.entries(table)) {
      const names = later.get(old)
      if (names) names.add(name)
      else later.set(old, new Set([name]))
    }
  return new Map([...later].map(([old, names]) => [old, [...names]]))
})()

/** What a schema says it holds of the engine's names (`engineFields`, `engineKey`). */
type Naming = { holds: 'fields' | 'key' }
const NAMING = z.registry<Naming>()

/** `schema` marked as holding `holds`: a copy, so the schema itself, used elsewhere, says
 *  nothing. */
function marked<T extends z.ZodType>(schema: T, holds: Naming['holds']): T {
  const copy = schema.clone()
  NAMING.add(copy, { holds })
  return copy
}

/**
 * `schema`, whose whole value is the engine's by its own names — a family's fields, a body's
 * options, the modules' switches, the compiler's settings —: read under the names they hold now,
 * keys and values, at every depth (`currentNames`).
 */
export const engineFields = <T extends z.ZodType>(schema: T): T => marked(schema, 'fields')

/** `schema`, a text that is the name of an engine's field (a track's field): read under its new
 *  name (`currentNames`). */
export const engineKey = <T extends z.ZodType>(schema: T): T => marked(schema, 'key')

/** `word` under the name `table` gives it; anything else as it came. */
const renamedWord = (table: Words, word: string): string => ownOf(table, word) ?? word

/** `held`, saved under the key `name` (its name now), with the names it holds renamed: a word of
 *  its values, each word of a list of them, a record of the engine's words (`RENAMED_RECORDS`). */
function namedValue(name: string, held: unknown): unknown {
  const values = ownOf(RENAMED_VALUES, name)
  if (values && typeof held === 'string') return renamedWord(values, held)
  if (values && Array.isArray(held)) return namedItems(held, item => namedValue(name, item))
  const words = ownOf(RENAMED_RECORDS, name)
  if (words && isPlainRecord(held))
    return namedFields(held, (key, answer) => [
      renamedWord(words.keys, key),
      typeof answer === 'string' ? renamedWord(words.values, answer) : answer,
    ])
  return withCurrentFields(held, ownOf(OWN_FIELDS, name))
}

/**
 * `list` with each item through `named`; `list` itself where none changed: what renames nothing
 * copies nothing.
 */
function namedItems(list: readonly unknown[], named: (item: unknown, at: number) => unknown) {
  let copy: unknown[] | undefined
  list.forEach((item, at) => {
    const next = named(item, at)
    if (!copy && next === item) return
    copy ??= list.slice(0, at)
    copy.push(next)
  })
  return copy ?? list
}

/**
 * `record` with each key under the name `field` gives it and its value through it; `record` itself
 * where none changed. A key renamed to one the record holds too is left out: the new one holds.
 * Built from its entries, so a key saved as `__proto__` stays a key and never sets the prototype.
 */
function namedFields(
  record: Readonly<Record<string, unknown>>,
  field: (key: string, held: unknown) => readonly [name: string, value: unknown],
): Readonly<Record<string, unknown>> {
  const keys = Object.keys(record)
  let named: [string, unknown][] | undefined
  keys.forEach((key, at) => {
    const held = record[key]
    const [name, next] = field(key, held)
    // An old name saved beside its new one is left out: the new one holds.
    const dropped = name !== key && Object.hasOwn(record, name)
    if (!named && !dropped && name === key && next === held) return
    named ??= keys.slice(0, at).map((kept): [string, unknown] => [kept, record[kept]])
    if (!dropped) named.push([name, next])
  })
  return named ? Object.fromEntries(named) : record
}

const renamedKey = (key: string): string | undefined => ownOf(RENAMED_KEYS, key)

/** `value`, the engine's whole (`engineFields`), with every key and value of its tables renamed,
 *  at every depth; its own keys first by `fields`, where its object renamed them its own way
 *  (`OWN_FIELDS`). */
function withCurrentFields(value: unknown, fields?: Words): unknown {
  if (Array.isArray(value)) return namedItems(value, item => withCurrentFields(item))
  if (!isPlainRecord(value)) return value
  return namedFields(value, (key, held) => {
    const name = (fields && ownOf(fields, key)) ?? renamedWord(RENAMED_KEYS, key)
    return [name, namedValue(name, held)]
  })
}

type Schema = z.core.$ZodType
// `as`: the editor's schemas are made of zod's own types, which `$ZodTypes` lists by kind.
const defOf = (schema: Schema) => (schema as z.core.$ZodTypes)._zod.def
// `as`: a lazy schema's own; its inner schema is made once and kept, so it is the same each time.
const lazyInner = (schema: Schema): Schema => (schema as z.core.$ZodLazy)._zod.innerType

/** Each schema's naming, kept: the registry's own read walks a copy's parents and allocates, and
 *  a schema is marked once, as it is made (`marked`), before anything reads it. */
const namings = new WeakMap<Schema, Naming['holds'] | null>()

function namingOf(schema: Schema): Naming['holds'] | undefined {
  let naming = namings.get(schema)
  if (naming === undefined) {
    naming = NAMING.get(schema)?.holds ?? null
    namings.set(schema, naming)
  }
  return naming ?? undefined
}

/** What a pipe reads its value as: its first schema, or what follows a step that rewrites the raw
 *  value first (`z.preprocess`), whose own schema says nothing of what it is handed. */
function pipedOf(def: z.core.$ZodPipeDef): Schema {
  return defOf(def.in).type === 'transform' ? def.out : def.in
}

/** The schema a value is checked by under its wrappers: optional, defaulted, lazy, piped. */
function coreOf(schema: Schema): Schema {
  const def = defOf(schema)
  switch (def.type) {
    case 'optional':
    case 'nullable':
    case 'default':
    case 'prefault':
    case 'nonoptional':
    case 'readonly':
    case 'catch':
      return coreOf(def.innerType)
    case 'lazy':
      return coreOf(lazyInner(schema))
    case 'pipe':
      return coreOf(pipedOf(def))
    default:
      return schema
  }
}

/** The values a schema takes and no other (a literal, an enum), or null for any. */
function fixedValues(schema: Schema): readonly unknown[] | null {
  const def = defOf(coreOf(schema))
  if (def.type === 'enum') return Object.values(def.entries)
  if (def.type === 'literal') return def.values
  return null
}

/** Whether `schema` takes `text` as it is: any text, or one of its own words. */
function takesText(schema: Schema, text: string): boolean {
  if (namingOf(schema)) return true
  const core = coreOf(schema)
  const def = defOf(core)
  switch (def.type) {
    case 'string':
    case 'template_literal':
    case 'unknown':
    case 'any':
    case 'custom':
      return true
    case 'enum':
      return Object.values(def.entries).includes(text)
    case 'literal':
      return def.values.includes(text)
    case 'union':
      return def.options.some(option => takesText(option, text))
    default:
      return false
  }
}

/** `text` under the one later name `takes` takes, where it does not take `text` itself. */
function laterName(text: string, takes: (name: string) => boolean): string {
  if (takes(text)) return text
  const names = (LATER_NAMES.get(text) ?? []).filter(takes)
  return names.length === 1 && names[0] !== undefined ? names[0] : text
}

/** The actions' domains renamed since, each earlier one by the one it took: these alone, so that
 *  no word another table renames makes an action of a name nobody gave one. */
const RENAMED_ACTION_DOMAINS: Words = {
  physicsAsset: 'ragdollAsset',
}

/**
 * The action `name` — `domain.verb`, or its tool name `domain_verb` — under the name it took where
 * its domain was renamed since (`physicsAsset.create` is `ragdollAsset.create`) and `known` knows
 * it; `name` itself otherwise: what an agent or a saved binding still sends is run as it was meant.
 */
export function currentActionName(name: string, known: (name: string) => boolean): string {
  if (known(name)) return name
  const at = name.search(/[._]/)
  const domain = at > 0 ? ownOf(RENAMED_ACTION_DOMAINS, name.slice(0, at)) : undefined
  const later = domain === undefined ? undefined : `${domain}.${name.slice(at + 1)}`
  return later !== undefined && known(later) ? later : name
}

/** Whether nothing a schema holds is a name to read again: no object, no list of words, no part
 *  of the engine's. Kept by schema; a schema met again while its own answer is worked out is taken
 *  as such for that answer, kept only where it was the one asked. */
const inertSchemas = new WeakMap<Schema, boolean>()

function isInert(schema: Schema, pending = new Set<Schema>()): boolean {
  const known = inertSchemas.get(schema)
  if (known !== undefined) return known
  if (pending.has(schema)) return true
  pending.add(schema)
  const inert = namingOf(schema) === undefined && partsInert(schema, pending)
  pending.delete(schema)
  // False holds whatever was assumed; true only where nothing above was assumed.
  if (!inert || pending.size === 0) inertSchemas.set(schema, inert)
  return inert
}

function partsInert(schema: Schema, pending: Set<Schema>): boolean {
  const def = defOf(schema)
  const inert = (part: Schema | undefined) => part === undefined || isInert(part, pending)
  switch (def.type) {
    case 'object':
    case 'enum':
    case 'literal':
    case 'intersection':
      return false
    case 'record':
      return fixedValues(def.keyType) === null && inert(def.valueType)
    case 'array':
      return inert(def.element)
    case 'tuple':
      return def.items.every(item => inert(item)) && inert(def.rest ?? undefined)
    case 'union':
      return def.options.every(option => inert(option))
    case 'optional':
    case 'nullable':
    case 'default':
    case 'prefault':
    case 'nonoptional':
    case 'readonly':
    case 'catch':
      return inert(def.innerType)
    case 'lazy':
      return inert(lazyInner(schema))
    case 'pipe':
      return inert(pipedOf(def))
    default:
      return true
  }
}

/** A record of an object schema's, each key renamed to one its shape names, each value read by
 *  its field's schema; past the shape, by its catch-all, whose keys are the engine's where it
 *  is. */
function namedObject(def: z.core.$ZodObjectDef, record: Readonly<Record<string, unknown>>) {
  const { shape, catchall } = def
  const engineKeys = catchall !== undefined && namingOf(catchall) === 'fields'
  return namedFields(record, (key, held) => {
    const own = Object.hasOwn(shape, key) ? key : undefined
    const later = own ? undefined : renamedKey(key)
    const name = own ?? (later !== undefined && Object.hasOwn(shape, later) ? later : undefined)
    const field = name === undefined ? undefined : shape[name]
    if (name !== undefined && field !== undefined) return [name, currentNames(field, held)]
    if (catchall === undefined) return [key, held]
    return [engineKeys && later !== undefined ? later : key, currentNames(catchall, held)]
  })
}

/** A record of a record schema's: its keys renamed only where they are words of a list (an enum),
 *  free keys — names the user gave — kept; each value read by the record's schema of values. */
function namedRecord(def: z.core.$ZodRecordDef, record: Readonly<Record<string, unknown>>) {
  const words = fixedValues(def.keyType) !== null
  return namedFields(record, (key, held) => [
    words ? laterName(key, name => takesText(def.keyType, name)) : key,
    currentNames(def.valueType, held),
  ])
}

/** Whether a record may be of an object schema by its words: each field of a fixed value it holds
 *  holds one of them. */
function fits(schema: Schema, record: Readonly<Record<string, unknown>>): boolean {
  const def = defOf(coreOf(schema))
  if (def.type !== 'object') return true
  return Object.entries(def.shape).every(([key, field]) => {
    const values = Object.hasOwn(record, key) ? fixedValues(field) : null
    return values === null || values.includes(record[key])
  })
}

/** The option of a union `value` is read by: the one its discriminator names (renamed since, the
 *  one its new name names), else the first of its shape. */
function optionOf(def: z.core.$ZodUnionDef, value: unknown): Schema | undefined {
  const typeOf = (option: Schema) => defOf(coreOf(option)).type
  if (Array.isArray(value))
    return def.options.find(option => ['array', 'tuple'].includes(typeOf(option)))
  if (!isPlainRecord(value)) return undefined
  const records = def.options.filter(option =>
    ['object', 'record', 'intersection', 'union'].includes(typeOf(option)),
  )
  const key = 'discriminator' in def && typeof def.discriminator === 'string' && def.discriminator
  if (!key) return records.find(option => fits(option, value)) ?? records[0]
  const held = value[key]
  const naming = (word: unknown) =>
    records.find(option => {
      const object = defOf(coreOf(option))
      const field = object.type === 'object' ? object.shape[key] : undefined
      return field !== undefined && (fixedValues(field) ?? []).includes(word)
    })
  if (typeof held !== 'string') return naming(held)
  return naming(laterName(held, name => naming(name) !== undefined))
}

/**
 * `value`, as a file or an agent gave it, under the names `schema` holds now: a key renamed to the
 * one its object names (its earlier name left out where both were written), a word of a list
 * (an enum, a literal, a union's discriminator) renamed to the one its list takes, and what a
 * schema says is the engine's (`engineFields`, `engineKey`) read through the engine's tables; free
 * keys and free text as they were. Never mutated, and itself, as each record and list in it, where
 * nothing in it was renamed.
 */
export function currentNames(schema: Schema, value: unknown): unknown {
  const naming = namingOf(schema)
  if (naming === 'fields') return withCurrentFields(value)
  if (naming === 'key') return typeof value === 'string' ? renamedWord(RENAMED_KEYS, value) : value
  if (value === undefined || value === null || isInert(schema)) return value
  const def = defOf(schema)
  switch (def.type) {
    case 'enum':
    case 'literal':
      return typeof value === 'string' ? laterName(value, name => takesText(schema, name)) : value
    case 'object':
      return isPlainRecord(value) ? namedObject(def, value) : value
    case 'record':
      return isPlainRecord(value) ? namedRecord(def, value) : value
    case 'array':
      return Array.isArray(value)
        ? namedItems(value, item => currentNames(def.element, item))
        : value
    case 'tuple':
      return Array.isArray(value)
        ? namedItems(value, (item, at) => {
            const field = def.items[at] ?? def.rest
            return field ? currentNames(field, item) : item
          })
        : value
    case 'union': {
      if (typeof value === 'string') return laterName(value, name => takesText(schema, name))
      const option = optionOf(def, value)
      return option ? currentNames(option, value) : value
    }
    case 'intersection':
      return currentNames(def.right, currentNames(def.left, value))
    case 'optional':
    case 'nullable':
    case 'default':
    case 'prefault':
    case 'nonoptional':
    case 'readonly':
    case 'catch':
      return currentNames(def.innerType, value)
    case 'lazy':
      return currentNames(lazyInner(schema), value)
    case 'pipe':
      return currentNames(pipedOf(def), value)
    default:
      return value
  }
}
