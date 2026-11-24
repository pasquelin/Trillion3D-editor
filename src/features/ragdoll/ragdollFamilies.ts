import type { FieldSchema } from '@/engine/engineSchema'
import type { JsonValue } from '@/model/level'
import { withFields } from '@shared/collections'
import { isPlainRecord } from '@shared/guards'
import { matchesWords } from '@shared/text'

/**
 * An actor's ragdoll keeps, beside its controls (`RAGDOLL_SCHEMA.ragdoll`), the families the engine
 * takes as a patch on a live ragdoll — `reflexes`, `damping`, and `tuning` group by group
 * (`ragdoll.tuning = { fall: { land: 0.6 } }`) —, each holding only the values set on it: one typed
 * equal to the engine's default stays its own, as any field keeps what is typed (`NumberField`
 * `follows`); one taken back to its default (null) is held no more.
 */

/** A family's values, or a tuning group's, as an actor keeps them. */
export type FamilyValues = Record<string, JsonValue>

/** A patch of a family: each value set, a null one back to the engine's default. */
type FamilyPatch = Record<string, JsonValue | null>

/** No value set: the same object each time, for the memoised forms it is handed to. */
export const NO_VALUES: FamilyValues = {}

/** The values `held` keeps under `name` — a family of a ragdoll, a group of its tuning. */
export const valuesUnder = (held: FamilyValues, name: string): FamilyValues => {
  const family = held[name]
  return isPlainRecord(family) ? family : NO_VALUES
}

/**
 * How many values of a family the models edited together set, each counted once — as many as its
 * rows whose reset acts —; a name `fields` lacks, kept from another pin of the engine, none.
 */
export function changedCount(
  fields: Readonly<Record<string, FieldSchema>>,
  families: readonly FamilyValues[],
): number {
  const set = new Set(families.flatMap(values => Object.keys(values)))
  return [...set].filter(field => Object.hasOwn(fields, field)).length
}

/** `changedCount` over the tuning's groups (`RAGDOLL_SCHEMA.tuning`): a group it lacks, none. */
export function tuningChanged(
  groups: Readonly<Record<string, FieldSchema>>,
  tunings: readonly FamilyValues[],
): number {
  let count = 0
  for (const group of new Set(tunings.flatMap(tuning => Object.keys(tuning)))) {
    const fields = Object.hasOwn(groups, group) ? groups[group]?.properties : undefined
    if (fields)
      count += changedCount(
        fields,
        tunings.map(tuning => valuesUnder(tuning, group)),
      )
  }
  return count
}

/**
 * `held` with `patch` laid over it; `null` takes the whole family back to the engine's defaults.
 * Null once it sets nothing: a family that holds no value is not kept.
 */
export function patchedFamily(
  held: JsonValue | undefined,
  patch: FamilyPatch | null,
): FamilyValues | null {
  if (patch === null) return null
  const next = withFields(isPlainRecord(held) ? held : NO_VALUES, patch)
  return Object.keys(next).length ? next : null
}

/**
 * A tuning with `patch` laid over it, group by group: a group null back to its defaults, as the
 * whole tuning is by a `patch` of null. Null once it sets nothing.
 */
export function patchedTuning(
  held: JsonValue | undefined,
  patch: Record<string, FamilyPatch | null> | null,
): FamilyValues | null {
  if (patch === null) return null
  const groups = isPlainRecord(held) ? held : NO_VALUES
  // Each group patched as a family, then laid over the tuning as its own patch: one emptied goes.
  return patchedFamily(
    groups,
    Object.fromEntries(
      Object.entries(patch).map(([group, values]) => [group, patchedFamily(groups[group], values)]),
    ),
  )
}

/**
 * What a search of the Details asks of the tuning: its words, folded, and how the reader sees a
 * group's name and a value's. `favourite`, in the view of the favourites alone: a value it marks.
 */
export type TuningSearch = {
  words: readonly string[]
  groupLabel: (group: string) => string
  fieldLabel: (group: string, field: string) => string
  favourite?: (group: string, field: string) => boolean
}

/**
 * The groups of the tuning (`RAGDOLL_SCHEMA.tuning`, a section of values each) a search draws, each
 * with the values it draws: every one with no search; else a group whose name answers whole, as
 * a section's title keeps its rows, and of the others the values whose names answer — in the
 * favourites view, those it marks. A group with none is not drawn: some 500 values are never all
 * mounted for a search, only those it finds.
 */
export function shownTuning(
  groups: Readonly<Record<string, FieldSchema>>,
  search: TuningSearch | null,
): Record<string, Record<string, FieldSchema>> {
  const shown: Record<string, Record<string, FieldSchema>> = {}
  for (const [group, schema] of Object.entries(groups)) {
    const fields = schema.properties
    if (!fields) continue
    if (!search) {
      shown[group] = fields
      continue
    }
    const { words, favourite } = search
    // The favourites view draws a marked value alone: no section title answers it.
    const whole = !favourite && matchesWords(search.groupLabel(group), words)
    const kept = whole
      ? fields
      : Object.fromEntries(
          Object.entries(fields).filter(
            ([field]) =>
              (!favourite || favourite(group, field)) &&
              (words.length === 0 || matchesWords(search.fieldLabel(group, field), words)),
          ),
        )
    if (Object.keys(kept).length) shown[group] = kept
  }
  return shown
}
