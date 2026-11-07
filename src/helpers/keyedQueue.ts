/**
 * Tasks run one after the other for each key, each once the one before it has settled: how a file
 * is read, changed and written back. Started together — two quick edits, an agent's parallel
 * calls — both would read the same file, and the second write would drop the first. A task that
 * failed was told to its own caller; the next one runs all the same.
 */
export function keyedQueue(): <T>(key: string, task: () => Promise<T>) => Promise<T> {
  const tails = new Map<string, Promise<unknown>>()
  return <T>(key: string, task: () => Promise<T>): Promise<T> => {
    const turn = (tails.get(key) ?? Promise.resolve()).then(() => task())
    const tail = turn.catch(() => undefined)
    tails.set(key, tail)
    // Let go once nothing waits behind it: only the keys being written are held.
    void tail.then(() => {
      if (tails.get(key) === tail) tails.delete(key)
    })
    return turn
  }
}
