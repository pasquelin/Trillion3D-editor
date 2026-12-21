import { z } from 'zod'
import { isPlainRecord, isRecord, messageOf } from '@shared/guards'
import { clamp } from '@shared/numeric'
import { keptOnce } from '@shared/promises'
import { listeners } from '@/helpers/listeners'

/** The engine's classes whose fields its schema lists (`objects.<class>`). */
export const EngineObjectClass = z.enum([
  'material',
  'light',
  'object',
  'body',
  'physicsWorld',
  'character',
  'vehicle',
  'streamingSource',
])
export type EngineObjectClass = z.infer<typeof EngineObjectClass>

/**
 * The engine's settings surface (`public/engine/schema.json`, written by `scripts/engine-schema.ts`
 * from the engine's own tables): what the settings windows draw and what agents read.
 */

export type FieldSchema = {
  type?: 'boolean' | 'number' | 'integer' | 'string' | 'object' | 'array'
  /** A colour a person picks (`color`), or a coefficient or scale per channel (`linear-rgb`). */
  format?: 'color' | 'linear-rgb'
  /**
   * The unit the engine counts it in (its `SettingUnit`: `metres`, `seconds`, `radians`…), none for
   * a factor or a count; a form shows and takes an angle counted in radians in degrees.
   */
  unit?: string
  description?: string
  default?: unknown
  minimum?: number
  maximum?: number
  exclusiveMinimum?: number
  exclusiveMaximum?: number
  /** The notch a control moves by, where the form's own share of the span is too coarse. */
  step?: number
  enum?: unknown[]
  /** A field the engine reads but never takes a write of (a material's `domain`, set as it is made). */
  readOnly?: boolean
  /** An object's field the engine may leave unset, working its value out itself (`UNSET_FIELDS`). */
  nullable?: boolean
  /**
   * Left unwritten, the field takes its parent's value, not a default of its own (a load priority,
   * `loadPriorityOf`: 128 is the root's alone): a row says so where it holds none (`engineDefaults`).
   */
  inherited?: boolean
  /**
   * `null` is a value of the field's own, the engine's « none », apart from its default, as its
   * declaration says (`pnpm engine:schema`): a vehicle's `limitedSlip`, an open differential, 1.4
   * by default. A form offers it beside the number; written whole, it is kept.
   */
  none?: boolean
  properties?: Record<string, FieldSchema>
  anyOf?: FieldSchema[]
  /**
   * The number each word of a scale stands for, beside its `anyOf` of a number or one of those words
   * (a load priority: `high` 64, from the engine's `LOAD_PRIORITY`): a form shows a word as its number.
   */
  marks?: Record<string, number>
  items?: FieldSchema
  minItems?: number
  maxItems?: number
  /**
   * A list of items holding fields that a form draws item by item, each a section of its fields
   * (`pnpm engine:schema` marks a vehicle's differentials, anti-roll bars and wheels' own specs);
   * any other list is written as JSON.
   */
  itemized?: boolean
}

type SettingFamily = {
  name: string
  member: string
  group: string | null
  /**
   * The engine module through which alone the family acts (`EngineModule`'s name): while the
   * project switches it off, nothing the family holds changes an image, so it is neither shown
   * nor written. None for a family of no module.
   */
  module?: string
  fields: Record<string, FieldSchema>
}

export type CollisionProfile = {
  enabled?: string
  channel?: string
  responses?: Record<string, string>
}
export type CollisionSchema = {
  channels: string[]
  /** The engine's own eight channels, the ones shown by name. */
  engineChannels: string[]
  profiles: Record<string, CollisionProfile>
  /** The profile a body that names none is made with. */
  defaultProfiles: Record<'static' | 'dynamic' | 'kinematic' | 'sensor', string>
  responses: string[]
  enabled: string[]
  shapes: string[]
}

/**
 * The engine's defaults by object type (`Material`, `Light`, `Mesh`…): the plain kind's rows, then
 * each kind's where they differ; a colour as its linear `[r, g, b]` (`format: 'color'`), `null`
 * where the engine derives the value.
 */
export type ObjectDefaults = {
  types: Record<string, { plain: string | null; kinds: string[] }>
  defaults: {
    type: string
    kind?: string
    field: string
    default: unknown
    /** Where `default` is null because the engine derives it: what a fresh object gets. */
    resolved?: unknown
    format?: string
  }[]
  /** Each type's fields as the engine reads and writes them by name (`Fields`): their type, unit
   *  and bounds, the engine's own rules. */
  fields?: Record<string, Record<string, FieldSchema>>
  /** What each kind of material reads of its type's fields (`parameters`), and the fields no pass
   *  draws, with why (`notDrawn`). */
  reads?: {
    Material?: {
      kinds: Record<string, { parameters: string[] }>
      notDrawn?: Record<string, string>
    }
  }
}

/**
 * A module of the engine (`ENGINE_MODULES`): a whole feature a project switches on or off. `summary`
 * is the engine's one English sentence, what the list shows where no word of the editor's is.
 */
export type EngineModule = {
  name: string
  summary: string
  /** The modules it needs: each one runs whenever this one does. */
  requires: string[]
  /** Its sub-features, each switched alone. */
  parts: string[]
  /** Whether it runs when no source holds a word for it. */
  enabledByDefault: boolean
}

/** A field a camera's post-process may set: its world family, its blend, the world's field. */
export type CameraPostField = { family: string; blend: 'lerp' | 'set'; property: FieldSchema }

export type EngineSchema = {
  families: SettingFamily[]
  world: Record<string, FieldSchema>
  quality: {
    presets: string[]
    groups: string[]
    levels: string[]
    resolutionModes: string[]
    /** Each resolution mode's share of the display per axis, by the mode (`RESOLUTION_MODES`): a
     *  mode is nothing but its share. */
    resolutionShares: Record<string, number>
    /** What each level of each group writes over the defaults (`QUALITY_LEVELS`), by setting. */
    levelWrites?: Record<string, Record<string, Record<string, unknown>>>
  }
  diagnostics: { mode: string; group: string; available: boolean; reason?: string }[]
  compiler: { properties: Record<string, FieldSchema>; description?: string }
  tools: { name: string; description?: string }[]
  /** The file of the fields' English sentences, beside this one (`loadEngineDescriptions`). */
  descriptions?: string
  objects: Record<EngineObjectClass, Record<string, FieldSchema>>
  /** Each kind of vehicle: the machine it starts as (`VEHICLE_SPECS`), and the fields it never
   *  reads, with why (`VEHICLE_UNREAD_OPTIONS`); the engine refuses them on it. */
  vehicleKinds: Record<string, VehicleKind>
  /** What a fresh object of each type and kind holds (`OBJECT_DEFAULTS_SCHEMA`). */
  objectDefaults?: ObjectDefaults
  /** A ragdoll's asset part, its controls, a part's controls, a recovery, the budget
   *  (`RAGDOLL_SCHEMA`). */
  ragdoll: Record<string, Record<string, FieldSchema>>
  /** The world's settings a camera's own post-process may set (`CAMERA_POST_PROCESS_SCHEMA`): each
   *  its family (`display` for the vignette and sharpening), how a weight under 1 takes it, and the
   *  world's field. */
  cameraPostProcess: Record<string, CameraPostField>
  sky: Record<
    'atmosphere' | 'sun' | 'skyLight' | 'heightFog' | 'clouds',
    Record<string, FieldSchema>
  >
  collision: CollisionSchema
  /** Every module of the engine, in its table's order: what the module manager lists. */
  modules: EngineModule[]
}

export type VehicleKind = {
  defaults: Record<string, unknown>
  ignored: Record<string, string>
}

let loaded: EngineSchema | null = null
/** Why the last read of the schema failed, while none has succeeded since. */
let failed: unknown = null
const published = listeners()

function publish(schema: EngineSchema): void {
  loaded = schema
  failed = null
  published.emit()
}

/**
 * The schema, for a check that cannot wait: else asked for, and refused — while it is on its way,
 * or with why it could not be read last time.
 */
export function requireEngineSchema(): EngineSchema {
  if (loaded) return loaded
  // Said by the next call: this one cannot wait for it.
  void loadEngineSchema().catch(() => undefined)
  throw new Error(
    failed === null
      ? 'The engine schema is still loading: call again in a moment'
      : `The engine schema could not be read: ${messageOf(failed)}`,
  )
}

/** Where the schema is served, beside the engine: in the editor and in an exported game alike. */
export const ENGINE_SCHEMA_PATH = 'engine/schema.json'

/** Read once it succeeds: a fetch that failed is tried again by the next caller. */
export const loadEngineSchema = keptOnce(() =>
  readEngineSchema().catch((error: unknown) => {
    failed = error
    throw error
  }),
)

async function readEngineSchema(): Promise<EngineSchema> {
  const response = await fetch(`${import.meta.env.BASE_URL}${ENGINE_SCHEMA_PATH}`)
  if (!response.ok) throw new Error('The engine schema is missing: run `pnpm engine:schema`')
  const schema: EngineSchema = await response.json()
  // One written before a class was listed: said here, once, not as an empty form or a TypeError.
  // An old file may hold no objects at all.
  const unlisted = EngineObjectClass.options.filter(name => !schema.objects?.[name])
  if (unlisted.length)
    throw new Error(`The engine schema lists no ${unlisted.join(', ')}: run \`pnpm engine:schema\``)
  // One written before the modules were listed: the module manager would list none.
  if (!Array.isArray(schema.modules))
    throw new Error('The engine schema lists no modules: run `pnpm engine:schema`')
  // The engine's `prepare` defaults to `slice`, but the editor compiles whole models, in the
  // page and on the bridge alike (`pageOptions`): the form shows the default the editor applies.
  const scope = schema.compiler.properties.scope
  if (scope) scope.default = 'full'
  publish(schema)
  return schema
}

const Descriptions = z.record(z.string(), z.string())

/** What writing settings reads of a field's schema: its default. */
const DefaultOf = z.object({ default: z.unknown().optional() })

/**
 * What writing settings on a world reads of the engine's schema (`applyEngineSettings`): the
 * families and their fields, the world's own fields, the physics world's — checked where the
 * schema crosses the network alone, in an exported game (`player.ts`).
 */
export const SettingsSchema = z.object({
  families: z.array(
    z.object({
      name: z.string(),
      member: z.string(),
      group: z.string().nullable(),
      fields: z.record(z.string(), DefaultOf),
    }),
  ),
  world: z.record(z.string(), DefaultOf),
  objects: z.object({ physicsWorld: z.record(z.string(), DefaultOf) }),
})
export type SettingsSchema = z.infer<typeof SettingsSchema>

/**
 * The schema with the fields' English sentences set back where they stood: fetched apart, the
 * start does without them, and asked by what reads them — a form falling back on them
 * (`wantEngineDescriptions`), an agent (`engine.schema`).
 */
export const loadEngineDescriptions = keptOnce(async (): Promise<EngineSchema> => {
  const schema = await loadEngineSchema()
  if (!schema.descriptions) return schema
  const response = await fetch(`${import.meta.env.BASE_URL}engine/${schema.descriptions}`)
  if (!response.ok) throw new Error('The engine descriptions are missing: run `pnpm engine:schema`')
  const described = withDescriptions(schema, Descriptions.parse(await response.json()))
  publish(described)
  return described
})

let descriptionsWanted = false

/** Called by what draws an engine field's explanation: the forms redraw when the sentences land. */
export function wantEngineDescriptions(): void {
  if (descriptionsWanted) return
  descriptionsWanted = true
  loadEngineDescriptions().catch((error: unknown) => {
    descriptionsWanted = false
    console.warn('[trillion3d-editor] the engine descriptions could not be loaded', error)
  })
}

/** `schema` again, each sentence of `texts` set on the object at its path (`families/3/fields/x`). */
function withDescriptions(schema: EngineSchema, texts: Record<string, string>): EngineSchema {
  const described = structuredClone(schema)
  for (const [path, text] of Object.entries(texts)) {
    const target = path
      .split('/')
      .reduce<unknown>((at, key) => (isRecord(at) ? at[key] : undefined), described)
    if (isRecord(target)) target.description = text
  }
  return described
}

/** The schema once loaded, for code that runs after start-up (`main.tsx` loads it early). */
export const engineSchema = (): EngineSchema | null => loaded

/** Hears each schema loaded: the bare one at start, then the one with its sentences. */
export const onEngineSchema = published.on

/**
 * The family a setting field belongs to, and so the world member that writes it. Its own fields
 * alone, here and in `settingField`: `constructor` or `toString`, every object's, is no setting.
 */
export function familyOf(
  schema: Pick<EngineSchema, 'families'>,
  field: string,
): SettingFamily | undefined {
  return schema.families.find(family => Object.hasOwn(family.fields, field))
}

/** Every setting field with its schema, family fields and world options together. */
export function settingField(
  schema: Pick<EngineSchema, 'families' | 'world'>,
  field: string,
): FieldSchema | undefined {
  const family = familyOf(schema, field)
  if (family) return family.fields[field]
  return Object.hasOwn(schema.world, field) ? schema.world[field] : undefined
}

/**
 * Refuses a field `fields` lacks or a value out of its bounds, naming them; null goes through, as
 * a field sent back to its default. `noun` says what a field is: « a ragdoll control ».
 */
export function checkValues(
  values: Record<string, unknown>,
  fields: Record<string, FieldSchema>,
  noun: string,
): void {
  const problem = fieldsProblem(values, fields, `is no ${noun}`, false)
  if (problem) throw new Error(problem)
}

/**
 * The first of `values` that `fields` refuses, as `<field> <why>`: one they do not name is
 * `unnamed`, followed by the names they hold.
 */
function fieldsProblem(
  values: Record<string, unknown>,
  fields: Record<string, FieldSchema>,
  unnamed: string,
  inList: boolean,
): string | null {
  for (const [field, value] of Object.entries(values)) {
    // Its own fields alone: `constructor` or `toString`, every object's, is none of them.
    const schema = Object.hasOwn(fields, field) ? fields[field] : undefined
    const problem = schema
      ? checkValue(schema, value, inList)
      : `${unnamed}: ${Object.keys(fields).join(', ')}`
    if (problem) return `${field} ${problem}`
  }
  return null
}

/**
 * Why a value is not one a field takes: a `code` and its `bound` (the choices, the number it fell
 * short of) for a screen to say in the reader's words, and the reason in English (`text`) for an
 * agent, and for what only a sentence can say (a list, a record: code `other`).
 */
export type Refusal = {
  code:
    'choice' | 'boolean' | 'number' | 'whole' | 'min' | 'above' | 'max' | 'below' | 'text' | 'other'
  bound?: string | number
  text: string
}

type Coded = Exclude<Refusal['code'], 'other'>

/** Each coded refusal: its key in the reader's words, and its sentence in English. */
const REFUSALS: Record<Coded, { key: string; english: (bound?: string | number) => string }> = {
  choice: { key: 'settings.refusal.choice', english: bound => `must be one of ${bound}` },
  boolean: { key: 'settings.refusal.boolean', english: () => 'must be true or false' },
  number: { key: 'settings.refusal.number', english: () => 'must be a number' },
  whole: { key: 'settings.refusal.whole', english: () => 'must be a whole number' },
  min: { key: 'settings.refusal.min', english: bound => `must be at least ${bound}` },
  above: { key: 'settings.refusal.above', english: bound => `must be above ${bound}` },
  max: { key: 'settings.refusal.max', english: bound => `must be at most ${bound}` },
  below: { key: 'settings.refusal.below', english: bound => `must be below ${bound}` },
  text: { key: 'settings.refusal.text', english: () => 'must be text' },
}

/** A coded refusal, its English sentence said from its code. */
const refused = (code: Coded, bound?: string | number): Refusal => ({
  code,
  ...(bound === undefined ? {} : { bound }),
  text: REFUSALS[code].english(bound),
})

/** A refusal in the reader's words; the engine's own sentence where only a sentence can say it. */
export function refusalSentence(
  { code, bound, text }: Refusal,
  t: (key: string, values: { bound?: string | number }) => string,
): string {
  return code === 'other' ? text : t(REFUSALS[code].key, { bound })
}

/** Whether `value` is of the kind `schema` holds, whatever its bounds, names, items or fields: a
 *  number for a number, a word for a word, a list for a list, a record for a record. */
const kindHolds = (schema: FieldSchema, value: unknown) =>
  schema.type === 'number' || schema.type === 'integer'
    ? typeof value === 'number'
    : schema.type === 'string' || schema.enum
      ? typeof value === 'string'
      : schema.type === 'boolean'
        ? typeof value === 'boolean'
        : schema.type === 'array'
          ? Array.isArray(value)
          : schema.type === 'object' || schema.properties
            ? isPlainRecord(value)
            : false

/**
 * Whether `value` is one the field takes; the refusal when it is not. A null is the field's
 * default, taken back — but not in a list (`inList`), where there is none to go back to, unless it
 * is the field's « none » (`none`).
 */
export function valueRefusal(schema: FieldSchema, value: unknown, inList = false): Refusal | null {
  const other = (text: string): Refusal => ({ code: 'other', text })
  if (value === null) return inList && schema.none !== true ? other('must not be null') : null
  // A field of several kinds (a load priority: a number or a word) takes what one of them takes;
  // refused, it says why in the words of the kind the value has.
  if (schema.anyOf) {
    const refusals = schema.anyOf.map(one => valueRefusal(one, value, inList))
    if (refusals.some(refusal => refusal === null)) return null
    const own = schema.anyOf.findIndex(one => kindHolds(one, value))
    return refusals[own < 0 ? 0 : own]
  }
  if (schema.enum)
    return schema.enum.includes(value) ? null : refused('choice', schema.enum.join(', '))
  if (schema.type === 'boolean') return typeof value === 'boolean' ? null : refused('boolean')
  if (schema.type === 'number' || schema.type === 'integer') {
    if (typeof value !== 'number' || !Number.isFinite(value)) return refused('number')
    if (schema.type === 'integer' && !Number.isInteger(value)) return refused('whole')
    if (schema.minimum !== undefined && value < schema.minimum)
      return refused('min', schema.minimum)
    if (schema.exclusiveMinimum !== undefined && value <= schema.exclusiveMinimum)
      return refused('above', schema.exclusiveMinimum)
    if (schema.maximum !== undefined && value > schema.maximum)
      return refused('max', schema.maximum)
    if (schema.exclusiveMaximum !== undefined && value >= schema.exclusiveMaximum)
      return refused('below', schema.exclusiveMaximum)
    return null
  }
  if (schema.type === 'string') return typeof value === 'string' ? null : refused('text')
  const sentence =
    schema.type === 'array'
      ? listProblem(schema, value)
      : schema.type === 'object' || schema.properties
        ? recordProblem(schema, value, inList)
        : null
  return sentence === null ? null : other(sentence)
}

/** How far inside an open end of a number the nearest value it takes stands (`takenNumber`). */
const INSIDE = 0.0001

/**
 * The number nearest `value` that `schema` takes (`valueRefusal`): whole for an integer, within its
 * ends — an open one stepped inside, by a whole for an integer, else by a ten-thousandth. What a key
 * of an engine field holds, dragged or typed past what its field takes.
 */
export function takenNumber(schema: FieldSchema, value: number): number {
  const whole = schema.type === 'integer'
  const inside = whole ? 1 : INSIDE
  // An integer's ends brought onto whole numbers, inward.
  const up = (end: number) => (whole ? Math.ceil(end) : end)
  const down = (end: number) => (whole ? Math.floor(end) : end)
  // An end left unset is no end: an infinity, which rounding and stepping inside keep.
  const {
    minimum = -Infinity,
    maximum = Infinity,
    exclusiveMinimum = -Infinity,
    exclusiveMaximum = Infinity,
  } = schema
  const lowest = Math.max(up(minimum), down(exclusiveMinimum) + inside)
  const highest = Math.min(down(maximum), up(exclusiveMaximum) - inside)
  return clamp(whole ? Math.round(value) : value, lowest, highest)
}

/** The reason in English `valueRefusal` gives, for an agent; null when the value is taken. */
export function checkValue(schema: FieldSchema, value: unknown, inList = false): string | null {
  return valueRefusal(schema, value, inList)?.text ?? null
}

/** Why a list is not one `schema` takes: its length, or an item of it. */
function listProblem(schema: FieldSchema, value: unknown): string | null {
  if (!Array.isArray(value)) return 'must be a list'
  if (schema.minItems !== undefined && value.length < schema.minItems)
    return `must hold at least ${schema.minItems} items`
  if (schema.maxItems !== undefined && value.length > schema.maxItems)
    return `must hold at most ${schema.maxItems} items`
  const { items } = schema
  if (!items) return null
  for (const [at, item] of value.entries()) {
    const problem = checkValue(items, item, true)
    if (problem) return `item ${at} ${problem}`
  }
  return null
}

/**
 * Why a record is not one `schema` takes: a field of it. Where the schema names its fields, one it
 * does not name is refused, as `checkValues` refuses a setting; an open record is the engine's.
 */
function recordProblem(schema: FieldSchema, value: unknown, inList: boolean): string | null {
  if (!isPlainRecord(value)) return 'must be a record'
  const { properties } = schema
  return properties ? fieldsProblem(value, properties, 'is not one of its fields', inList) : null
}
