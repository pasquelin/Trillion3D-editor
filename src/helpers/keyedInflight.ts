/** A read under way for a key, and whether it is still the one that key waits for. */
type Inflight<T> = {
  /** The read of `key` under way, if any. */
  get: (key: string) => Promise<T> | undefined
  /**
   * The read of `key` under way, shared by every ask; else `start`, handed a `current` that tells
   * whether this read is still the one `key` waits for (it is not once `release` let it go). The
   * entry goes when its read settles, so a read that hangs or fails holds no later ask.
   */
  share: (key: string, start: (current: () => boolean) => Promise<T>) => Promise<T>
  /** `key` no longer waits for its read under way: it stands nowhere, and the next ask starts anew. */
  release: (key: string) => void
}

/** Keyed in-flight reads, coalesced: how a file asked for at once is read once. */
export function keyedInflight<T>(): Inflight<T> {
  const reads = new Map<string, { token: object; read: Promise<T> }>()
  return {
    get: key => reads.get(key)?.read,
    share(key, start) {
      const known = reads.get(key)
      if (known) return known.read
      const token = {}
      const current = () => reads.get(key)?.token === token
      const read = start(current)
      // `current` is asked once `start` has awaited: the entry is set by then.
      reads.set(key, { token, read })
      const settled = () => {
        if (current()) reads.delete(key)
      }
      read.then(settled, settled)
      return read
    },
    release: key => void reads.delete(key),
  }
}
