/**
 * Generic Command history, shared by every engine. Command rather than snapshot: a stack of 4K
 * layers or a 200k-triangle mesh forbids photographing the state on every action.
 *
 * Pure functions rather than a mutable class — trivial to test, and it drops into a Zustand
 * store without a wrapper.
 */
export type Command<S> = {
  /** Identifies the kind of edit; two consecutive ones may later be merged on it. */
  id: string
  apply: (state: S) => S
  revert: (state: S) => S
  /**
   * When it answers true of the state at hand, nothing is pushed: a refusal is not a step, and
   * an entry that changed nothing is a ⌘Z the user watches do nothing.
   *
   * Asked rather than compared: a command may legitimately leave the state alone and still be a
   * step — a stroke lives in the engine's tiles, not in the document.
   */
  refuses?: (state: S) => boolean
  /**
   * Asked right after `apply` or `revert`: true when that move could not do what the command
   * records — the pixels it lays or gives back gone, its rule refusing the state a redo hands it.
   * The state then stays as it was. Not applied, it never stands in the history: not pushed, or,
   * redone, dropped with every step recorded after it, made on a state it no longer gives. Not
   * reverted, it stays done, and leaves with every step under it, which no undo can reach now —
   * the future stays: the steps above it were undone cleanly and remain redoable. Asked at once
   * rather than reported later: a jump would otherwise go on replaying the steps beyond it onto
   * the wrong state.
   */
  failed?: () => boolean
  /**
   * Lets go of what its last apply holds for the entry — pixels kept for an undo, a picture waiting
   * for a layer to come — when that entry will never stand in the history: a `composed` one whose
   * other part could not be done.
   */
  discard?: () => void
  /**
   * Whether its revert can be done now — false when what it pours back is gone: the pixels kept
   * for it, past the engine's budget. Asked by a `composed` entry of every part before it undoes
   * any, so that it is undone whole or not at all. Required only of a command that can be a part:
   * a stroke never is, and has none.
   */
  canRevert?: () => boolean
  /**
   * Holds what the command keeps out of the engine's budget until the release it returns is
   * called. A `composed` entry holds its parts for the whole of its apply or revert: a later part
   * would otherwise evict what an earlier one kept, which the rollback or the ⌘Z after it pours
   * back.
   */
  hold?: () => () => void
  /**
   * Whether its apply moves the state by a step — a turn, a flip, an invert — rather than setting
   * a value: two in a row are two steps, never merged into one (`runCoalescing`), whose undo would
   * take back only one of them.
   */
  relative?: true
  /**
   * What a `composed` entry is made of. Each part holds what it keeps under its own id, which goes
   * when the entry leaves the history.
   */
  parts?: readonly Command<S>[]
}

export type History<S> = {
  past: Command<S>[]
  future: Command<S>[]
  /**
   * The most recent command the stack has dropped, and the reason `markOf` is not simply the
   * last of `past`.
   *
   * Past the limit the oldest commands fall off, and undoing everything left then empties
   * `past` — which used to read as "back where the file was written", the state an untouched
   * document is in. It is not: the commands that fell off are still applied. This says which
   * one the empty stack now stands on, so the two cannot compare equal.
   */
  dropped: Command<S> | null
}

/** A session's worth of undo. Unbounded, the stack keeps every closure alive with it. */
export const HISTORY_LIMIT = 100

export function emptyHistory<S>(): History<S> {
  return { past: [], future: [], dropped: null }
}

/**
 * Where the history stands, as one value: the command it ended on, or the last one it dropped
 * when nothing is left. Identity, never a count — undoing back to where the file was written
 * makes the document clean again, which a counter would keep calling modified.
 */
export function markOf<T>(history: { past: readonly T[]; dropped: T | null }): T | null {
  return history.past.at(-1) ?? history.dropped
}

/** Typed on the stacks alone: every document family's history answers it, whatever it holds. */
export function canUndo(history: { past: readonly unknown[] }): boolean {
  return history.past.length > 0
}

export function canRedo(history: { future: readonly unknown[] }): boolean {
  return history.future.length > 0
}

export function run<S>(state: S, history: History<S>, command: Command<S>): [S, History<S>] {
  if (command.refuses?.(state)) return [state, history]

  const next = command.apply(state)
  if (command.failed?.()) return [state, history]
  const kept = [...history.past, command]
  const past = kept.slice(-HISTORY_LIMIT)
  // What fell off this time, or what had already fallen off before it.
  const dropped = kept.at(-HISTORY_LIMIT - 1) ?? history.dropped
  return [next, { past, future: [], dropped }]
}

/**
 * One convention for what a history entry is called. Coalescing turns on two consecutive commands
 * sharing an id, so a format drifting by a character would break it in silence — a drag costing
 * one undo per frame. Beside `composed` because every engine names entries the same way.
 */
export function commandId(label: string, ids: readonly string[]): string {
  return `${label}:${ids.join(',')}`
}

/**
 * What a partial patch is called: its label AND the fields it sets. Two entries merge on their id
 * keeping the last one's apply, which is exact only when both set the same fields — a size merged
 * into the words being typed came back on redo without the words.
 */
export const fieldsId = (label: string, changes: object): string =>
  commandId(label, Object.keys(changes).sort())

/**
 * Several commands as ONE entry in the history: applied in order, reverted in reverse — what the
 * user did in one gesture is one ⌘Z: three nodes nudged together, layers merged as one step. Done
 * or undone whole, never half (`canRevert`), its parts held as one step meanwhile (`hold`).
 */
export function composed<S>(id: string, parts: readonly Command<S>[]): Command<S> {
  let failed = false
  const canRevert = () => parts.every(part => part.canRevert?.() !== false)
  // Held only when a part holds anything: a drag of several layers makes one per pointer move.
  const held = parts.some(part => part.hold)
    ? () => {
        const releases = parts.map(part => part.hold?.())
        return () => releases.forEach(release => release?.())
      }
    : undefined
  // What a part has, the whole carries — no more: a gesture of plain parts still merges
  // (`runCoalescing`), and what no part holds is never held.
  const any = (has: (part: Command<S>) => unknown): boolean => parts.some(has)
  return {
    id,
    // A part not done is the whole not done: the parts done before it are undone — what they have
    // just kept is there, so they can be — and let go of what they hold for an entry that will
    // never stand.
    apply: state =>
      holding(held, () => {
        failed = false
        let current = state
        for (const [at, part] of parts.entries()) {
          current = part.apply(current)
          if (!part.failed?.()) continue
          failed = true
          for (let back = at - 1; back >= 0; back -= 1) {
            const done = parts[back]
            current = done.revert(current)
            if (done.failed?.())
              throw new Error(`${done.id} could not be undone just after it was done`)
            done.discard?.()
          }
          return state
        }
        return current
      }),
    // Every part asked first (`canRevert`): one that cannot be undone leaves the whole done, none
    // undone — never half.
    revert: state =>
      holding(held, () => {
        failed = !canRevert()
        if (failed) return state
        let current = state
        for (let at = parts.length - 1; at >= 0; at -= 1) {
          const part = parts[at]
          current = part.revert(current)
          if (part.failed?.())
            throw new Error(`${part.id} could not be undone though it said it could`)
        }
        return current
      }),
    canRevert: any(part => part.canRevert) ? canRevert : undefined,
    hold: held,
    failed: any(part => part.failed || part.canRevert) ? () => failed : undefined,
    relative: any(part => part.relative) ? true : undefined,
    // What its parts hold, they hold under their own ids, released with it: named only when a
    // part holds anything, so that a gesture of plain parts stays plain.
    parts: any(part => part.discard || part.parts) ? parts : undefined,
    discard: any(part => part.discard) ? () => parts.forEach(part => part.discard?.()) : undefined,
    // Refused only when EVERY part refuses: a gesture where one of three nodes cannot move is
    // still a gesture, and it is the whole that is pushed. Carried at all because a `composed`
    // that ignored its parts' refusals would push an entry doing nothing — the very thing
    // `refuses` was added to stop, silently defeated by the combinator of its own module.
    refuses: state => parts.every(part => part.refuses?.(state) === true),
  }
}

/** `move` run with what `hold` holds held until it is over, thrown or not (`Command.hold`). */
export function holding<T>(hold: (() => () => void) | undefined, move: () => T): T {
  const release = hold?.()
  try {
    return move()
  } finally {
    release?.()
  }
}

/**
 * One field of the state replaced, and that field alone given back: what sits beside it in the
 * state — an armed layer, a folded group — is written outside the history and must not come back
 * with ⌘Z. Captured as it is applied, so the command survives being redone.
 */
export function replaceField<S, K extends keyof S>(
  id: string,
  key: K,
  next: (previous: S[K]) => S[K],
): Command<S> {
  // A flag rather than a sentinel: `null` and `undefined` are both values a field may hold.
  let captured = false
  let before: S[K] | undefined

  return {
    id,
    apply: state => {
      before = state[key]
      captured = true
      return { ...state, [key]: next(state[key]) }
    },
    revert: state => (captured ? { ...state, [key]: before } : state),
  }
}

/**
 * Runs a command as the continuation of the one before it, when both are the same edit of the
 * same node — which is what `id` says. Dragging a field emits dozens of values a second, and a
 * stack where ⌘Z gives back one pixel of a drag is a stack nobody can use.
 *
 * Only the caller knows whether two commands belong to the same gesture, so nothing here
 * decides it: `runCommand` merges while a gesture is open and never outside one, which is what
 * keeps two successive drags of the same field two entries.
 */
export function runCoalescing<S>(
  state: S,
  history: History<S>,
  command: Command<S>,
): [S, History<S>] {
  if (command.refuses?.(state)) return [state, history]

  const last = history.past.at(-1)
  // Only plain commands merge: the entry keeps the first one's revert and the last one's apply,
  // and nothing else — a keep, a hold or a part would be lost with the rest; a failure too, unless
  // both say it by the one check their gesture shares.
  if (!last || last.id !== command.id || !continues(last, command))
    return run(state, history, command)

  const next = command.apply(state)
  // Not done: the entry stays as it was.
  if (command.failed?.()) return [state, history]
  return [
    next,
    {
      ...history,
      past: [...history.past.slice(0, -1), coalesce(last, command)],
      future: [],
    },
  ]
}

/**
 * Whether `command` continues `last` as one entry: each is its apply and its revert, nothing else
 * to keep with it, and sets a value rather than moving by a step (`relative`) — and both say
 * whether they could be done by the same check, or by none: one a gesture shares among its steps
 * (`MaskShiftPort.failed`), which the entry keeps.
 */
const continues = <S>(last: Command<S>, command: Command<S>): boolean =>
  [last, command].every(plain) && last.failed === command.failed

const plain = <S>(command: Command<S>): boolean =>
  !command.canRevert && !command.hold && !command.discard && !command.parts && !command.relative

/**
 * Applies where the gesture has got to, reverts where it began: the first command captured the
 * original value as it ran, and every command that merges into it sets an absolute value rather
 * than a step — so the last one alone describes the whole gesture forwards. The check both share,
 * if any, says whether the last move of either could be done (`continues`).
 */
function coalesce<S>(first: Command<S>, second: Command<S>): Command<S> {
  const merged = { id: first.id, apply: second.apply, revert: first.revert }
  return first.failed ? { ...merged, failed: first.failed } : merged
}

export function undo<S>(state: S, history: History<S>): [S, History<S>] {
  const command = history.past.at(-1)
  if (!command) return [state, history]
  const back = command.revert(state)
  // Not undone, it stays done — the one the history now stands on (`dropped`) — and every step
  // under it leaves with it (`failed`); a jump stops there.
  if (command.failed?.()) return [state, { ...history, past: [], dropped: command }]
  return [
    back,
    { ...history, past: history.past.slice(0, -1), future: [command, ...history.future] },
  ]
}

/**
 * Drops an entry the caller can no longer replay, and everything the stack would have to step
 * over to reach it. Undo is sequential, so an entry left behind a missing one is unreachable
 * anyway — leaving it in place would show a ⌘Z that does nothing rather than one that has run
 * out, which is the difference between a limit and a bug.
 *
 * Here rather than in the store, so that the one rule about `dropped` — a command that leaves
 * `past` while staying applied has to be remembered — is written where the type lives.
 */
export function forget<S>(history: History<S>, commandId: string): History<S> {
  const behind = history.past.findIndex(command => command.id === commandId)
  const ahead = history.future.findIndex(command => command.id === commandId)
  if (behind < 0 && ahead < 0) return history

  return {
    past: behind < 0 ? history.past : history.past.slice(behind + 1),
    // Redo runs forwards, so a hole in the future cuts everything past it instead.
    future: ahead < 0 ? history.future : history.future.slice(0, ahead),
    dropped: behind < 0 ? history.dropped : (history.past[behind] ?? history.dropped),
  }
}

/**
 * Reverts the last command and forgets it, rather than moving it to the redo stack. For a
 * gesture that turned out to be a no-op — a guide pulled off a ruler and dropped back on it —
 * where `undo` would leave ⌘Y able to resurrect what the user just threw away.
 */
export function discardLast<S>(state: S, history: History<S>): [S, History<S>] {
  const [back, undone] = undo(state, history)
  // Not undone, it stays done, as `undo` leaves it; undone, nothing waits for ⇧⌘Z.
  return [back, undone === history ? history : { ...undone, future: history.future }]
}

export function redo<S>(state: S, history: History<S>): [S, History<S>] {
  const [command, ...rest] = history.future
  if (!command) return [state, history]
  const next = command.apply(state)
  // Not redone: it and every step recorded after it leave (`failed`), the state as it was.
  if (command.failed?.()) return [state, { ...history, future: [] }]
  return [next, { ...history, past: [...history.past, command], future: rest }]
}
