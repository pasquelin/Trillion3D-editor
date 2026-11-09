/**
 * What a piece of work run without an idle callback is told: no time left, so that work cut in
 * pieces does one and asks again, rather than freezing the page doing all of it in one turn.
 */
const NO_TIME_LEFT: IdleDeadline = { didTimeout: true, timeRemaining: () => 0 }

/**
 * Runs `run` once the page is idle — at the latest after `limit` ms — with how long it may take,
 * and returns what cancels it. Where the page has no idle callback (Safari), after `late` ms, told
 * it has no time left (`NO_TIME_LEFT`).
 */
export function whenIdle(
  run: (deadline: IdleDeadline) => void,
  limit: number,
  late = 0,
): () => void {
  if (typeof requestIdleCallback === 'function') {
    const asked = requestIdleCallback(run, { timeout: limit })
    return () => cancelIdleCallback(asked)
  }
  const asked = setTimeout(() => run(NO_TIME_LEFT), late)
  return () => clearTimeout(asked)
}
