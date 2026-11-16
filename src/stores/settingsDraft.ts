import { create } from 'zustand'
import { partition } from '@shared/collections'
import { isRecord, messageOf } from '@shared/guards'
import { waitUntil } from '@shared/promises'
import { runAction } from '@/core/actions/registry'
import { refusalSentence, type Refusal } from '@/engine/engineSchema'
import { onProjectModules } from '@/engine/openProjectModules'
import { moduleOn, type ModuleTag, type ProjectModules } from '@/engine/projectModules'
import { i18n } from '@/i18n/i18n'
import { writeLog } from './editor'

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
  /**
   * What the action itself would refuse of a value, said before anything is written — the same
   * check it runs (`valueRefusal` of the engine's schema): null when the value is good.
   */
  check?: (value: unknown) => Refusal | null
}

export type StagedSetting = {
  /** The section it belongs to: what marks its entry in the column. */
  section: string
  /** The row's name as the person reads it, for the line said of a value refused. */
  label?: string
  /**
   * The engine module the row sets (a family's, its page's): switched off by the project, the
   * value leaves the draft, its row gone and its action refusing it (`dropModulesOff`).
   */
  module?: ModuleTag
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
  /** A write is under way: one at a time, and Apply, OK and Cancel wait for it. */
  writing: boolean
  stage: (key: string, entry: StagedSetting) => void
  /**
   * Writes what is staged; what an action refused stays staged. False while another write runs,
   * which is no answer about this one.
   */
  apply: () => Promise<boolean>
  cancel: () => void
  /** Resolves once no write is under way. */
  idle: () => Promise<void>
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

type Call = {
  action: string
  input: Readonly<Record<string, unknown>>
  keys: string[]
}

/**
 * Writes what was staged: a value its action would refuse (`DraftTarget.check`) is not sent but
 * said in the Output Log; the good ones of an action and one `input` go in ONE call, so one write
 * and one undo step. Returns the keys that were not written.
 */
async function write(staged: Readonly<Record<string, StagedSetting>>): Promise<Set<string>> {
  const kept = new Set<string>()
  const calls = new Map<string, Call>()

  for (const [key, entry] of Object.entries(staged)) {
    const { value, target } = entry
    const problem = target.check?.(value) ?? null
    if (problem !== null) {
      const reason = refusalSentence(problem, (words, values) => i18n.t(words, values))
      writeLog(
        'warning',
        target.action,
        i18n.t('settings.valueRefused', { name: entry.label ?? key, reason }),
      )
      kept.add(key)
      continue
    }
    const group = `${target.action}\u0000${JSON.stringify(target.input)}`
    const call = calls.get(group) ?? { action: target.action, input: target.input, keys: [] }
    call.input = inputFor(target, value, call.input)
    call.keys.push(key)
    calls.set(group, call)
  }

  for (const { action, input, keys } of calls.values()) {
    // A call that throws is said and kept staged, alone: the ones before it are written.
    const written = await runAction(action, input).then(
      result => result.ok,
      error => {
        writeLog('error', action, messageOf(error))
        return false
      },
    )
    if (!written) for (const key of keys) kept.add(key)
  }
  return kept
}

/**
 * The editing buffer of the settings window: nothing is written until Apply — AI Desktop Studio's
 * `useSettingsDraft`, widened to the editor's several stores (see `DraftTarget`).
 *
 * It lives beside the stores rather than inside them, because it belongs to ONE window: the
 * panels, the viewport and an agent read what is stored, and none of them has any business
 * seeing what is being typed here.
 */
export const useSettingsDraft = create<DraftState>()((set, get, store) => ({
  staged: {},
  writing: false,

  stage: (key, entry) => set(state => ({ staged: { ...state.staged, [key]: entry } })),

  apply: async () => {
    if (get().writing) return false
    const sent = get().staged
    if (Object.keys(sent).length === 0) return true
    set({ writing: true })
    let kept: Set<string>
    try {
      kept = await write(sent)
    } catch (error) {
      // Thrown outside the calls (a check, an encoder): nothing is vouched for, all stays.
      writeLog('error', 'settings', messageOf(error))
      kept = new Set(Object.keys(sent))
    }
    // Only what was sent and written leaves the buffer: an edit made meanwhile stays staged.
    set(state => ({
      writing: false,
      staged: Object.fromEntries(
        Object.entries(state.staged).filter(([key, entry]) => sent[key] !== entry || kept.has(key)),
      ),
    }))
    return true
  },

  cancel: () => set({ staged: {} }),

  idle: () => waitUntil(() => !get().writing, [wake => store.subscribe(wake)]),
}))

/**
 * The values of the draft of a module `modules` switches off leave it, said once in the Output
 * Log; the others stay. Their rows are gone, and Apply would send them to an action that refuses
 * them — and with them every value of the same call, which only Cancel would then free.
 */
function dropModulesOff(modules: ProjectModules): void {
  const staged = Object.entries(useSettingsDraft.getState().staged)
  const [kept, off] = partition(staged, ([, entry]) => moduleOn(modules, entry.module))
  if (off.length === 0) return
  useSettingsDraft.setState({ staged: Object.fromEntries(kept) })
  const names = off.map(([key, entry]) => entry.label ?? key).join(', ')
  writeLog('warning', 'settings', i18n.t('settings.valuesOfModuleOff', { names }))
}

// Heard as long as the editor runs: the draft is one, the window's. A hot reload of this file lets
// go of the listener it replaces, which would say each drop once more.
const stopDropping = onProjectModules(dropModulesOff)
import.meta.hot?.dispose(stopDropping)

/** Whether anything is waiting to be applied. */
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
