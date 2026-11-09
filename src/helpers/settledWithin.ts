/**
 * Waits on a store: settled with what `check` answers once it answers (anything but undefined), or
 * after `ms` with what `late` answers — a value as it stands, or a throw that rejects; `ms` null,
 * for as long as it takes. Written apart from `waitUntil` (`@shared/promises`), which refuses a
 * clock on purpose. Its listener is let go of once it settles.
 */
export function settledWithin<T>(
  ms: number | null,
  subscribe: (listener: () => void) => () => void,
  check: () => T | undefined,
  late: () => T,
): Promise<T> {
  const now = check()
  if (now !== undefined) return Promise.resolve(now)
  return new Promise((resolve, reject) => {
    const stopWaiting = () => {
      stop()
      clearTimeout(timer)
    }
    const stop = subscribe(() => {
      const found = check()
      if (found === undefined) return
      stopWaiting()
      resolve(found)
    })
    const timer =
      ms === null
        ? undefined
        : setTimeout(() => {
            stopWaiting()
            try {
              resolve(late())
            } catch (error) {
              reject(error)
            }
          }, ms)
  })
}
