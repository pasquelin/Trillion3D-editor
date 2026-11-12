/** The keys with a task under way (`during`), or held (`hold`), and whether one is (`has`). */
type KeyedRuns = {
  has: (key: string) => boolean
  /** `keys` — one, or several together — counted held until the release it gives is called. */
  hold: (keys: string | readonly string[]) => () => void
  /** `task` run with `keys` held until it ends. */
  during: <T>(keys: string | readonly string[], task: () => Promise<T>) => Promise<T>
  /** How many tasks run with `during` on `key` have ended without failing: a count to compare. */
  completed: (key: string) => number
}

/**
 * The keys with a task under way, counted: two at once on one key, the first done leaves the key
 * held until the second is. How a document tells its own writes of a file from a change made
 * outside: with one flag per file, the first of two saves cleared it, and the second's write was
 * read back over the scene's history.
 */
export function keyedRuns(): KeyedRuns {
  const runs = new Map<string, number>()
  const ends = new Map<string, number>()
  function hold(keys: string | readonly string[]): () => void {
    const held = typeof keys === 'string' ? [keys] : keys
    for (const key of held) runs.set(key, (runs.get(key) ?? 0) + 1)
    return () => {
      for (const key of held) {
        const left = (runs.get(key) ?? 1) - 1
        if (left > 0) runs.set(key, left)
        else runs.delete(key)
      }
    }
  }
  return {
    has: key => runs.has(key),
    completed: key => ends.get(key) ?? 0,
    hold,
    async during(keys, task) {
      const release = hold(keys)
      try {
        const done = await task()
        for (const key of typeof keys === 'string' ? [keys] : keys)
          ends.set(key, (ends.get(key) ?? 0) + 1)
        return done
      } finally {
        release()
      }
    },
  }
}
