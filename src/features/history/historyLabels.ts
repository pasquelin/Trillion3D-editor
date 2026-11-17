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
  dropped: { id: string } | null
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

/**
 * What the steps no action names — a drag of the handles, a brush stroke — are called, by the edit
 * their command id says (`operationOf`), each its title's key.
 */
export type StepTitles = Readonly<Record<string, string>>

/** The titles any history may need; a kind adds its own (`DocumentHistory.titles`). */
export const OPERATION_TITLES: StepTitles = {
  move: 'undoHistory.kinds.move',
  terrain: 'undoHistory.kinds.terrain',
  foliage: 'undoHistory.kinds.foliage',
  sequenceEditor: 'undoHistory.kinds.sequenceEditor',
  'files.move': 'undoHistory.kinds.files',
}

/**
 * The edit a command id says: its kind and the word after it where `titles` names them as an
 * operation of their own — a picture's `layer:add:<id>` —, else its kind alone — `move:<actors>:3`,
 * `terrain`.
 */
function operationOf(id: string, titles: StepTitles): string {
  const [kind = id, word] = id.split(':')
  const named = `${kind}:${word}`
  return word !== undefined && named in titles ? named : kind
}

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
  /** What names a step no action ran (`operationOf`): `move`, `layer:add`. */
  operation: string
  action: string | null
  /** Its title's key: its action's, else its operation's (`StepTitles`); null for neither. */
  title: string | null
  actors: readonly string[]
  at: number | null
}

const FACTS = new WeakMap<object, StepFacts>()

/**
 * A step's facts, titled by `titles`, the same object for one named command: a row fed them holds
 * while the stack moves around it — a drag replaces only its own step.
 */
export function stepFacts(command: { id: string }, titles: StepTitles): StepFacts {
  const operation = operationOf(command.id, titles)
  const named = titles[operation] ?? null
  const label = LABELS.get(command)
  if (!label) return { operation, action: null, title: named, actors: [], at: null }
  return cachedOn(FACTS, label, () => ({ operation, ...label, title: label.title ?? named }))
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

/** The stack oldest first, the undone entries after the applied ones, titled by `titles`. */
export function historySteps(history: HistoryLike, titles: StepTitles): HistoryStep[] {
  const applied = history.past.length
  return [...history.past, ...history.future].map((command, index) => ({
    ...stepFacts(command, titles),
    applied: index + 1,
    done: index < applied,
    current: index === applied - 1,
  }))
}
