/** A read under way for a key, and whether it is still the one that key waits for. */
type Inflight<T> = {
  /** The read of `key` under way, if any. */
  get: (key: string) => Promise<T> | undefined
  /**
   * The read of `key` under way, shared by every ask; else `start` — which releases nothing before
   * its first await, the entry being held once it returns —, handed a `current` that tells
   * whether this read is still the one `key` waits for (it is not once `release` let it go). The
   * entry goes when its read settles, so a read that hangs or fails holds no later ask.
   */
  share: (key: string, start: (current: () => boolean) => Promise<T>) => Promise<T>
  /** `key` no longer waits for its read under way: it stands nowhere, and the next ask starts anew. */
  release: (key: string) => void
}

/**
 * Keyed in-flight reads, coalesced: how a file asked for at once is read once. Unlike `onceByKey`,
 * which keeps a read for every later ask, nothing is held once the read settles.
 */
export function keyedInflight<T>(): Inflight<T> {
  const reads = new Map<string, { token: object; read: Promise<T> }>()
  return {
    get: key => reads.get(key)?.read,
    share(key, start) {
      const known = reads.get(key)
      if (known) return known.read
      const token = {}
      let started = false
      // Current while `start` runs before its first await (no release can come then), and after
      // while the entry is this read's.
      const current = () => !started || reads.get(key)?.token === token
      const read = start(current)
      reads.set(key, { token, read })
      started = true
      const settled = () => {
        if (current()) reads.delete(key)
      }
      read.then(settled, settled)
      return read
    },
    release: key => void reads.delete(key),
  }
}
