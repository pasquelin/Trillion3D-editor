import type { PropValue, ScriptDefinition } from '@game'
import type { Component, JsonValue } from '@/model/level'
import type { ScriptModule } from './contract'

/**
 * A script's props: the defaults its `defineScript({ props })` declares, overridden per actor by
 * the values of its component (what the Details panel edits). Only the values the API types
 * (`PropValue`) cross: a number, a string, a boolean, null or a vector of three numbers.
 */

/** The component prop that names the script file; never a prop of the script itself. */
export const SCRIPT_SOURCE = 'source'

export function asPropValue(value: unknown): PropValue | undefined {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined
  if (Array.isArray(value) && value.length === 3 && value.every(n => typeof n === 'number'))
    return [Number(value[0]), Number(value[1]), Number(value[2])]
  return undefined
}

/** The props a script declares, every value checked. */
export function declaredProps(definition: ScriptDefinition | undefined): Record<string, PropValue> {
  const out: Record<string, PropValue> = {}
  const declared: unknown = definition?.props
  if (typeof declared !== 'object' || declared === null) return out
  for (const [key, value] of Object.entries(declared)) {
    const prop = asPropValue(value)
    if (prop !== undefined) out[key] = prop
  }
  return out
}

/** What `self.props` holds for one actor: the defaults, then its component's values. */
export function scriptProps(
  definition: ScriptDefinition,
  props: Component['props'],
): Record<string, PropValue> {
  const out = declaredProps(definition)
  for (const [key, value] of Object.entries(props)) {
    if (key === SCRIPT_SOURCE) continue
    const prop = asPropValue(value)
    if (prop !== undefined) out[key] = prop
  }
  return out
}

/** The defaults of a loaded module, as the Details panel shows them. */
export const propsOfModule = (loaded: ScriptModule): Record<string, JsonValue> =>
  declaredProps(loaded.default)

/** Imports compiled JavaScript as a module, from a Blob URL: what the editor runs scripts from. */
export async function importModule(code: string): Promise<ScriptModule> {
  const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }))
  try {
    const loaded: unknown = await import(/* @vite-ignore */ url)
    return isScriptModule(loaded) ? loaded : {}
  } finally {
    URL.revokeObjectURL(url)
  }
}

function isScriptModule(value: unknown): value is ScriptModule {
  if (typeof value !== 'object' || value === null) return false
  const exported: unknown = 'default' in value ? value.default : undefined
  return exported === undefined || (typeof exported === 'object' && exported !== null)
}
