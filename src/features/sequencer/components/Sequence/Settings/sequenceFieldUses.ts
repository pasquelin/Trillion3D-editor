import { usToSeconds, type Us } from '@shared/domain/time'
import type {
  SequenceAnimLane,
  SequenceAnimSection,
  SequenceAnimTrack,
  SequenceTrack,
} from '@/model/sequence'

/**
 * Which fields of a pick change anything on screen, read as the runtime reads them, so a row that
 * would do nothing is greyed with what to do first: `segmentAt` (`runtime/sequenceCurve.ts`) for
 * a key, `sequencedPosesAt` (`runtime/sequenceAnimation.ts`) for an animation section.
 */

/**
 * What a key's row waits on: a key after it or before it on its track, the key before it or this
 * one made a curve, or a slope mode other than auto.
 */
export type KeyWait = 'nextKey' | 'previousKey' | 'cubicBefore' | 'cubicHere' | 'autoSlope'

/** Each row of a key, and what it waits on; `null` where it changes something now. */
export type KeyWaits = Record<
  'interpolation' | 'tangents' | 'slope' | 'arrive' | 'leave',
  KeyWait | null
>

type Picked = { track: SequenceTrack; time: Us }

/**
 * A segment goes from a key to the next one, shaped by the first key's interpolation; only a cubic
 * segment reads slopes, the first key's `leave` and the next key's `arrive`. So the last key's
 * interpolation is never read, and a key's `arrive` only counts behind a cubic key. An auto key's
 * slope is the editor's (`settledKeys`): it waits for another mode.
 */
function waitsOf({ track, time }: Picked): KeyWaits {
  let next = false
  let previous = false
  let leaves = false
  let arrives = false
  let auto = false
  for (const { keys } of track.channels) {
    const at = keys.findIndex(key => key.time === time)
    const key = keys[at]
    if (!key) continue
    auto ||= key.tangentMode === 'auto'
    next ||= keys[at + 1] !== undefined
    previous ||= at > 0
    leaves ||= keys[at + 1] !== undefined && key.interpolation === 'cubic'
    arrives ||= keys[at - 1]?.interpolation === 'cubic'
  }
  const ahead: KeyWait = next ? 'cubicHere' : 'nextKey'
  const tangents =
    leaves || arrives ? null : next ? 'cubicHere' : previous ? 'cubicBefore' : 'nextKey'
  return {
    interpolation: next ? null : 'nextKey',
    tangents,
    slope: tangents ?? (auto ? 'autoSlope' : null),
    arrive: arrives ? null : previous ? 'cubicBefore' : 'previousKey',
    leave: leaves ? null : ahead,
  }
}

/**
 * The rows of the first key picked. A change of transition or of slope mode goes to every key
 * picked, so those two rows are free when any of them uses them; the slopes are the first's alone.
 */
export function keyWaits(picked: readonly [Picked, ...Picked[]]): KeyWaits {
  const [first] = picked
  const all = picked.map(waitsOf)
  const own = waitsOf(first)
  const freed = (row: 'interpolation' | 'tangents') =>
    all.some(waits => waits[row] === null) ? null : own[row]
  return { ...own, interpolation: freed('interpolation'), tangents: freed('tangents') }
}

/**
 * A loop only reads past the clip's end (`sectionClipTime`, `wrapClipTime`): a section that stops
 * inside its clip plays the same either way. `length`: the clip's, in seconds; a motion file's is
 * not known without reading it, and then nothing proves the loop does nothing.
 */
export function sectionReachesClipEnd(section: SequenceAnimSection, length: number | undefined) {
  if (length === undefined) return true
  return usToSeconds(section.offset) + usToSeconds(section.duration) * section.playRate >= length
}

export type FadeUses = { fadeIn: boolean; fadeOut: boolean }

const endOf = (section: SequenceAnimSection): Us => section.start + section.duration

const overlap = (one: SequenceAnimSection, other: SequenceAnimSection): boolean =>
  one.start < endOf(other) && other.start < endOf(one)

/**
 * A fade crosses with another section of the lane while they overlap; apart, the lane gives what the
 * fade leaves to the section itself (`holdingAt`), which then plays whole. The first section's
 * fade in and the last one's fade out cross with the model's own animation instead (`trackWeight`).
 */
export function sectionFadeUses(
  track: SequenceAnimTrack,
  lane: SequenceAnimLane,
  section: SequenceAnimSection,
): FadeUses {
  const crosses = lane.sections.some(other => other.id !== section.id && overlap(section, other))
  const sections = track.lanes.flatMap(one => one.sections)
  const first = sections.reduce((one, other) => (other.start < one.start ? other : one), section)
  const last = sections.reduce((one, other) => (endOf(other) > endOf(one) ? other : one), section)
  return {
    fadeIn: crosses || first.start === section.start,
    fadeOut: crosses || endOf(last) === endOf(section),
  }
}
