/**
 * Waits on a store: settled with what `check` answers once it answers (anything but undefined), or
 * after `ms` with what `late` answers — a value as it stands, or a throw that rejects; `ms` null,
 * for as long as it takes. A `check` that throws rejects too. Written apart from `waitUntil`
 * (`@shared/promises`), which refuses a clock on purpose. Its listener is let go of once it
 * settles, however it settles.
 */
export function settledWithin<T>(
  ms: number | null,
  subscribe: (listener: () => void) => () => void,
  check: () => T | undefined,
  late: () => T,
): Promise<T> {
  try {
    const now = check()
    if (now !== undefined) return Promise.resolve(now)
  } catch (error) {
    return Promise.reject(error)
  }
  return new Promise((resolve, reject) => {
    const stopWaiting = () => {
      stop()
      clearTimeout(timer)
    }
    const stop = subscribe(() => {
      try {
        const found = check()
        if (found === undefined) return
        stopWaiting()
        resolve(found)
      } catch (error) {
        stopWaiting()
        reject(error)
      }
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
