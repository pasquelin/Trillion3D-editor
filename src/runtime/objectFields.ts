import type { EffectPass, Fields, Light, Material, Mesh } from 'trillion3d'
import { isPlainRecord, writeOrNote } from '@shared/guards'
import { kept } from '@/helpers/format'
import { fieldsByName, loadedEngine } from '@/engine/loadEngine'
import type { EngineValues } from '@/engine/engineSettings'
import type { JsonValue, LightType } from '@/model/level'
import { drawableLightFields, drawableMaterialFields } from './drawableFields'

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
 * of each kind, a mesh. What a trial is written on, and a default read off.
 */
export function madeAfresh(family: 'material', kind: string): Material
export function madeAfresh(family: 'light', kind: string): Light
export function madeAfresh(family: 'object'): Mesh
export function madeAfresh(family: Family, kind: string, like: Target): Target
export function madeAfresh(family: Family, kind = '', like?: Target): Target {
  const engine = loadedEngine()
  if (family === 'object')
    return engine.object.mesh(engine.geometry.box(1, 1, 1), engine.material.meshBasic())
  const make: unknown = Reflect.get(engine[family], kind)
  // Given nothing at all: a material a level or a material file builds is given its parameters.
  // `as`: a light's or a material's maker by its kind's name, its parameters optional.
  if (typeof make === 'function') return (make as () => Target)()
  // A kind no maker names (a shader material), as the engine makes one: its class, given its kind
  // alone, with no defaults of a kind's own (`createShader`, a light's `clone`).
  if (!like) throw new Error(`No ${family} of kind ${kind}`)
  // `as`: an engine object's own class, made of its kind.
  return Reflect.construct(like.constructor as new (kind: string) => Target, [kind])
}

/** One fresh object per family and kind, never written: what each field holds before any write. */
const pristine = new Map<string, Target>()

/** A light's or a material's kind; a mesh has one only. */
const kindOf = (target: Target): string =>
  isMaterial(target) || isLight(target) ? target.kind : ''

/** What the field `name` holds on a fresh object of `target`'s family and kind. */
function defaultOf(target: Target, name: string, byName: Fields): unknown {
  const family = familyOf(target)
  const kind = kindOf(target)
  const fresh = kept(pristine, `${family}:${kind}`, () => madeAfresh(family, kind, target))
  return byName.get(fresh, name)
}

/**
 * `parameters` a material of kind `member` is made with, each tried first on one of its own: those
 * refused are left out — the material holds its kind's default — and said.
 */
export function checkedParameters<V extends JsonValue>(
  member: string,
  parameters: Record<string, V>,
): { parameters: Record<string, V>; refused: string[] } {
  // Tried on a material of its own made afresh, the engine's constructor checking none of them
  // (`docs/fr/ecarts-moteur.md`): nothing another trial left there weighs on it.
  const refused = writeObjectFields(madeAfresh('material', member), parameters)
  const left = new Set(refused.map(fieldOf))
  const taken = Object.entries(parameters).filter(([field]) => !left.has(field))
  return { parameters: Object.fromEntries(taken), refused }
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
  const write = (name: string, value: unknown) => () => byName.set(target, name, value)
  for (const [name, value] of Object.entries(values ?? {})) {
    if (value === null || writeOrNote(write(name, value), name, refused)) continue
    const below = under[name]
    const fellBack =
      below !== undefined &&
      below !== null &&
      below !== value &&
      writeOrNote(write(name, below), name, [])
    if (!fellBack) writeOrNote(() => write(name, defaultOf(target, name, byName))(), name, [])
  }
  return refused
}

/**
 * A pass's structured settings `fields()` takes no name for yet — a bloom's levels, convolution and
 * dirt mask, a depth of field's matte box (`docs/fr/ecarts-moteur.md`): written through their
 * member, which checks them and takes the fields they name.
 */
const STRUCTURED_PASS_SETTINGS = new Set(['levels', 'convolution', 'dirtMask', 'matteBox'])

/** Whether `pass`'s class gives `field` a setter: one of its settings, never its own state. */
function hasSetter(pass: EffectPass, field: string): boolean {
  for (let at: object | null = Object.getPrototypeOf(pass); at; at = Object.getPrototypeOf(at)) {
    const member = Object.getOwnPropertyDescriptor(at, field)
    if (member) return member.set !== undefined
  }
  return false
}

/**
 * Whether a pass's `field` is read and written through its member (`STRUCTURED_PASS_SETTINGS`),
 * its images and all, rather than by name (`fieldsByName`), checked by the rules its members read,
 * a colour read as its linear channels: the one way for both, so a post gives back what it wrote.
 */
function throughMember(pass: EffectPass, field: string): boolean {
  return STRUCTURED_PASS_SETTINGS.has(field) && hasSetter(pass, field)
}

/**
 * Throws unless `value` has the shape of the structured setting `held`: only fields it holds, and
 * for a list no more entries than it has, each with only its entry's fields — a null entry, JSON
 * having no holes, leaves its own as it is. Its member spreads what it is given over what it
 * holds, so a value of another shape would change nothing silently.
 */
function checkShape(held: unknown, value: unknown, where = ''): void {
  if (Array.isArray(held)) {
    if (!Array.isArray(value)) throw new Error(`${where}expects a list`)
    if (value.length > held.length) throw new Error(`${where}has ${held.length} entries`)
    value.forEach((entry, at) => {
      if (entry !== null) checkShape(held[at], entry, `entry ${at} `)
    })
    return
  }
  if (!isPlainRecord(value) || !isPlainRecord(held))
    throw new Error(`${where}expects an object of its fields`)
  const unknown = Object.keys(value).filter(key => !Object.hasOwn(held, key))
  if (unknown.length) throw new Error(`${where}has no ${unknown.join(', ')}`)
}

/**
 * What of the structured setting `held` the value `wrote` names, the same shape (`checkShape`):
 * what a post gives back, so a field it never wrote — one a script changed meanwhile — stays as it
 * is. Null when `wrote` has another shape, which the write refuses: nothing to give back.
 */
function namedOf(held: unknown, wrote: unknown): unknown {
  if (Array.isArray(held)) {
    if (!Array.isArray(wrote)) return null
    return wrote.slice(0, held.length).map((entry, at) => namedOf(held[at], entry))
  }
  if (!isPlainRecord(held) || !isPlainRecord(wrote)) return null
  return Object.fromEntries(
    Object.keys(wrote).flatMap(key => (Object.hasOwn(held, key) ? [[key, held[key]]] : [])),
  )
}

/** Writes a structured setting through its member, once its shape is checked (`checkShape`). */
function writeMember(pass: EffectPass, field: string, value: unknown): void {
  checkShape(Reflect.get(pass, field), value)
  Reflect.set(pass, field, value)
}

/**
 * Writes a post's fields on an effect pass (`throughMember`): one refused, or no field of the
 * pass, is said and nothing of it written; one null or absent is left as it is.
 */
export function writePassFields(pass: EffectPass, values: Record<string, unknown>): string[] {
  const byName = fieldsByName()
  const refused: string[] = []
  for (const [field, value] of Object.entries(values)) {
    if (value === null || value === undefined) continue
    const write = throughMember(pass, field)
      ? () => writeMember(pass, field, value)
      : () => byName.set(pass, field, value)
    writeOrNote(write, field, refused)
  }
  return refused
}

/**
 * A pass's own values of what the post `wrote` names, those it has, read as they are written back
 * (`throughMember`): a structured setting's fields the post wrote alone (`namedOf`).
 */
export function passValues(
  pass: EffectPass,
  wrote: Record<string, unknown>,
): Record<string, unknown> {
  const byName = fieldsByName()
  const values: Record<string, unknown> = {}
  for (const [field, value] of Object.entries(wrote)) {
    if (throughMember(pass, field)) values[field] = namedOf(Reflect.get(pass, field), value)
    else
      try {
        values[field] = byName.get(pass, field)
      } catch {
        // A name the pass has not: nothing of it to give back.
      }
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
