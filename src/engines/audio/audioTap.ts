import { pageContext, wakePageAudio } from '@/runtime/audio/pageContext'
import { CLIP_DB, FLOOR_DB } from './level'

/**
 * A listening point on the output, for the surfaces that draw what is being heard — AI Desktop
 * Studio's `AudioTap` (`engines/timeline/soundSchedule.ts`).
 *
 * Deliberately not an `AnalyserNode`: what a meter and a spectrum need of one is these three
 * members, and a port that handed the node over would drag Web Audio into every test that draws.
 * Both readers hand back a buffer they own and refill — copy it if you mean to keep it.
 */
export type AudioTap = {
  /** Where the signal stands right now, sample by sample, between −1 and 1. */
  levels: () => Float32Array
  /** The same instant by frequency, 0 to 255 a bin, spread from nothing to half the rate. */
  frequencies: () => Uint8Array
  sampleRate: number
}

/** ADS's `FFT_SIZE`: 1024 bins, fine enough to tell a bass note from the one above it. */
const FFT_SIZE = 2048

const taps = new WeakMap<HTMLMediaElement, { tap: AudioTap; close: () => void }>()

/**
 * What a media element plays, listened to on its way out — where ADS's video montage passes through
 * its one bus, the take editor plays through wavesurfer's own element, so the meter listens there.
 * Once per element: Web Audio refuses a second source on one. On the page's one context, as ADS's
 * `busFor` shares its own: a browser caps a page at a handful. The context is resumed here, which a
 * press of play is the gesture for — an element routed through a suspended context is silent —
 * unless a paused game holds the page's sound.
 */
export function listenTo(element: HTMLMediaElement): AudioTap | null {
  const known = taps.get(element)
  if (known) return known.tap
  const output = pageContext()
  if (!output) return null
  wakePageAudio()

  const analyser = output.createAnalyser()
  analyser.fftSize = FFT_SIZE
  // ADS's scale rather than the browser's −100/−30: a bin lands where the meter's bar would.
  analyser.minDecibels = FLOOR_DB
  analyser.maxDecibels = CLIP_DB
  const source = output.createMediaElementSource(element)
  source.connect(analyser).connect(output.destination)

  const samples = new Float32Array(analyser.fftSize)
  const bins = new Uint8Array(analyser.frequencyBinCount)
  const tap: AudioTap = {
    sampleRate: output.sampleRate,
    levels: () => {
      analyser.getFloatTimeDomainData(samples)
      return samples
    },
    frequencies: () => {
      analyser.getByteFrequencyData(bins)
      return bins
    },
  }
  taps.set(element, {
    tap,
    close: () => {
      source.disconnect()
      analyser.disconnect()
    },
  })
  return tap
}

/** What `listenTo` opened on the element, if anything. */
export const tapOf = (element: HTMLMediaElement | null): AudioTap | null =>
  (element && taps.get(element)?.tap) ?? null

/** The element's nodes taken off the output, its editor gone: a node left there is summed on. */
export function stopListening(element: HTMLMediaElement | null): void {
  if (!element) return
  taps.get(element)?.close()
  taps.delete(element)
}
