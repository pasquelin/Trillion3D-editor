import type { Us } from '@shared/domain/time'
import { createClock } from '@/engines/timeline/clock'

export type SequenceClock = {
  /** Counts from `from`: a play, a seek, a loop going round. */
  start(from: Us): void
  /** Where the head is now. */
  now(): Us
}

/** A sound output's clock, in seconds, while it runs; null when it does not. */
export const runningTime = (
  out: { readonly state: string; readonly currentTime: number } | null,
): number | null => (out?.state === 'running' ? out.currentTime : null)

/**
 * A sequence's head on the sound's clock while that runs — ADS's transport clock (`clock.ts`):
 * a head that adds frame times up drifts from its sounds audibly in under a minute, and a long
 * frame (a pipeline compiled, a tab in the background) puts it behind them for good. Otherwise
 * on `monotonic`, in milliseconds. When the sound starts or stops running (a paused game holds
 * it), the head goes on from where it stood: read on the other clock, its time is nonsense.
 */
export function createSequenceClock(
  audioTime: () => number | null,
  monotonic: () => number,
): SequenceClock {
  const clock = createClock({ audioTime, monotonic })
  let onSound = false
  /** The head at the last reading, and `monotonic` then. */
  let last: Us = 0
  let readAt = 0
  const start = (from: Us) => {
    clock.start(from)
    onSound = audioTime() !== null
    last = from
    readAt = monotonic()
  }
  return {
    start,
    now() {
      const sound = audioTime() !== null
      if (sound !== onSound) start(last + Math.round((monotonic() - readAt) * 1_000))
      last = clock.now()
      readAt = monotonic()
      return last
    },
  }
}
