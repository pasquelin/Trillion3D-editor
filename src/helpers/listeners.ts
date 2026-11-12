/**
 * A set of listeners: `on` adds one and answers what takes it off again, `emit` tells each in turn.
 * Shared because a store or a registry otherwise writes the same three moves around its `Set`.
 */
export function listeners<T = void>(): {
  on(listener: (value: T) => void): () => void
  emit(value: T): void
  /** Takes every listener off. */
  clear(): void
} {
  const set = new Set<(value: T) => void>()
  return {
    on(listener) {
      set.add(listener)
      return () => void set.delete(listener)
    },
    // Over a copy: a listener added while it runs waits for the next emit.
    emit(value) {
      for (const listener of [...set]) listener(value)
    },
    clear: () => set.clear(),
  }
}
