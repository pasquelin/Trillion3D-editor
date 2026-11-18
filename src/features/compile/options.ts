import { z } from 'zod'
import { loadEngineSchema, type FieldSchema } from '@/engine/engineSchema'
import type { JsonValue } from '@/model/level'
import { updateProject } from '@/project/projects'
import { useProjectStore } from '@/stores/project'
import { engineFields } from '@shared/legacyNames'
import { hlodRefusal } from './hlodModel'

/**
 * The compiler's options (`COMPILER_OPTIONS_SCHEMA` of the engine, in `public/engine/schema.json`)
 * as a project sets them: the fields the bridge fills itself left out, the project's defaults
 * kept in `.project.json` under `compiler`.
 */

/** Where the files are and how the browser reaches them: the bridge's business, never a setting. */
export const BRIDGE_FIELDS = ['source', 'cache', 'resourceBaseUrl']

export async function compilerFields(): Promise<Record<string, FieldSchema>> {
  const schema = await loadEngineSchema()
  const fields: Record<string, FieldSchema> = {}
  for (const [name, field] of Object.entries(schema.compiler.properties))
    if (!BRIDGE_FIELDS.includes(name)) fields[name] = field
  return fields
}

/** Compiler options as an action takes them, by the compiler's names (`engineFields`): a simple
 *  HLOD form refused as the engine would. */
export const OptionsInput = engineFields(
  z.record(z.string(), z.unknown()).superRefine((options, context) => {
    const refusal = hlodRefusal(options.hlod)
    if (refusal) context.addIssue({ code: 'custom', message: refusal, path: ['hlod'] })
  }),
)

/** The project's default options; `{}` when it sets none. */
export const projectDefaults = (): Record<string, JsonValue> =>
  useProjectStore.getState().project?.compiler ?? {}

/** Refuses a name the compiler does not take, naming the ones it does. */
export async function checkOptionNames(options: Record<string, unknown>): Promise<void> {
  const fields = await compilerFields()
  const unknown = Object.keys(options).filter(name => !(name in fields))
  if (unknown.length)
    throw new Error(
      `Unknown compiler option(s): ${unknown.join(', ')}. The options are: ${Object.keys(fields).join(', ')} (compile.options describes them).`,
    )
}

const isJson = (value: unknown): value is JsonValue => {
  if (value === null || ['string', 'number', 'boolean'].includes(typeof value)) return true
  if (Array.isArray(value)) return value.every(isJson)
  return typeof value === 'object' && Object.values(value).every(isJson)
}

/** Merges into the project's defaults (`null` removes one), or replaces them all. */
export async function setProjectDefaults(
  options: Record<string, unknown>,
  replace: boolean,
): Promise<Record<string, JsonValue>> {
  await checkOptionNames(options)
  const next: Record<string, JsonValue> = replace ? {} : { ...projectDefaults() }
  for (const [name, value] of Object.entries(options)) {
    if (value === null || value === undefined) delete next[name]
    else if (isJson(value)) next[name] = value
    else throw new Error(`${name} is not a JSON value`)
  }
  const project = await updateProject({ compiler: next })
  return project.compiler ?? {}
}
