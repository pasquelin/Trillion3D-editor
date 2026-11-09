/**
 * Runs `run` once the page is idle — at the latest after `limit` ms —, and returns what cancels it.
 * Where the page has no idle callback (Safari), after `late` ms.
 */
export function whenIdle(run: () => void, limit: number, late = 0): () => void {
  if (typeof requestIdleCallback === 'function') {
    const asked = requestIdleCallback(() => run(), { timeout: limit })
    return () => cancelIdleCallback(asked)
  }
  const asked = setTimeout(run, late)
  return () => clearTimeout(asked)
}
