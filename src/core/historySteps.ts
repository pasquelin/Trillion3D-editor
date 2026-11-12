import { clampAtLeast } from '@shared/numeric'
import { cancelHeldGesture, isHeld, type EditGesture } from './gesture'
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
 * The moves along a history every store of documents makes — ⌘Z, ⇧⌘Z, the Undo History's jump
 * and « Discard History » —, over how it reads the document of `key` (null when none is held)
 * and writes one back. Each writes once; the first three answer whether the history moved.
 */
export function createKeyedHistory<K, S>(
  read: (key: K) => HeldHistory<S> | null,
  write: (key: K, state: S, history: History<S>) => void,
  /** The gesture `key`'s last step was pushed in, for a store that merges by gesture: a move cuts
   *  a held drag only when it takes back that drag's own step. */
  lastGesture?: (key: K) => EditGesture | null,
) {
  const moved = (key: K, move: (state: S, history: History<S>) => [S, History<S>]) => {
    // Read before the store reads its document, which may forget its gestures (`canvases`).
    const drags = lastGesture !== undefined && isHeld(lastGesture(key))
    const held = read(key)
    if (!held) return false
    const [state, history] = move(held.state, held.history)
    if (history === held.history) return false
    // Mid-drag, the drag closes as one step and this takes it back whole (`cancelHeldGesture`):
    // only a move that took back that drag's own step, on its own document.
    if (drags) cancelHeldGesture()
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
  }
}
