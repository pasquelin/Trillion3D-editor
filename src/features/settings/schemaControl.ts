import type { FieldSchema } from '@/engine/engineSchema'

/**
 * What a schema field is drawn as, decided once for the two forms that draw the engine's fields:
 * Details' rows (`SchemaForm`) and the settings window's lines (`SettingSchemaList`). Each draws a
 * kind with its own controls; the kind, the ends and the notch are the same in both.
 */
type FieldControl =
  /** A field holding fields. */
  | { kind: 'section'; fields: Record<string, FieldSchema> }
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

/** The control for a field of `schema` (`simpleOf` it first) holding `value`, else its default. */
export function controlOf(schema: FieldSchema, value: unknown, rules: ControlRules): FieldControl {
  if (schema.type === 'object' && schema.properties)
    return { kind: 'section', fields: schema.properties }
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

/** A number's ends — an exclusive lowest stands for the lowest — and its notch. */
function numberOf(schema: FieldSchema, value: unknown, mostNotches: number): FieldControl {
  const min = schema.minimum ?? schema.exclusiveMinimum
  const max = schema.maximum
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

/** The first plainly drawable alternative of an `anyOf`, or the schema itself. */
export function simpleOf(schema: FieldSchema): FieldSchema {
  if (!schema.anyOf) return schema
  const plain = schema.anyOf.find(
    option => option.type && option.type !== 'array' && option.type !== 'object',
  )
  return plain
    ? {
        ...plain,
        description: schema.description ?? plain.description,
        default: schema.default ?? plain.default,
      }
    : schema
}
