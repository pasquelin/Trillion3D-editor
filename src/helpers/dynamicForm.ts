import type { FieldDescriptor, FieldKind } from '@shared/domain/model'
import { withinBounds } from '@shared/numeric'
import { sameValues } from './objects'

export type FormValues = Record<string, unknown>

const NUMERIC: readonly FieldKind[] = ['number', 'integer', 'seed']

/**
 * Read by both the schema and the control. Split in two, a seed was written as a string and then
 * validated against a number — a filled seed never passed.
 */
export function isNumeric(kind: FieldKind): boolean {
  return NUMERIC.includes(kind)
}

/** An emptied input is an absent value, not a zero and not an empty string. */
export function blankToUndefined(value: unknown): unknown {
  return value === '' || value === null ? undefined : value
}

/**
 * 🛑 Whether the NEW descriptor can hold a value the old one wrote. Two models sharing a key
 * share nothing else: a scheduler the next one does not list renders a `<select>` on no option
 * at all, and a knob past its bounds fails validation on a field nobody ever touched.
 */
function fits(field: FieldDescriptor, value: unknown): boolean {
  // Written as text whatever the input's type: a number field lists its 5 and 10 as '5' and '10'.
  if (field.options?.length && !field.options.some(one => one.value === String(value))) return false
  if (isNumeric(field.kind)) return typeof value === 'number' && withinBounds(value, field)
  if (field.repeated) return Array.isArray(value)
  return field.kind === 'boolean' ? typeof value === 'boolean' : typeof value === 'string'
}

/**
 * What stays of a value once the workspace took its source back. A list keeps what the person
 * added beside it: the views dropped by hand stay, the withdrawn source leaves.
 */
function withoutWithdrawn(held: unknown, withdrawn: unknown): unknown {
  if (sameValues(held, withdrawn)) return undefined
  if (!Array.isArray(held) || !Array.isArray(withdrawn)) return held
  const left = held.filter(value => !withdrawn.includes(value))
  return left.length > 0 ? left : undefined
}

/** What a field holds before anyone fills it: what the reset of its row puts back. */
export function fieldDefault(field: FieldDescriptor): unknown {
  if (field.default !== undefined) return field.default
  if (field.kind === 'boolean') return false
  // A list opens EMPTY, never blank: `''` is not what its control writes back, nor what its
  // schema accepts.
  return field.repeated ? [] : ''
}

/** What the previous build of a form leaves to the next one. */
export type FormRebuild = {
  /** What the person had in front of them: the values the previous build ended up holding. */
  carried: FormValues
  /** The sources that build was handed — what the WORKSPACE put there, not the person. */
  sources?: FormValues
  /** The preset values taken so far (`presetTaken`): none of them is taken a second time. */
  taken?: FormValues
}

/** The part of a preset a build takes: the values its own fields declare. */
export function presetTaken(fields: readonly FieldDescriptor[], preset?: FormValues): FormValues {
  const taken: FormValues = {}
  for (const field of fields)
    if (preset && field.key in preset) taken[field.key] = preset[field.key]
  return taken
}

/**
 * What a form opens on, in the order that decides it: a preset value the form has not taken yet,
 * a source the workspace has just offered, what the person had already typed, then the
 * descriptor's own default.
 *
 * `rebuild` is the § 22 of the brief. Switching model used to reset the form, so a prompt written
 * over several minutes went with it — and the source, and the mask. Only the fields the NEW model
 * declares are filled, so nothing reaches a form that never had it.
 *
 * 🛑 A preset value is taken ONCE. Taken again on every build, a prompt an agent prepared came
 * back over what the person typed since, the moment picking a picture rebuilt the form. Only a
 * value that changed since the last build — or one a field the last build lacked — overrides.
 *
 * A source is told apart from the preset: a value the workspace offers again after taking it back
 * is a new offer, where a preset value stays taken for good.
 *
 * 🛑 `sources` is what tells the person's typing from what the WORKSPACE put there. Without it, a
 * source withdrawn from the panel above came back as if it had been typed, straight into the
 * request it had just left. With the whole preset instead of the sources, it took § 22 down with
 * it: a prompt prefilled by « regenerate with these parameters » was blanked the moment picking an
 * image changed the operation.
 */
export function defaultValues(
  fields: readonly FieldDescriptor[],
  preset?: FormValues,
  rebuild?: FormRebuild,
  sources?: FormValues,
): FormValues {
  const values: FormValues = {}
  const before = rebuild?.sources
  for (const field of fields) {
    const { key } = field
    const prepared = preset !== undefined && key in preset
    const source = sources !== undefined && key in sources
    const offered = prepared || source
    const taken = rebuild?.taken
    const fresh = prepared && !(taken && key in taken && sameValues(taken[key], preset[key]))
    const offeredNow = source && !(before && key in before && sameValues(before[key], sources[key]))
    // Through `blankToUndefined`: a field left empty must take the new model's default rather
    // than emptying a knob the person never touched.
    const carried = blankToUndefined(rebuild?.carried[key])
    // Still offered, it is the person's or the preset's; no longer offered, the source the
    // workspace took back leaves with it.
    const held = offered ? carried : withoutWithdrawn(carried, blankToUndefined(before?.[key]))

    if (fresh) values[key] = preset[key]
    else if (offeredNow) values[key] = sources[key]
    else if (held !== undefined && fits(field, held)) values[key] = held
    else values[key] = fieldDefault(field)
  }
  return values
}

/**
 * Reduces the form state to the generation body. Empty fields are dropped rather than sent: the
 * API validates against the model's own schema, and an unexpected `""` on an optional enum is
 * answered with a 400.
 */
export function buildBody(fields: readonly FieldDescriptor[], values: FormValues): FormValues {
  const body: FormValues = {}

  for (const field of fields) {
    const value = blankToUndefined(values[field.key])
    if (value !== undefined) body[field.key] = value
  }

  return body
}

/** Seeds are 32-bit on the API side; anything wider comes back as a different image. */
export function randomSeed(): number {
  return Math.floor(Math.random() * 2 ** 32)
}

/** Groups keep the order the model published them in — it is the order it documents. */
export function groupFields(fields: readonly FieldDescriptor[]): [string, FieldDescriptor[]][] {
  const groups = new Map<string, FieldDescriptor[]>()

  for (const field of fields) {
    const key = field.group ?? ''
    const existing = groups.get(key)
    if (existing) existing.push(field)
    else groups.set(key, [field])
  }

  return [...groups.entries()]
}
