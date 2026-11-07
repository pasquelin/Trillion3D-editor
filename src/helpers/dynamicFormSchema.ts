import { z } from 'zod'
import type { FieldDescriptor } from '@shared/domain/model'
import { blankToUndefined, isNumeric } from './dynamicForm'

/**
 * The form's validation, apart from `dynamicForm`'s helpers, which shape a body and never
 * validate one.
 */

function numericSchema(field: FieldDescriptor): z.ZodType {
  let schema = field.kind === 'number' ? z.number() : z.number().int()
  if (field.min !== undefined) schema = schema.min(field.min)
  if (field.max !== undefined) schema = schema.max(field.max)
  return schema
}

function fieldSchema(field: FieldDescriptor): z.ZodType {
  if (field.kind === 'boolean') return z.boolean().optional()

  const base = isNumeric(field.kind) ? numericSchema(field) : z.string().min(1)
  // 🛑 A repeated field holds an ARRAY, and validated as one value the form can never be
  // submitted at all: zod refuses, `handleSubmit` never fires, and the panel says nothing useful.
  if (field.repeated) {
    const list = z.array(base)
    return field.required ? list.min(1) : list.optional()
  }

  return z.preprocess(blankToUndefined, field.required ? base : base.optional())
}

/**
 * Builds the validation schema from the descriptors the model published. Nothing here is
 * model-specific — that is the whole point: a model a cloud adds tomorrow gets a validated form
 * without a line of code.
 */
export function buildSchema(fields: readonly FieldDescriptor[]) {
  const shape: Record<string, z.ZodType> = {}
  for (const field of fields) shape[field.key] = fieldSchema(field)
  return z.object(shape)
}
