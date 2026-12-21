import { cachedOn } from '@/engines/core/cachedOn'
import { kept } from '@/helpers/format'
import type { EngineSchema, FieldSchema, ObjectDefaults } from '@/engine/engineSchema'
import type { EngineTarget } from '@/model/engineFields'
import type { Actor } from '@/model/level'
import { machineOf } from '@/model/machine'
import { lightParameters } from '@/runtime/lightParams'
import { materialRecipe } from '@/runtime/materialParams'
import { colourFromLinearRgb } from '@shared/domain/color'

/**
 * What each engine field holds on the object the editor makes for an actor, before Details sets
 * anything: what a row shows until a value is typed. The engine's own table of what a fresh object
 * of each type and kind holds (`OBJECT_DEFAULTS_SCHEMA`), under what the editor makes it with. A
 * row reading « off » where the engine is on would be a control that lies.
 */

type Plain = string | number | boolean

/** The engine type and kind of a target's object for `actor`, and what the editor makes it with
 *  beyond the engine's defaults — a vehicle, its kind's own machine —; none for an actor without
 *  that object. */
function madeAs(
  schema: EngineSchema,
  actor: Actor,
  target: EngineTarget,
): { type: string; kind: string | null; values: Readonly<Record<string, unknown>> } | null {
  if (target === 'vehicle') {
    const kind = machineOf(actor)
    const machine = schema.vehicleKinds[kind]
    return machine ? { type: 'Vehicle', kind, values: machine.defaults } : null
  }
  if (target === 'light')
    return actor.kind === 'light'
      ? { type: 'Light', kind: actor.light, values: lightParameters(actor) }
      : null
  if (actor.kind !== 'mesh') return null
  if (target === 'object') return { type: 'Mesh', kind: 'triangles', values: {} }
  if (target === 'physics') return { type: 'PhysicsBodyOptions', kind: null, values: {} }
  const { member, parameters } = materialRecipe(actor.material, actor.shape === 'plane')
  return { type: 'Material', kind: member, values: parameters }
}

/** A default as a row draws it: a number, a word, a flag, a colour as `#rrggbb`. */
function plain(value: unknown, format: string | undefined): Plain | undefined {
  if (typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean')
    return value
  const colour =
    format === 'color' && Array.isArray(value) && value.every(part => typeof part === 'number')
  return colour ? colourFromLinearRgb(value) : undefined
}

type DefaultRow = ObjectDefaults['defaults'][number]

/** One type and kind's rows, by field: the plain kind's, its own over them. */
const rowsByKind = new WeakMap<ObjectDefaults, Map<string, ReadonlyMap<string, DefaultRow>>>()
/** One type and kind's defaults as a row draws them, by field. */
const byKind = new WeakMap<ObjectDefaults, Map<string, Record<string, Plain>>>()
/** The last answer for each set of fields: the same object while its defaults stay the same. */
const lastFor = new WeakMap<Record<string, FieldSchema>, Record<string, FieldSchema>>()

const kindKey = (type: string, kind: string | null) => `${type}:${kind ?? ''}`

function rowsOf(table: ObjectDefaults, type: string, kind: string | null) {
  return kept(
    cachedOn(rowsByKind, table, () => new Map()),
    kindKey(type, kind),
    () => {
      const rows = new Map<string, DefaultRow>()
      // The plain kind's rows first, a kind's own after them: what differs wins, a kind's « none »
      // included.
      for (const own of [false, true])
        for (const row of table.defaults) {
          if (row.type !== type || (row.kind !== undefined) !== own) continue
          if (!own || row.kind === kind) rows.set(row.field, row)
        }
      return rows
    },
  )
}

/**
 * What a fresh object of `type` and `kind` holds in `field`, as the engine's table says it — a
 * colour as its linear triple, what the engine derives as a fresh object gets it —; undefined
 * where the table names none.
 */
export function engineDefault(
  table: ObjectDefaults,
  type: string,
  kind: string | null,
  field: string,
): unknown {
  const row = rowsOf(table, type, kind).get(field)
  return row ? (row.default ?? row.resolved) : undefined
}

function defaultsOf(table: ObjectDefaults, type: string, kind: string | null) {
  return kept(
    cachedOn(byKind, table, () => new Map()),
    kindKey(type, kind),
    () => {
      const found: Record<string, Plain> = {}
      for (const [field, row] of rowsOf(table, type, kind)) {
        const value = plain(row.default ?? row.resolved, row.format)
        if (value !== undefined) found[field] = value
      }
      return found
    },
  )
}

/**
 * The fields an object with none written takes from its parent (`offsetSwitches.ts`,
 * `loadPriorityOf`): the table's default is the root's alone, which a row would show for every
 * object. The engine's tables say it in words only.
 */
const FROM_PARENT: ReadonlySet<string> = new Set(['loadPriority'])

/** No defaults: what the actor's object holds is the engine's alone to say. */
const NO_DEFAULTS: Readonly<Record<string, unknown>> = {}

/**
 * `fields` with what the actor's object holds where the schema's field gives no default; a field
 * taken from the parent (`FROM_PARENT`) with none, marked as such (`inherited`).
 */
export function withEngineDefaults(
  schema: EngineSchema,
  actor: Actor,
  target: EngineTarget,
  fields: Record<string, FieldSchema>,
): Record<string, FieldSchema> {
  const made = madeAs(schema, actor, target)
  const table = schema.objectDefaults
  const defaults = made && table ? defaultsOf(table, made.type, made.kind) : NO_DEFAULTS
  const values = made?.values ?? NO_DEFAULTS
  // A vehicle's « none » (`null`: worked out by the engine) is a default of its own.
  const shown = (name: string, field: FieldSchema) =>
    field.default ?? (name in values ? values[name] : defaults[name])
  const fresh = (name: string, field: FieldSchema): FieldSchema => {
    if (FROM_PARENT.has(name)) return field.inherited ? field : { ...field, inherited: true }
    const value = shown(name, field)
    return value === field.default ? field : { ...field, default: value }
  }
  // A memoised form fed a new object redraws whole: the last answer while nothing it shows moved.
  const last = lastFor.get(fields) ?? fields
  const same = Object.entries(fields).every(([name, field]) =>
    FROM_PARENT.has(name)
      ? last[name]?.inherited === true
      : last[name]?.default === shown(name, field),
  )
  if (same) return last
  const next = Object.fromEntries(
    Object.entries(fields).map(([name, field]): [string, FieldSchema] => [
      name,
      fresh(name, field),
    ]),
  )
  lastFor.set(fields, next)
  return next
}
