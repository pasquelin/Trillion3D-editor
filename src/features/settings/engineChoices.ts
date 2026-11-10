import type { EngineSchema, FieldSchema } from '@/engine/engineSchema'
import { COMPILER_ITEMS } from '@/features/compile/compilerItems'
import { childScope } from './fieldWords'
import { schemaRuns } from './search'
import { simpleOf } from './schemaControl'

/** One menu of the engine's fields: where its words live, its field, and the values it offers. */
export type EngineChoice = {
  /** Which screen draws it: the Project Settings window, or the Details panel. */
  surface: 'settings' | 'details'
  scope: string
  field: string
  values: readonly string[]
}

function collectChoices(
  surface: EngineChoice['surface'],
  scope: string,
  fields: Record<string, FieldSchema>,
  into: EngineChoice[],
): void {
  for (const [field, schema] of Object.entries(fields)) {
    const simple = simpleOf(schema)
    if (simple.enum) into.push({ surface, scope, field, values: simple.enum.map(String) })
    // A group of fields is a section of its own, its words under its own scope (`SchemaForm`).
    else if (simple.type === 'object' && simple.properties)
      collectChoices(surface, childScope(scope, field), simple.properties, into)
  }
}

/**
 * Every menu of the engine's fields the editor draws, with the scope its words are looked up
 * under: the settings' families, world, physics and compiler on the Settings screens, the objects'
 * and the sky's fields in Details.
 */
export function engineChoices(schema: EngineSchema): EngineChoice[] {
  const found: EngineChoice[] = []
  // The runs the window draws, with what it hides left out.
  for (const run of schemaRuns(schema)) collectChoices('settings', run.scope, run.fields, found)
  for (const [part, fields] of Object.entries(schema.objects))
    if (part !== 'physicsWorld') collectChoices('details', `objects.${part}`, fields, found)
  for (const [part, fields] of Object.entries(schema.sky))
    collectChoices('details', `sky.${part}`, fields, found)
  for (const { words, fieldsOf } of COMPILER_ITEMS)
    collectChoices('details', words.scope, fieldsOf(schema.compiler.properties), found)
  return found
}
