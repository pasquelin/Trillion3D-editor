import { z } from 'zod'
import { isRecord } from '@shared/guards'
import { keptOnce } from '@shared/promises'
import { listeners } from '@/helpers/listeners'

/**
 * The engine's settings surface (`public/engine/schema.json`, written by `scripts/engine-schema.ts`
 * from the engine's own tables): what the settings windows draw and what agents read.
 */

export type FieldSchema = {
  type?: 'boolean' | 'number' | 'integer' | 'string' | 'object' | 'array'
  /** `angle`: a number the engine counts in radians, which a form shows and takes in degrees. */
  format?: 'color' | 'angle'
  description?: string
  default?: unknown
  minimum?: number
  maximum?: number
  exclusiveMinimum?: number
  /** The notch a control moves by, where the form's own share of the span is too coarse. */
  step?: number
  enum?: unknown[]
  properties?: Record<string, FieldSchema>
  anyOf?: FieldSchema[]
  items?: FieldSchema
  minItems?: number
  maxItems?: number
}

type SettingFamily = {
  name: string
  member: string
  group: string | null
  fields: Record<string, FieldSchema>
}

export type CollisionProfile = {
  enabled?: string
  objectType?: string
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
    /** What each level of each group writes over the defaults (`QUALITY_LEVELS`), by setting. */
    levelWrites?: Record<string, Record<string, Record<string, unknown>>>
  }
  diagnostics: { mode: string; group: string; available: boolean; reason?: string }[]
  compiler: { properties: Record<string, FieldSchema>; description?: string }
  tools: { name: string; description?: string }[]
  /** The file of the fields' English sentences, beside this one (`loadEngineDescriptions`). */
  descriptions?: string
  objects: Record<
    'material' | 'light' | 'object' | 'body' | 'physicsWorld' | 'character' | 'vehicle',
    Record<string, FieldSchema>
  >
  /** Each kind of vehicle: the machine it starts as (`VEHICLE_SPECS`), and the fields it never
   *  reads, with why (`IGNORED`); the engine refuses them on it. */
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
}

export type VehicleKind = {
  defaults: Record<string, unknown>
  ignored: Record<string, string>
}

let loaded: EngineSchema | null = null
const published = listeners()

function publish(schema: EngineSchema): void {
  loaded = schema
  published.emit()
}

/** Where the schema is served, beside the engine: in the editor and in an exported game alike. */
export const ENGINE_SCHEMA_PATH = 'engine/schema.json'

/** Read once it succeeds: a fetch that failed is tried again by the next caller. */
export const loadEngineSchema = keptOnce(async (): Promise<EngineSchema> => {
  const response = await fetch(`${import.meta.env.BASE_URL}${ENGINE_SCHEMA_PATH}`)
  if (!response.ok) throw new Error('The engine schema is missing: run `pnpm engine:schema`')
  const schema: EngineSchema = await response.json()
  // The engine's `prepare` defaults to `slice`, but the editor compiles whole models, in the
  // page and on the bridge alike (`pageOptions`): the form shows the default the editor applies.
  const scope = schema.compiler.properties.scope
  if (scope) scope.default = 'full'
  publish(schema)
  return schema
})

const Descriptions = z.record(z.string(), z.string())

/** What writing settings reads of a field's schema: its default. */
const DefaultOf = z.object({ default: z.unknown().optional(), defaultText: z.string().optional() })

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

/** The family a setting field belongs to, and so the world member that writes it. */
export function familyOf(
  schema: Pick<EngineSchema, 'families'>,
  field: string,
): SettingFamily | undefined {
  return schema.families.find(family => field in family.fields)
}

/** Every setting field with its schema, family fields and world options together. */
export function settingField(schema: EngineSchema, field: string): FieldSchema | undefined {
  return familyOf(schema, field)?.fields[field] ?? schema.world[field]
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
  for (const [field, value] of Object.entries(values)) {
    const schema = fields[field]
    if (!schema) throw new Error(`${field} is no ${noun}: ${Object.keys(fields).join(', ')}`)
    const problem = checkValue(schema, value)
    if (problem) throw new Error(`${field} ${problem}`)
  }
}

/** Whether `value` is one the field takes; the reason in English when it is not. */
export function checkValue(schema: FieldSchema, value: unknown): string | null {
  if (value === null) return null
  if (schema.enum)
    return schema.enum.includes(value) ? null : `must be one of ${schema.enum.join(', ')}`
  if (schema.type === 'boolean') return typeof value === 'boolean' ? null : 'must be true or false'
  if (schema.type === 'number' || schema.type === 'integer') {
    if (typeof value !== 'number' || !Number.isFinite(value)) return 'must be a number'
    if (schema.type === 'integer' && !Number.isInteger(value)) return 'must be a whole number'
    if (schema.minimum !== undefined && value < schema.minimum)
      return `must be at least ${schema.minimum}`
    if (schema.exclusiveMinimum !== undefined && value <= schema.exclusiveMinimum)
      return `must be above ${schema.exclusiveMinimum}`
    if (schema.maximum !== undefined && value > schema.maximum)
      return `must be at most ${schema.maximum}`
    return null
  }
  if (schema.type === 'string') return typeof value === 'string' ? null : 'must be text'
  return null
}
