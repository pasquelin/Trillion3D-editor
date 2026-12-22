import type { FieldSchema } from '@/engine/engineSchema'
import { withField } from '@shared/collections'
import { isPlainRecord } from '@shared/guards'
import { snap } from '@shared/numeric'
import { DEG, TO_DEGREES } from '@shared/vec3'

/**
 * What a schema field is drawn as, decided once for the two forms that draw the engine's fields:
 * Details' rows (`SchemaForm`) and the settings window's lines (`SettingSchemaList`). Each draws a
 * kind with its own controls; the kind, the ends and the notch are the same in both.
 */
type FieldControl =
  /** A field holding fields. */
  | { kind: 'section'; fields: Record<string, FieldSchema> }
  /** A list of items each holding fields (a vehicle's differentials): each item a section. */
  | { kind: 'items'; fields: Record<string, FieldSchema>; items: Record<string, unknown>[] }
  /** One of the values the schema lists. */
  | { kind: 'choice'; options: unknown[] }
  | { kind: 'toggle' }
  /** A linear colour kept as numbers. */
  | { kind: 'linear'; rgb: readonly number[] }
  /** A fixed-size list of numbers — a direction, a rotation, factors — and the engine's own. */
  | { kind: 'list'; numbers: number[]; defaults: number[] | null }
  /** A number in hand, both ends known, on a track a hand can land on a notch of. */
  | { kind: 'slider'; value: number; min: number; max: number; step: number }
  /** A number typed: an end open, too many notches for a track, or no value yet. */
  | { kind: 'number'; min?: number; max?: number; step: number }
  /** A colour kept as `#rrggbb`. */
  | { kind: 'hex' }
  | { kind: 'text' }
  /** Anything else — a list, a record — written as JSON, which the engine checks. */
  | { kind: 'json' }

/** Where the two forms part, each kept as it was drawn. */
export type ControlRules = {
  /** Past this many notches a bounded number is typed rather than slid. */
  mostNotches: number
  /**
   * A linear colour read as any list of numbers is: the schema's count of zeros where it holds
   * none, and `#rrggbb` where that count is unknown. Else its first three numbers, white where it
   * holds fewer.
   */
  colourAsList: boolean
}

/**
 * What a row hands back for its field's « none » (`FieldSchema.none`, an open differential): a null
 * kept as a value, where a row's plain null takes the field back to its default. Each form that
 * holds the field writes it as `null` (`withRowValue`).
 */
export const NONE: unique symbol = Symbol('none')

/** `record` with `field` as a row hands it back: taken out on a null, back to its default; `null`
 *  on its « none » (`NONE`). */
export const withRowValue = (
  record: Record<string, unknown>,
  field: string,
  value: unknown,
): Record<string, unknown> =>
  value === NONE ? { ...record, [field]: null } : withField(record, field, value)

/** Whether a field draws as a section of its own fields: the one rule, for the form and its rows. */
export const isSection = (
  schema: FieldSchema,
): schema is FieldSchema & { properties: Record<string, FieldSchema> } =>
  schema.type === 'object' && schema.properties !== undefined

/** Whether a field is a list drawn item by item (`itemized`), each a section of its fields. */
export const isItemList = (
  schema: FieldSchema,
): schema is FieldSchema & { items: FieldSchema & { properties: Record<string, FieldSchema> } } =>
  schema.itemized === true &&
  schema.type === 'array' &&
  schema.items !== undefined &&
  isSection(schema.items)

/** The items of a list as its sections draw them: each a record, anything else an empty one — the
 *  engine refuses it, and the item's fields say what it lacks. */
const itemsOf = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? value.map(item => (isPlainRecord(item) ? item : {})) : []

/** The control for a field of `schema` (`simpleOf` it first) holding `value`, else its default. */
export function controlOf(schema: FieldSchema, value: unknown, rules: ControlRules): FieldControl {
  if (isSection(schema)) return { kind: 'section', fields: schema.properties }
  if (isItemList(schema))
    return { kind: 'items', fields: schema.items.properties, items: itemsOf(value) }
  if (schema.enum) return { kind: 'choice', options: schema.enum }
  if (schema.type === 'boolean') return { kind: 'toggle' }
  if (schema.type === 'number' || schema.type === 'integer')
    return numberOf(schema, value, rules.mostNotches)
  if (!rules.colourAsList && schema.format === 'color' && schema.type === 'array')
    return { kind: 'linear', rgb: rgbOf(value) }
  const numbers = vectorOf(schema, value)
  if (numbers && schema.format === 'color') return { kind: 'linear', rgb: numbers }
  if (numbers) return { kind: 'list', numbers, defaults: vectorOf(schema, schema.default) }
  if (schema.format === 'color') return { kind: 'hex' }
  if (schema.type === 'string') return { kind: 'text' }
  return { kind: 'json' }
}

/**
 * A number's ends — an open one stands for its end, where the control stops: no value the engine
 * takes, which Details writes nothing at and a key steps inside (`takenNumber`) — and its notch.
 */
function numberOf(schema: FieldSchema, value: unknown, mostNotches: number): FieldControl {
  const min = schema.minimum ?? schema.exclusiveMinimum
  const max = schema.maximum ?? schema.exclusiveMaximum
  const step = stepOf(schema)
  const typed: FieldControl = { kind: 'number', min, max, step }
  if (typeof value !== 'number' || min === undefined || max === undefined) return typed
  return (max - min) / step > mostNotches ? typed : { kind: 'slider', value, min, max, step }
}

/** The notch a numeric field moves by: the schema's, whole for an integer, else a share of its span. */
function stepOf(schema: FieldSchema): number {
  if (schema.step !== undefined) return schema.step
  if (schema.type === 'integer') return 1
  const span = (schema.maximum ?? 0) - (schema.minimum ?? 0)
  if (span > 0 && span <= 1) return 0.01
  if (span > 0 && span <= 10) return 0.1
  return 1
}

/** A fixed-size list of numbers (a direction, a rotation, a linear colour), or null. */
function vectorOf(schema: FieldSchema, value: unknown): number[] | null {
  if (schema.type !== 'array' || schema.items?.type !== 'number') return null
  if (Array.isArray(value) && value.every(item => typeof item === 'number')) return value
  const size = schema.minItems ?? 0
  return size > 0 ? Array.from({ length: size }, () => 0) : null
}

const WHITE: readonly number[] = [1, 1, 1]

/** A linear colour's first three numbers, white where it holds fewer. */
function rgbOf(value: unknown): readonly number[] {
  if (!Array.isArray(value)) return WHITE
  const [r, g, b] = value.filter((item): item is number => typeof item === 'number')
  return r === undefined || g === undefined || b === undefined ? WHITE : [r, g, b]
}

/** The first plainly drawable alternative of an `anyOf`, with the field's own words, default,
 *  unit, scale (`marks`) and parent (`inherited`); or the schema itself. */
export function simpleOf(schema: FieldSchema): FieldSchema {
  if (!schema.anyOf) return schema
  const plain = schema.anyOf.find(
    option => option.type && option.type !== 'array' && option.type !== 'object',
  )
  if (!plain) return schema
  const unit = schema.unit ?? plain.unit
  return {
    ...plain,
    description: schema.description ?? plain.description,
    default: schema.default ?? plain.default,
    ...(unit && { unit }),
    ...(schema.marks && { marks: schema.marks }),
    ...(schema.inherited && { inherited: true }),
  }
}

/** A word of a scale (`marks`) as the number it stands for; any other value as it is. */
const marked = (schema: FieldSchema, value: unknown): unknown =>
  typeof value === 'string' && schema.marks && Object.hasOwn(schema.marks, value)
    ? schema.marks[value]
    : value

/**
 * `values` as their rows show them, each word of a scale (`marks`) as its number: what a selection
 * is compared by, so `high` on one object and 64 on another are one value, not several.
 */
export const markedValues = (
  fields: Record<string, FieldSchema>,
  values: Record<string, unknown>,
): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(values).map(([name, value]) => {
      const schema = fields[name]
      // Only a word stands for a number: the schema is narrowed for no other value.
      return [name, schema && typeof value === 'string' ? marked(simpleOf(schema), value) : value]
    }),
  )

/** The units of an angle, or of a turn's speed, a form shows and takes in degrees. */
const RADIANS: ReadonlySet<string | undefined> = new Set(['radians', 'radiansPerSecond'])

/** Radians as degrees read: to the thousandth, where the engine's poles and slopes fall between. */
const toDegrees = (radians: number) => snap(radians * TO_DEGREES, 0.001)

/**
 * Radians as degrees copied: to 15 digits, the float's own noise left out — 30° stored copies 30,
 * not 29.999999999999996 —, pasted back to the same radians.
 */
const exactDegrees = (radians: number) => Number((radians * TO_DEGREES).toPrecision(15))

/** An angle's schema in degrees: its default and bounds turned, its notch a degree. */
function inDegrees(schema: FieldSchema): FieldSchema {
  const turned = (value: unknown) => (typeof value === 'number' ? toDegrees(value) : value)
  const { unit: _radians, ...rest } = schema
  return {
    ...rest,
    default: turned(schema.default),
    ...(schema.minimum !== undefined && { minimum: schema.minimum * TO_DEGREES }),
    ...(schema.maximum !== undefined && { maximum: schema.maximum * TO_DEGREES }),
    ...(schema.exclusiveMinimum !== undefined && {
      exclusiveMinimum: schema.exclusiveMinimum * TO_DEGREES,
    }),
    ...(schema.exclusiveMaximum !== undefined && {
      exclusiveMaximum: schema.exclusiveMaximum * TO_DEGREES,
    }),
    step: schema.step === undefined ? 1 : schema.step * TO_DEGREES,
  }
}

/** Whether a form shows `schema`'s number in degrees: an angle, or a turn's speed, in radians. */
const inDegreesShown = (schema: FieldSchema): boolean =>
  (schema.type === 'number' || schema.type === 'integer') && RADIANS.has(schema.unit)

/**
 * A field of `schema` (`simpleOf` it first) holding `value` as both forms show it, and their rows'
 * clipboard holds it: a word of a scale (`marks`) as its number; an angle the engine counts in
 * radians (its `unit`) in degrees, its value, default and bounds turned — `exact`, its value
 * unrounded, as a copy pastes it back —; any other as it is, the same objects handed back.
 */
export function shownField(
  schema: FieldSchema,
  held: unknown,
  exact = false,
): { schema: FieldSchema; value: unknown } {
  const value = marked(schema, held)
  if (!inDegreesShown(schema)) return { schema, value }
  const turned = typeof value !== 'number' ? value : exact ? exactDegrees(value) : toDegrees(value)
  return { schema: inDegrees(schema), value: turned }
}

/** A value of `schema` typed or pasted as shown (`shownField`), as the engine counts it; null, a
 *  reset, stays null, and `NONE` stays `NONE`. */
export const fromShown = (schema: FieldSchema, shown: unknown): unknown =>
  inDegreesShown(schema) && typeof shown === 'number' ? shown * DEG : shown
