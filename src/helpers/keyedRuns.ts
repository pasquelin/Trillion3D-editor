/** The keys with a task under way (`during`), and whether one has (`has`). */
export type KeyedRuns = {
  has: (key: string) => boolean
  /** `task` run with `keys` — one, or several held together — counted under way until it ends. */
  during: <T>(keys: string | readonly string[], task: () => Promise<T>) => Promise<T>
}

/**
 * The keys with a task under way, counted: two at once on one key, the first done leaves the key
 * held until the second is. How a document tells its own writes of a file from a change made
 * outside: with one flag per file, the first of two saves cleared it, and the second's write was
 * read back over the scene's history.
 */
export function keyedRuns(): KeyedRuns {
  const runs = new Map<string, number>()
  return {
    has: key => runs.has(key),
    async during(keys, task) {
      const held = typeof keys === 'string' ? [keys] : keys
      for (const key of held) runs.set(key, (runs.get(key) ?? 0) + 1)
      try {
        return await task()
      } finally {
        for (const key of held) {
          const left = (runs.get(key) ?? 1) - 1
          if (left > 0) runs.set(key, left)
          else runs.delete(key)
        }
      }
    },
  }
}
