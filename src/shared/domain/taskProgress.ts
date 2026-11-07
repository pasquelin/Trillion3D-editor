/**
 * What a long task in flight says — AI Desktop Studio's `taskProgress.ts`, without what crosses its
 * process boundary: the editor has none.
 *
 * Handed to whatever does the work, wherever its loop lives. Both optional: a caller with nobody
 * watching would otherwise have to invent one.
 */
export type TaskWatch = {
  /** Called as each unit lands. `total` is whatever the loop counts — faces, pictures, bytes. */
  onStep?: (done: number, total: number) => void
  signal?: AbortSignal
}

/**
 * A share of the work, with nothing to divide by answered as nothing done: `0/0` is `NaN`, which a
 * progress bar draws as an empty track and a percentage prints as `NaN %`.
 */
export function taskRatio(done: number, total: number): number {
  return total > 0 ? done / total : 0
}
