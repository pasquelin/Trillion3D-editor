import { afterAll, beforeEach, vi } from 'vitest'

/** An idle moment with all the time a callback could want. */
export const ALL_THE_TIME: IdleDeadline = { didTimeout: false, timeRemaining: () => Infinity }

/** What the page gives a callback run once its wait is over: no time left. */
export const TIMED_OUT: IdleDeadline = { didTimeout: true, timeRemaining: () => 0 }

/**
 * An idle callback for the page, in place of the one jsdom lacks: each runs on the next task, told
 * `deadline` — all the time it wants unless a test makes the page busier. Without it, the work the
 * page puts off until it is idle (`whenIdle`) waits out its whole limit.
 */
export function idlePage(): { deadline: IdleDeadline } {
  const idle = { deadline: ALL_THE_TIME }
  beforeEach(() => {
    idle.deadline = ALL_THE_TIME
    vi.stubGlobal('requestIdleCallback', (run: IdleRequestCallback): number =>
      window.setTimeout(() => run(idle.deadline), 0),
    )
    vi.stubGlobal('cancelIdleCallback', (asked: number) => window.clearTimeout(asked))
  })
  // Once the suite is over, not after each test: an engine disposed after it cancels its weighing.
  afterAll(() => {
    vi.unstubAllGlobals()
  })
  return idle
}
