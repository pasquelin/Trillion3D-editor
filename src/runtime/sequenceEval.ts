import { packedColour } from '@shared/domain/color'
import { clamp } from '@shared/numeric'
import type { Us } from '@shared/domain/time'
import type { CameraCut, Sequence, SequenceEvent, TrackProperty } from '@/model/sequence'
import { valueAt } from './sequenceCurve'
import type { SequencedAnimation } from './sequenceAnimation'

/**
 * A sequence read at one instant: what each bound actor's tracks say, and which camera is on
 * air. Pure, so the editor's preview, play mode and the exported game read it the same way.
 */

/** One value per channel of the property; `undefined` where the channel holds no key. */
export type ChannelValues = readonly (number | undefined)[]

export type BindingFrame = {
  actorId: string
  values: Partial<Record<TrackProperty, ChannelValues>>
  /** Its Skeletal Animation track at the head of its own sequence's clock. */
  animation?: SequencedAnimation
}

export type SequenceFrame = {
  bindings: readonly BindingFrame[]
  /** The camera on air, or null between cuts and on a sequence without any. */
  cut: CameraCut | null
}

export function frameAt(sequence: Sequence, time: Us): SequenceFrame {
  return {
    bindings: sequence.bindings.map(binding => {
      const values: BindingFrame['values'] = {}
      for (const track of binding.tracks)
        values[track.property] = track.channels.map(channel => valueAt(channel.keys, time))
      const lanes = binding.animation?.lanes
      return { actorId: binding.actorId, values, ...(lanes ? { animation: { lanes, time } } : {}) }
    }),
    cut: cutAt(sequence.cuts, time),
  }
}

/**
 * The cut on air at `time`. Cuts may overlap while one is being dragged: the one that started
 * last wins, as the later section does on a Camera Cuts track.
 */
export function cutAt(cuts: readonly CameraCut[], time: Us): CameraCut | null {
  let found: CameraCut | null = null
  for (const cut of cuts) {
    if (time < cut.start || time >= cut.start + cut.duration) continue
    if (!found || cut.start >= found.start) found = cut
  }
  return found
}

type PlaybackRange = Pick<Sequence, 'start' | 'end'>

/** Where a head may stand: inside the playback range. */
export const withinRange = (sequence: PlaybackRange, time: Us): Us =>
  clamp(time, sequence.start, sequence.end)

/** Where a head that ran on to `next` stands, and whether it went round the loop or ended. */
type HeadAfter = { time: Us; wrapped: boolean; ended: boolean }

/**
 * A running head as the game's player and the editor's transport move it: on while inside the
 * range; past the end, round to the start when it loops — what is left past the end played from
 * the start — or stopped on the end.
 */
export function headAfter(sequence: PlaybackRange, next: Us, loop: boolean): HeadAfter {
  if (next < sequence.end)
    return { time: Math.max(sequence.start, next), wrapped: false, ended: false }
  if (!loop) return { time: sequence.end, wrapped: false, ended: true }
  const over = (next - sequence.end) % (sequence.end - sequence.start)
  return { time: sequence.start + over, wrapped: true, ended: false }
}

/** The index of the first of the events, in order of time, later than `time`. */
function firstAfter(events: readonly SequenceEvent[], time: Us): number {
  let low = 0
  let high = events.length
  while (low < high) {
    const middle = (low + high) >> 1
    if ((events[middle]?.at ?? Infinity) <= time) low = middle + 1
    else high = middle
  }
  return low
}

/**
 * The events the head passed going from `from` to `to`: after `from`, up to and including `to`,
 * so a frame landing exactly on one fires it once and the next frame does not fire it again.
 * `events` come in order of time, as `composeSequence` sorts them once: this runs every frame.
 */
export function eventsBetween(events: readonly SequenceEvent[], from: Us, to: Us): SequenceEvent[] {
  return events.slice(firstAfter(events, from), firstAfter(events, to))
}

/** One channel of a packed `0xrrggbb`, from 0 to 1: red is 0. */
const channelOf = (packed: number, index: number): number =>
  ((packed >> (16 - index * 8)) & 255) / 255

/**
 * The colour three channels make, `0xrrggbb` for an engine colour's `setHex`, which reads it as
 * sRGB as it reads `#rrggbb`. A channel with no key keeps the fallback's.
 */
export function packedOfChannels(values: ChannelValues, fallback: string): number {
  let packed = 0
  for (let index = 0; index < 3; index++) {
    const share = values[index] ?? channelOf(packedColour(fallback) ?? 0, index)
    packed = (packed << 8) | Math.round(clamp(share, 0, 1) * 255)
  }
  return packed
}

/** `0xrrggbb` as the three channels a colour track keys, from 0 to 1. */
export const channelsOfPacked = (packed: number): [number, number, number] => [
  channelOf(packed, 0),
  channelOf(packed, 1),
  channelOf(packed, 2),
]
