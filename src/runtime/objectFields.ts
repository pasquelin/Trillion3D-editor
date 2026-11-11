import type { Color, ColorInput, EffectPass, Fields, Light, Material, Mesh } from 'trillion3d'
import { writeOrNote } from '@shared/guards'
import { fieldsByName, loadedEngine } from '@/engine/loadEngine'
import type { EngineValues } from '@/engine/engineSettings'
import { lightingChannelsOf } from '@/model/engineFields'
import type { JsonValue, LightType } from '@/model/level'
import { drawableLightFields, drawableMaterialFields } from './drawableFields'

/** Writes an object's or a light's lighting channels through their member: `fields()` lists no
 *  structure yet (`docs/fr/ecarts-moteur.md`). */
function writeChannels(target: Light | Mesh, value: unknown): void {
  const channels = lightingChannelsOf(value)
  if (!channels) throw new TypeError('{ channel0, channel1, channel2 }, each true or false')
  target.lightingChannels = channels
}

type Target = Material | Light | Mesh

const isMaterial = (target: Target): target is Material => 'isMaterial' in target
const isLight = (target: Target): target is Light => 'isLight' in target

/** The families of engine objects fields are written on, each object of one made by its kind. */
type Family = 'material' | 'light' | 'object'

const familyOf = (target: Target): Family =>
  isMaterial(target) ? 'material' : isLight(target) ? 'light' : 'object'

/**
 * An engine object of `family` and `kind` made afresh by its family's maker, which alone gives a
 * kind its defaults (a phong's shininess, a directional light's radius): a light and a material
 * of each kind, a mesh.
 */
function madeAfresh(family: Family, kind: string): Target {
  const engine = loadedEngine()
  if (family === 'object')
    return engine.object.mesh(engine.geometry.box(1, 1, 1), engine.material.meshBasic({}))
  const make: unknown = Reflect.get(engine[family], kind)
  if (typeof make !== 'function') throw new Error(`No ${family} of kind ${kind}`)
  // `as`: a light's or a material's maker by its kind's name, given its parameters.
  return (make as (parameters: object) => Target)({})
}

/** One fresh object per family and kind, never written: what each field holds before any write. */
const pristine = new Map<string, Target>()
/** One more per family and kind, which values are tried on before the scene's object is made. */
const trials = new Map<string, Target>()

function heldOf(made: Map<string, Target>, family: Family, kind: string): Target {
  const key = `${family}:${kind}`
  const held = made.get(key) ?? madeAfresh(family, kind)
  made.set(key, held)
  return held
}

/** A light's or a material's kind; a mesh has one only. */
const kindOf = (target: Target): string =>
  isMaterial(target) || isLight(target) ? target.kind : ''

/** What the field `name` holds on a fresh object of `target`'s family and kind. */
function defaultOf(target: Target, name: string, byName: Fields): unknown {
  const fresh = heldOf(pristine, familyOf(target), kindOf(target))
  // The channels read off their member, as they are written (`writeChannels`).
  return name === 'lightingChannels' && !isMaterial(fresh)
    ? { ...fresh.lightingChannels }
    : byName.get(fresh, name)
}

/**
 * The refusals `values` meet on an engine object of `family` and `kind` made afresh — what writing
 * them on the scene's would say —, nothing of the scene written: how a value is checked before the
 * engine's constructor takes it unchecked (`docs/fr/ecarts-moteur.md`), or before an edit is kept.
 */
export function refusedAfresh(family: Family, kind: string, values: EngineValues): string[] {
  return writeObjectFields(heldOf(trials, family, kind), values)
}

/**
 * `parameters` a material of kind `member` is made with, each tried first on one of its own
 * (`refusedAfresh`): those refused are left out — the material holds its kind's default — and said.
 */
export function checkedParameters<V extends JsonValue>(
  member: string,
  parameters: Record<string, V>,
): { parameters: Record<string, V>; refused: string[] } {
  const refused = refusedAfresh('material', member, parameters)
  const left = new Set(refused.map(fieldOf))
  const kept = Object.entries(parameters).filter(([field]) => !left.has(field))
  return { parameters: Object.fromEntries(kept), refused }
}

/**
 * Writes `values` on a material, a light or a mesh by their names, through the engine's fields
 * (`fieldsByName`): each checked, a colour set in place. A value left `null` is not written. Each
 * one the engine refuses — no field of that name, a value it does not take — is said with why; the
 * field then holds what an object made afresh would — the value `under` it, else the engine's
 * default —, whichever path wrote it, a build or an edit.
 */
export function writeObjectFields(
  target: Target,
  values: EngineValues | undefined,
  under: Readonly<Record<string, unknown>> = {},
): string[] {
  const refused: string[] = []
  // Outside the notes: a page that writes before its engine loaded is a fault, not a refusal.
  const byName = fieldsByName()
  const write = (name: string, value: unknown) => () =>
    name === 'lightingChannels' && !isMaterial(target)
      ? writeChannels(target, value)
      : byName.set(target, name, value)
  for (const [name, value] of Object.entries(values ?? {})) {
    if (value === null || writeOrNote(write(name, value), name, refused)) continue
    const below = under[name]
    const kept =
      below !== undefined &&
      below !== null &&
      below !== value &&
      writeOrNote(write(name, below), name, [])
    if (!kept) writeOrNote(() => write(name, defaultOf(target, name, byName))(), name, [])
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
    if (!isPassField(pass, field)) refused.push(`${field}: not a field of this effect pass`)
    else if (isColor(current))
      // `as`: a colour of the post's JSON — text, a number or channels —, which `set` checks.
      writeOrNote(() => current.set(value as ColorInput), field, refused)
    else writeOrNote(() => (record[field] = value), field, refused)
  }
  return refused
}

/**
 * Whether `field` is one of a pass's parameters: a member its class gives a setter, or a colour it
 * holds itself and sets in place (an outline's `color`). Its other own state (`kind`, `stage`, its
 * chain) and its methods are not, and writing them would break the pass.
 */
function isPassField(pass: EffectPass, field: string): boolean {
  if (Object.hasOwn(pass, field)) return isColor(Reflect.get(pass, field))
  for (let at: object | null = Object.getPrototypeOf(pass); at; at = Object.getPrototypeOf(at)) {
    const member = Object.getOwnPropertyDescriptor(at, field)
    if (member) return member.set !== undefined
  }
  return false
}

/** A pass's own values of the fields `fields` names: what `writePassFields` writes back, a colour
 *  as its linear channels. */
export function passValues(
  pass: EffectPass,
  fields: Record<string, unknown>,
): Record<string, JsonValue> {
  const values: Record<string, JsonValue> = {}
  for (const field of Object.keys(fields)) {
    if (!isPassField(pass, field)) continue
    const before: unknown = Reflect.get(pass, field)
    if (isColor(before)) values[field] = before.toArray()
    else if (
      typeof before === 'number' ||
      typeof before === 'string' ||
      typeof before === 'boolean'
    )
      values[field] = before
  }
  return values
}

/** The fields each engine object's last write refused (`warnRefused`); let go with the object. */
const said = new WeakMap<object, Set<string>>()

/** The field a refusal names, `<field>: <why>`: what it is told once by. */
export const fieldOf = (reason: string): string => reason.slice(0, reason.indexOf(':'))

/**
 * Says in the console each of `reasons` the engine refused in a write of `of` (named `who`), once
 * per field while each write refuses it again: a slider's every step rewrites them all, each with
 * the value it gave. One taken in between is said again; on another object — a rebuild, a play
 * session's — too. Every write of an object says what it refused, nothing included.
 */
export function warnRefused(of: object, who: string, reasons: readonly string[]): void {
  // Nothing refused, the usual case: no memory to keep.
  if (reasons.length === 0) return void said.delete(of)
  const before = said.get(of)
  const now = new Set<string>()
  for (const reason of reasons) {
    const field = fieldOf(reason)
    // Once per field, a write refused twice in one call included (a parameter, then its field).
    if (!before?.has(field) && !now.has(field))
      console.warn(`[trillion3d-editor] ${who}: ${reason}`)
    now.add(field)
  }
  said.set(of, now)
}

/**
 * `writeObjectFields` for a material, never handing the engine a pair it refuses
 * (`drawableFields.ts`): no caller can forget it. `parameters` are the material's own, which the
 * pairs are read against and a refused field falls back to, unless `under` says otherwise.
 */
export const applyMaterialFields = (
  material: Material,
  fields: EngineValues | undefined,
  parameters: Record<string, unknown>,
  under: Readonly<Record<string, unknown>> = parameters,
): string[] => writeObjectFields(material, drawableMaterialFields(parameters, fields), under)

/** `writeObjectFields` for a light, never handing the engine a pair it refuses (`drawableFields.ts`);
 *  a refused field falls back to the value `under` it. */
export const applyLightFields = (
  light: Light,
  type: LightType,
  fields: EngineValues | undefined,
  under: Readonly<Record<string, unknown>> = {},
): string[] => writeObjectFields(light, drawableLightFields(type, fields), under)
