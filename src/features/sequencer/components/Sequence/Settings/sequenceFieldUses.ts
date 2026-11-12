import { usToSeconds, type Us } from '@shared/domain/time'
import type { SequenceAnimSection, SequenceTrack } from '@/model/sequence'
import { computes, segmentKind } from '@/runtime/sequenceCurve'

/**
 * Which fields of a pick change anything on screen, read as the runtime reads them, so a row that
 * would do nothing is greyed with what to do first: `segmentAt` (`runtime/sequenceCurve.ts`) for
 * a key, and the engine's animation track for an animation section (a loop reads past the clip's
 * end only; the fades always ease the weight over the model's own animation).
 */

/**
 * What a key's row waits on: a key after it or before it on its track, the key before it or this
 * one made a curve, or a slope mode other than auto.
 */
export type KeyWait = 'nextKey' | 'previousKey' | 'cubicBefore' | 'cubicHere' | 'autoSlope'

/** Each row of a key, and what it waits on; `null` where it changes something now. */
type KeyWaits = Record<
  'interpolation' | 'tangents' | 'slope' | 'arrive' | 'leave' | 'weights',
  KeyWait | null
>

type Picked = { track: SequenceTrack; time: Us }

/**
 * A row waits only where the engine never reads it. A segment goes from a key to the next one,
 * shaped by the first key's interpolation, and only a cubic segment reads slopes: the first key's
 * `leave` and the next key's `arrive` — a linear key before a cubic one is a cubic segment too, so
 * that cubic key's interpolation and `arrive` count. The ends of a channel are read only by its
 * extrapolation: a `linear` one past the last key reads that key's interpolation and `leave`, and
 * a `linear` one before the first reads its `arrive`. A linear key's slopes are its chords, never
 * read, and an auto key's are the engine's own (`computes`): its slope row waits for another mode.
 */
function waitsOf({ track, time }: Picked): KeyWaits {
  let reads = false
  let ahead = false
  let previous = false
  let leaves = false
  let arrives = false
  let linearIn = false
  let auto = false
  for (const channel of track.channels) {
    const { keys } = channel
    const at = keys.findIndex(key => key.time === time)
    const key = keys[at]
    if (!key) continue
    const after = keys[at + 1]
    const before = keys[at - 1]
    // The channel's extrapolation reads the key at its end, as the engine's `extended` does.
    const goesOn = after === undefined && channel.postInfinity === 'linear'
    const comesIn = before === undefined && channel.preInfinity === 'linear'
    linearIn ||= comesIn
    auto ||= computes(key)
    ahead ||= after !== undefined || goesOn
    previous ||= before !== undefined
    reads ||= ahead || comesIn || before?.interpolation === 'linear'
    leaves ||= key.interpolation === 'cubic' && (after !== undefined || goesOn)
    arrives ||=
      key.interpolation !== 'linear' &&
      ((before !== undefined && segmentKind(before, key) === 'cubic') ||
        (comesIn && key.interpolation === 'cubic'))
  }
  const tangents =
    leaves || arrives ? null : ahead ? 'cubicHere' : previous ? 'cubicBefore' : 'nextKey'
  const slope = tangents ?? (auto ? 'autoSlope' : null)
  return {
    interpolation: reads ? null : 'nextKey',
    tangents,
    slope,
    // Weights count where the slopes do: the same wait, but freed by any key picked.
    weights: slope,
    arrive: arrives ? null : previous ? 'cubicBefore' : linearIn ? 'cubicHere' : 'previousKey',
    leave: leaves ? null : ahead ? 'cubicHere' : 'nextKey',
  }
}

/**
 * The rows of the first key picked. A change of transition, of slope mode or of weight mode goes
 * to every key picked, so those rows are free when any of them uses them; the slopes are the
 * first's alone.
 */
export function keyWaits(picked: readonly [Picked, ...Picked[]]): KeyWaits {
  const [first] = picked
  const all = picked.map(waitsOf)
  const own = waitsOf(first)
  const freed = (row: 'interpolation' | 'tangents' | 'weights') =>
    all.some(waits => waits[row] === null) ? null : own[row]
  return {
    ...own,
    interpolation: freed('interpolation'),
    tangents: freed('tangents'),
    weights: freed('weights'),
  }
}

/**
 * A loop only reads past the clip's end (the engine's `loop` of a section): a section that stops
 * inside its clip plays the same either way. `length`: the clip's, in seconds; a motion file's is
 * not known without reading it, and then nothing proves the loop does nothing.
 */
export function sectionReachesClipEnd(section: SequenceAnimSection, length: number | undefined) {
  if (length === undefined) return true
  // The cut clip's end is the clip's, less what is cut at its end; the first lap starts into it.
  const played =
    usToSeconds(section.duration) * section.playRate +
    usToSeconds(section.firstLoopStartOffset ?? 0)
  return played >= length - usToSeconds(section.offset) - usToSeconds(section.endOffset ?? 0)
}
