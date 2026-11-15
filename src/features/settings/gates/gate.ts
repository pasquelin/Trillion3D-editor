import type { FieldSchema } from '@/engine/engineSchema'
import { holds, readsSky, type Condition } from './conditions'
import type { SettingFacts } from './settingFacts'

/** Where a field lives: its schema run (`FieldSource`), or `line`, the window's own registry. */
export type GateSource = 'settings' | 'physics' | 'compiler' | 'line'

/**
 * One rule of the tables (`tables/`): these fields do nothing unless `when` holds, and `reason`
 * says what to turn on, and where. The table's order counts: the first gate that fails is the one
 * a row quotes, so a root comes before what hangs from it.
 */
export type Gate = {
  /** The engine's settings when unset. */
  source?: GateSource
  fields: readonly string[]
  when: Condition
  /** One key per reason, not per field: `engineFields.gates.*`, `settings.gates.*`. */
  reason: string
}

/** The key of a reason, in the group of `engineFields.gates` a table keeps its own under. */
export const reasonIn =
  (group: string) =>
  (name: string): string =>
    `engineFields.gates.${group}.${name}`

/** Why a line a group's named level writes takes no change: one reason for every such setting. */
export const GROUP_LEVEL_REASON = reasonIn('qualityLevel')('groupLevelWrites')

/** What a field is known by across sources, the same name meaning another field elsewhere. */
export const gateKey = (source: GateSource, name: string): string => `${source}:${name}`

/**
 * The first failing gate of each greyed field, by `gateKey`. Run once per change of the facts. A
 * gate that waits on the sky while the project switches the sky off says so (`skyOffReason`): the
 * part its own reason names is turned on nowhere then.
 */
export function gateReasons(
  gates: readonly Gate[],
  facts: SettingFacts,
): ReadonlyMap<string, string> {
  const reasons = new Map<string, string>()
  for (const { source = 'settings', fields, when, reason } of gates) {
    if (holds(when, facts)) continue
    const said = facts.skyOffReason !== undefined && readsSky(when) ? facts.skyOffReason : reason
    for (const field of fields) {
      const key = gateKey(source, field)
      if (!reasons.has(key)) reasons.set(key, said)
    }
  }
  // A group on a named level writes its settings after the values: one rule for all of them, below
  // the tables, which quote a root before what hangs from it.
  for (const field of facts.levelWritten) {
    const key = gateKey('settings', field)
    if (!reasons.has(key)) reasons.set(key, GROUP_LEVEL_REASON)
  }
  return reasons
}

type Fields = Readonly<Record<string, FieldSchema>>

/**
 * What a screen draws of a run: hiding is by `gateKey`, as for the gates, and the answer is one
 * object per run, so a memoised row stays memoised and a search is built once.
 */
export function fieldsShownBy(
  hidden: ReadonlySet<string>,
): (source: GateSource, fields: Fields) => Fields {
  const shown = new WeakMap<Fields, Map<GateSource, Fields>>()
  return (source, fields) => {
    const bySource = shown.get(fields) ?? new Map<GateSource, Fields>()
    shown.set(fields, bySource)
    const held = bySource.get(source)
    if (held) return held
    const kept = Object.fromEntries(
      Object.entries(fields).filter(([name]) => !hidden.has(gateKey(source, name))),
    )
    bySource.set(source, kept)
    return kept
  }
}
