import { markOf, redo, undo, type History } from './history'

/**
 * The two moves of the Undo History panel, over `history.ts`'s commands — beside it rather than in
 * it, as that file stays ADS's own, line for line.
 */

/**
 * Undone or redone until `applied` steps stand, as one result: the caller writes it once, so what
 * follows the document rebuilds once, not once per step crossed. The same history when nothing
 * moved.
 */
export function jumpTo<S>(state: S, history: History<S>, applied: number): [S, History<S>] {
  const target = Math.max(0, Math.min(applied, history.past.length + history.future.length))
  let at = state
  let steps = history
  while (steps.past.length > target) [at, steps] = undo(at, steps)
  while (steps.past.length < target) [at, steps] = redo(at, steps)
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
 * The moves along a history every store of documents makes — ⌘Z, ⇧⌘Z, the Undo History's jump
 * and « Discard History » —, over how it reads the document of `key` (null when none is held)
 * and writes one back. Each writes once; the first three answer whether anything moved.
 */
export function createKeyedHistory<K, S>(
  read: (key: K) => HeldHistory<S> | null,
  write: (key: K, state: S, history: History<S>) => void,
) {
  const moved = (key: K, move: (state: S, history: History<S>) => [S, History<S>]) => {
    const held = read(key)
    if (!held) return false
    const [state, history] = move(held.state, held.history)
    if (history === held.history) return false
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
