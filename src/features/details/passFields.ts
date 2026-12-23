import type { EngineSchema, FieldSchema } from '@/engine/engineSchema'
import { engineDefault } from './engineDefaults'

/** The engine's effect passes the scene's picture sets, by their names in its schema. */
type EffectPassName = 'Bloom' | 'DepthOfField' | 'MotionBlur'

/** `field` with the notch `steps` gives `name`, for a range that says nothing of its scale. */
export const stepped = (
  steps: Readonly<Record<string, number>>,
  name: string,
  field: FieldSchema,
): FieldSchema => (steps[name] === undefined ? field : { ...field, step: steps[name] })

/**
 * The fields of the engine's effect pass `pass` its schema lists, those `drawn` keeps, each with
 * its bounds, its notch and what a fresh pass holds; none it only reads (`idle`).
 */
export function passFields(
  schema: EngineSchema,
  pass: EffectPassName,
  steps: Readonly<Record<string, number>>,
  drawn: (name: string) => boolean = () => true,
): Record<string, FieldSchema> {
  const table = schema.objectDefaults
  if (!table) return {}
  return Object.fromEntries(
    Object.entries(table.fields?.[pass] ?? {})
      .filter(([name, field]) => !field.readOnly && drawn(name))
      .map(([name, field]) => [
        name,
        { ...stepped(steps, name, field), default: engineDefault(table, pass, null, name) },
      ]),
  )
}

/**
 * A number of a pass's options `values` for its row: read over `fallback`, what its reset puts
 * back, and written beside the others.
 */
export const passNumber = (
  values: Readonly<Record<string, unknown>>,
  name: string,
  fallback: number,
  onChange: (values: Record<string, unknown>) => void,
) => {
  const held = values[name]
  return {
    value: typeof held === 'number' ? held : fallback,
    fallback,
    onChange: (value: number) => onChange({ ...values, [name]: value }),
  }
}

/** The bounds `field` has in the engine's schema, for its row. */
export const passBounds = (field: FieldSchema | undefined) => ({
  min: field?.minimum,
  max: field?.maximum,
})

/** What the pass holds in `name` as the scene's `values` stand: a fresh pass's where it sets none. */
export const passValue = (
  schema: EngineSchema,
  pass: EffectPassName,
  values: Readonly<Record<string, unknown>>,
  name: string,
): unknown =>
  values[name] ?? (schema.objectDefaults && engineDefault(schema.objectDefaults, pass, null, name))
