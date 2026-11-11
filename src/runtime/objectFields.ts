import type { Color, ColorInput, EffectPass, Light, Material, Mesh } from 'trillion3d'
import { isPlainRecord, writeOrNote } from '@shared/guards'
import { fieldsByName } from '@/engine/loadEngine'
import type { EngineValues } from '@/engine/engineSettings'
import type { JsonValue, LightType } from '@/model/level'
import { drawableLightFields, drawableMaterialFields } from './drawableFields'

/** The lighting channels as the engine takes them, `{ channel0, channel1, channel2 }` each true or
 *  false; null for anything else. */
export function lightingChannelsOf(value: unknown): Mesh['lightingChannels'] | null {
  if (!isPlainRecord(value) || Object.keys(value).length !== 3) return null
  const { channel0, channel1, channel2 } = value
  return typeof channel0 === 'boolean' &&
    typeof channel1 === 'boolean' &&
    typeof channel2 === 'boolean'
    ? { channel0, channel1, channel2 }
    : null
}

/** Writes an object's or a light's lighting channels through their member: `fields()` lists no
 *  structure yet (`docs/fr/ecarts-moteur.md`). */
function writeChannels(target: Light | Mesh, value: unknown): void {
  const channels = lightingChannelsOf(value)
  if (!channels) throw new TypeError('{ channel0, channel1, channel2 }, each true or false')
  target.lightingChannels = channels
}

const isMaterial = (target: Material | Light | Mesh): target is Material => 'isMaterial' in target

/**
 * Writes `values` on a material, a light or a mesh by their names, through the engine's fields
 * (`fieldsByName`): each checked, a colour set in place. A value left `null` is not written. Each
 * one the engine refuses — no field of that name, a value it does not take — is said with why,
 * and nothing of it is written.
 */
export function writeObjectFields(
  target: Material | Light | Mesh,
  values: EngineValues | undefined,
): string[] {
  const refused: string[] = []
  // Outside the notes: a page that writes before its engine loaded is a fault, not a refusal.
  const byName = fieldsByName()
  for (const [name, value] of Object.entries(values ?? {})) {
    if (value === null) continue
    const write =
      name === 'lightingChannels' && !isMaterial(target)
        ? () => writeChannels(target, value)
        : () => byName.set(target, name, value)
    const before = refused.length
    writeOrNote(write, name, refused)
    // Taken: a refusal of it said before is said again the next time (`warnRefused`).
    if (refused.length === before) said.get(target)?.delete(name)
  }
  return refused
}

/** Whether `value` is an engine `Color`, which a field holds and is set in place. */
const isColor = (value: unknown): value is Color =>
  value instanceof Object && 'isColor' in value && value.isColor === true

/**
 * Writes a post's fields on an effect pass by name: a colour field holds a `Color`, set in place
 * from any colour it takes; the others are assigned; an unknown one is said. The engine's fields
 * by name (`fieldsByName`) take a material, a light or a mesh, no effect pass yet
 * (`docs/fr/ecarts-moteur.md`).
 */
export function writePassFields(pass: EffectPass, values: Record<string, JsonValue>): string[] {
  const refused: string[] = []
  const record = pass as unknown as Record<string, unknown> // a pass exposes its parameters as fields
  for (const [field, value] of Object.entries(values)) {
    if (value === null) continue
    const current = record[field]
    if (!(field in record)) refused.push(`${field}: not a field of this effect pass`)
    else if (isColor(current))
      // `as`: a colour of the post's JSON — text, a number or channels —, which `set` checks.
      writeOrNote(() => current.set(value as ColorInput), field, refused)
    else writeOrNote(() => (record[field] = value), field, refused)
  }
  return refused
}

/** The fields said refused on each engine object (`warnRefused`), until a write of one is taken;
 *  let go with the object. */
const said = new WeakMap<object, Set<string>>()

/** The field a refusal names, `<field>: <why>`: what it is told once by. */
export const fieldOf = (reason: string): string => reason.slice(0, reason.indexOf(':'))

/**
 * Says in the console each of `reasons` the engine refused `of` (named `who`), once per field
 * while it stays refused: a slider's every step rewrites them all, each with the value it gave,
 * and the writers of one object write different fields. A field written since (`writeObjectFields`)
 * is said again; another object — a rebuild, a play session's — too.
 */
export function warnRefused(of: object, who: string, reasons: readonly string[]): void {
  if (reasons.length === 0) return
  const before = said.get(of) ?? new Set<string>()
  for (const reason of reasons) {
    const field = fieldOf(reason)
    if (before.has(field)) continue
    console.warn(`[trillion3d-editor] ${who}: ${reason}`)
    before.add(field)
  }
  said.set(of, before)
}

/**
 * `writeObjectFields` for a material, never handing the engine a pair it refuses
 * (`drawableFields.ts`): no caller can forget it. `parameters` are the material's own, which the
 * pairs are read against.
 */
export const applyMaterialFields = (
  material: Material,
  fields: EngineValues | undefined,
  parameters: Record<string, unknown>,
): string[] => writeObjectFields(material, drawableMaterialFields(parameters, fields))

/** `writeObjectFields` for a light, never handing the engine a pair it refuses (`drawableFields.ts`). */
export const applyLightFields = (
  light: Light,
  type: LightType,
  fields: EngineValues | undefined,
): string[] => writeObjectFields(light, drawableLightFields(type, fields))
