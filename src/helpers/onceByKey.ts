export type OnceByKey<T> = {
  /** The one read of `key`: started by the first ask, shared by every ask after it. */
  get(key: string): Promise<T>
  /** What `key` holds now, known already: the next ask answers it without a read. */
  set(key: string, value: T): void
  /** The next ask reads `key` again. */
  forget(key: string): void
}

/**
 * One promise per key, kept for every later ask, so many players of one file read it once. A
 * read that fails is forgotten: a file missing now may be there when it is asked for again.
 */
export function onceByKey<T>(load: (key: string) => Promise<T>): OnceByKey<T> {
  const held = new Map<string, Promise<T>>()
  return {
    get(key) {
      const known = held.get(key)
      if (known) return known
      const read = load(key)
      held.set(key, read)
      read.catch(() => {
        if (held.get(key) === read) held.delete(key)
      })
      return read
    },
    set(key, value) {
      held.set(key, Promise.resolve(value))
    },
    forget(key) {
      held.delete(key)
    },
  }
}
