import { actionInProgress } from '@/core/actions/registry'
import { cachedOn } from '@/engines/core/cachedOn'
import { actorsById } from '@/model/hierarchy'
import type { Level } from '@/model/level'
import { isRecord } from '@shared/guards'

/**
 * What one undo step was, as its title in the Undo History says it: the action that pushed it —
 * menu, panel, shortcut or agent alike — and when. Held beside the histories rather than in them:
 * `core/history.ts` is the studio's, and a step pushed outside any action (a gizmo drag) still
 * has its command id to be read by.
 */
type StepLabel = {
  /** `level.updateActor`; null for an edit no action ran (the viewport's handles). */
  action: string | null
  /** The action's i18n title, null with it. */
  title: string | null
  /** The actors it named, by id — the scene's steps only. */
  actors: readonly string[]
  /** Epoch milliseconds, when the step was pushed — or last extended, for a drag. */
  at: number
}

/** What every history of the editor is, as far as naming its steps goes. */
export type HistoryLike = {
  past: readonly { id: string }[]
  future: readonly { id: string }[]
  dropped: unknown
}

const LABELS = new WeakMap<object, StepLabel>()

/** The actor ids an action's input names: `id`, `ids`, `actorId`. */
function actorsIn(input: unknown): string[] {
  if (!isRecord(input)) return []
  const named = [input.id, input.actorId, ...(Array.isArray(input.ids) ? input.ids : [])]
  return named.filter((one): one is string => typeof one === 'string')
}

/** The actor ids a command id carries after its kind: `move:<id>:3`, `update:<a>,<b>:color`. */
function actorsOfCommand(id: string, level: Level): string[] {
  const [, ids = ''] = id.split(':')
  const byId = actorsById(level)
  return ids.split(',').filter(one => byId.has(one))
}

/** The kind of edit a command id says: its first segment, `move`, `update`, `terrain`. */
const commandKind = (id: string): string => id.split(':')[0] ?? id

/**
 * Names the entry that has just landed on top of `history`, after the action that ran it. A step
 * already named — one undone then redone — keeps its name. `level` reads the scene's actors.
 */
export function nameTop(history: HistoryLike, previous: HistoryLike | undefined, level?: Level) {
  const top = history.past.at(-1)
  if (!top || top === previous?.past.at(-1) || LABELS.has(top)) return
  const running = actionInProgress()
  const named = running && level ? actorsIn(running.input) : []
  LABELS.set(top, {
    action: running?.name ?? null,
    title: running?.title ?? null,
    actors: level ? (named.length ? named : actorsOfCommand(top.id, level)) : [],
    at: Date.now(),
  })
}

/** What one step of a stack says, wherever it stands in it. */
export type StepFacts = {
  /** The command id's first segment, what names a step no action ran. */
  kind: string
  action: string | null
  title: string | null
  actors: readonly string[]
  at: number | null
}

const FACTS = new WeakMap<object, StepFacts>()

/**
 * A step's facts, the same object for one named command: a row fed them holds while the stack
 * moves around it — a drag replaces only its own step.
 */
export function stepFacts(command: { id: string }): StepFacts {
  const kind = commandKind(command.id)
  const label = LABELS.get(command)
  if (!label) return { kind, action: null, title: null, actors: [], at: null }
  return cachedOn(FACTS, label, () => ({ kind, ...label }))
}

/** One step of a document's stack, read with its name. */
type HistoryStep = StepFacts & {
  /** How many entries stand applied once this one is: what a jump to it asks for. */
  applied: number
  /** Applied now, rather than undone and waiting for a redo. */
  done: boolean
  /** The last applied: where the scene stands. */
  current: boolean
}

/** The stack oldest first, the undone entries after the applied ones. */
export function historySteps(history: HistoryLike): HistoryStep[] {
  const applied = history.past.length
  return [...history.past, ...history.future].map((command, index) => ({
    ...stepFacts(command),
    applied: index + 1,
    done: index < applied,
    current: index === applied - 1,
  }))
}
