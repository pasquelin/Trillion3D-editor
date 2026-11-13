import { clampAtLeast } from '@shared/numeric'
import {
  cancelHeldGesture,
  currentEditGesture,
  isHeld,
  newEditGesture,
  steppedIn,
  writingCancelled,
  type EditGesture,
} from './gesture'
import { markOf, redo, undo, type History } from './history'

/**
 * The moves a store of documents makes along a history — the Undo History panel's jump and
 * « Discard History », and the keyed history every store of several documents writes once per move
 * — over `history.ts`'s steps, which know nothing of stores.
 */

/** `applied` held within what `history` holds: from no step applied to every one, undone ones too. */
const within = (
  history: { past: readonly unknown[]; future: readonly unknown[] },
  applied: number,
) => clampAtLeast(applied, 0, history.past.length + history.future.length)

/**
 * Undone or redone until `applied` steps stand, as one result: the caller writes it once, so what
 * follows the document rebuilds once, not once per step crossed. The same history when nothing
 * moved.
 */
export function jumpTo<S>(state: S, history: History<S>, applied: number): [S, History<S>] {
  const target = within(history, applied)
  let at = state
  let steps = history
  // One way only: a step that could not be undone takes the rest of the past with it, one that
  // could not be redone the rest of the future (`failed`), and the jump stops there — never to
  // redo what it has just undone.
  if (steps.past.length > target) while (steps.past.length > target) [at, steps] = undo(at, steps)
  else while (steps.past.length < target && steps.future.length > 0) [at, steps] = redo(at, steps)
  return [at, steps]
}

/**
 * « Discard History »: no step left either way. The entry the history stood on is kept as the one
 * it dropped (`markOf`), never compared away: what was modified stays modified.
 */
export function cleared<S>(history: History<S>): History<S> {
  return { past: [], future: [], dropped: markOf(history) }
}

/** A document as a store holds it, with its undo history. */
export type HeldHistory<S> = { state: S; history: History<S> }

/**
 * Whether a move to `applied` steps got there: a step on the way that could not be undone or
 * redone stops it short (`failed`), the history then standing on another mark than the one asked.
 */
export function reached<T>(
  before: { past: readonly T[]; future: readonly T[]; dropped: T | null },
  after: { past: readonly T[]; dropped: T | null },
  applied: number,
): boolean {
  const at = within(before, applied) - 1
  const { past, future, dropped } = before
  const asked = at < 0 ? dropped : at < past.length ? past[at] : future[at - past.length]
  return markOf(after) === asked
}

/**
 * The rest of a drag a ⌘Z took back, refused where a store would write it (`merges`): the run
 * that asked for it stops there, and the registry answers it done (`settle`).
 */
export class GestureCancelled extends Error {
  constructor() {
    super('The rest of a drag taken back by a move along its history lands nowhere')
  }
}

/**
 * The moves along a history every store of documents makes — ⌘Z, ⇧⌘Z, the Undo History's jump
 * and « Discard History » —, over how it reads the document of `key` (null when none is held)
 * and writes one back. Each writes once; the first three answer whether the history moved. It
 * keeps the gesture each key's last step was pushed in (ADS's rule: a field's steps merge inside
 * its gesture, never across two), which a store asks before it pushes (`merges`) and tells after
 * (`pushed`): a move cuts a held drag only when it takes back that drag's own step.
 */
export function createKeyedHistory<K, S>(
  read: (key: K) => HeldHistory<S> | null,
  write: (key: K, state: S, history: History<S>) => void,
) {
  const gestures = new Map<K, EditGesture | null>()
  const moved = (key: K, move: (state: S, history: History<S>) => [S, History<S>]) => {
    const drags = isHeld(gestures.get(key) ?? null)
    const held = read(key)
    if (!held) return false
    const [state, history] = move(held.state, held.history)
    if (history === held.history) return false
    // Mid-drag, the drag closes as one step and this takes it back whole (`cancelHeldGesture`):
    // only a move that took back that drag's own step, on its own document.
    if (drags) cancelHeldGesture()
    // The step before is another now: the next one merges into none, by gesture or by id.
    gestures.set(key, newEditGesture())
    write(key, state, history)
    return true
  }
  return {
    undo: (key: K): boolean => moved(key, undo),
    redo: (key: K): boolean => moved(key, redo),
    jump: (key: K, applied: number): boolean =>
      moved(key, (state, history) => jumpTo(state, history, applied)),
    /** The document stays as held, and so does whether it is modified (`cleared`). */
    clear(key: K): void {
      const held = read(key)
      if (held) write(key, held.state, cleared(held.history))
    },
    /**
     * Whether a step of `key` asked now merges into the one before: inside a gesture, only into
     * that gesture's; outside any, only where the store merges by its own ids (`byId`, a gizmo
     * drag's) and the step before had none. Throws `GestureCancelled` for the rest of a drag a ⌘Z
     * took back.
     */
    merges(key: K, byId = false): boolean {
      if (writingCancelled()) throw new GestureCancelled()
      const now = currentEditGesture()
      const last = gestures.get(key) ?? null
      return now === null ? byId && last === null : last === now
    },
    /**
     * Another history undone with `key`'s took a step (a scene's and its sequence's are one ⌘Z,
     * `jointHistory.ts`): as a step of its own would, it ends `key`'s redo, and outside a gesture
     * its next step merges into none by id — it would take back what came before that step. A
     * step of `key` taken in a gesture merges only inside it, so a step beside never ends it.
     */
    steppedBeside(key: K): void {
      if (currentEditGesture() === null && (gestures.get(key) ?? null) === null)
        gestures.set(key, newEditGesture())
      const held = read(key)
      if (held?.history.future.length) write(key, held.state, { ...held.history, future: [] })
    },
    /** A step of `key` was pushed, in the gesture under way: which has written (`steppedIn`). */
    pushed(key: K): void {
      gestures.set(key, steppedIn(currentEditGesture()))
    },
    /** `key` holds another document, or none: its next step merges into nothing before it. */
    forget(key: K): void {
      gestures.delete(key)
    },
    /** As `forget`, for every key: another project. */
    forgetAll(): void {
      gestures.clear()
    },
  }
}
