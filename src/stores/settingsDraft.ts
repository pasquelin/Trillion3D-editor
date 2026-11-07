import { create } from 'zustand'
import { isRecord } from '@shared/guards'
import { runAction } from '@/core/actions/registry'

/**
 * Where Apply writes one staged value: through the action an agent would run for it
 * (`editor.setSetting`, `engine.setSettings`, `project.update`…), so nothing the window sets is out
 * of an agent's reach. The value is written at `field` inside `input`, as `encode` turns it into
 * what the action takes (a switch into a period, « no limit » into null). Several values of one
 * action and one `input` are merged into ONE call, so Apply is one undo step per action rather
 * than one per row.
 */
export type DraftTarget = {
  action: string
  input: Readonly<Record<string, unknown>>
  field: readonly string[]
  encode?: (value: unknown) => unknown
}

export type StagedSetting = {
  /** The section it belongs to: what marks its entry in the column. */
  section: string
  value: unknown
  target: DraftTarget
}

type DraftState = {
  /**
   * What Apply would write, by the name a row reads it back under. Empty means nothing is
   * waiting. A value put back to what it was stays here: it is still a modification until it is
   * applied, and the row would otherwise lose its mark halfway through an edit.
   */
  staged: Readonly<Record<string, StagedSetting>>
  stage: (key: string, entry: StagedSetting) => void
  apply: () => Promise<void>
  cancel: () => void
}

/** `input` with `value` set at `field`, every branch on the way copied rather than mutated. */
function withValue(
  input: Readonly<Record<string, unknown>>,
  field: readonly string[],
  value: unknown,
): Record<string, unknown> {
  const [head, ...rest] = field
  if (head === undefined) return { ...input }
  const inner = input[head]
  return {
    ...input,
    [head]: rest.length === 0 ? value : withValue(isRecord(inner) ? inner : {}, rest, value),
  }
}

/** What `target`'s action is given for one value: encoded, at its field, inside `input`. */
export function inputFor(
  target: DraftTarget,
  value: unknown,
  input: Readonly<Record<string, unknown>> = target.input,
): Record<string, unknown> {
  return withValue(input, target.field, target.encode ? target.encode(value) : value)
}

/** Writes what was staged, each action once; a refusal is said rather than dropped with the buffer. */
async function write(entries: readonly StagedSetting[]): Promise<void> {
  const calls = new Map<string, { action: string; input: Record<string, unknown> }>()

  for (const { value, target } of entries) {
    const key = `${target.action}\u0000${JSON.stringify(target.input)}`
    const known = calls.get(key) ?? { action: target.action, input: { ...target.input } }
    calls.set(key, { ...known, input: inputFor(target, value, known.input) })
  }

  for (const { action, input } of calls.values()) await runAction(action, input)
}

/**
 * The editing buffer of the settings window: nothing is written until Apply — AI Desktop Studio's
 * `useSettingsDraft`, widened to the editor's several stores (see `DraftTarget`).
 *
 * It lives beside the stores rather than inside them, because it belongs to ONE window: the
 * panels, the viewport and an agent read what is stored, and none of them has any business
 * seeing what is being typed here.
 */
export const useSettingsDraft = create<DraftState>()((set, get) => ({
  staged: {},

  stage: (key, entry) => set(state => ({ staged: { ...state.staged, [key]: entry } })),

  apply: async () => {
    const entries = Object.values(get().staged)
    if (entries.length === 0) return

    // Cleared before the write rather than after: a buffer still holding the same values while
    // the stores answer would keep every row marked as modified.
    set({ staged: {} })
    await write(entries)
  },

  cancel: () => set({ staged: {} }),
}))

/** Whether anything is waiting. */
export function isSettingsDraftDirty(state: Pick<DraftState, 'staged'>): boolean {
  return Object.keys(state.staged).length > 0
}

/** Whether a row was changed and not applied yet: its dot. */
export function useSettingStaged(key: string): boolean {
  return useSettingsDraft(state => key in state.staged)
}

/**
 * What a control shows: the staged value where one was staged, the stored one everywhere else —
 * and the ONLY place that rule is applied: a row rewriting it inline is how the two drift apart.
 *
 * Selected down to the row's own entry: the buffer changes on every keystroke anywhere in the
 * window, and a row must only re-render for its own value.
 */
export function useDraftValue(key: string, stored: unknown): unknown {
  const staged = useSettingsDraft(state => state.staged[key])
  return staged ? staged.value : stored
}
