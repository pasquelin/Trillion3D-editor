import { clamp } from '@shared/numeric'
import type { Us } from '@shared/domain/time'
import {
  trackKey,
  type CameraCut,
  type Sequence,
  type SequenceAnimLane,
  type SequenceAnimSection,
  type SequenceTrack,
} from '@/model/sequence'
import { valueAt } from './sequenceCurve'

/**
 * A sequence read at one instant: what each bound actor's tracks say, and which camera is on
 * air. What the editor itself needs to read without the engine, synchronously: the value « Add
 * key » takes, the frame an agent asks of `levelSequence.evaluate`. Playing a sequence is the
 * engine's (`sequenceSpec.ts`): `animation.sequence` evaluates it there.
 */

/** What the sequence asks of a model at the head: its track's lanes, on the sequence's clock. */
type AnimationAt = { lanes: readonly SequenceAnimLane[]; time: Us }

/** The sections of a track, all lanes, at the head: what an agent reads to check a cut. */
export function sectionsAt(lanes: readonly SequenceAnimLane[], time: Us): SequenceAnimSection[] {
  return lanes.flatMap(lane =>
    lane.sections.filter(
      section => time >= section.start && time < section.start + section.duration,
    ),
  )
}

/** One value per channel of the property; `undefined` where the channel holds no key. */
export type ChannelValues = readonly (number | undefined)[]

export type BindingFrame = {
  actorId: string
  /** Each track's channels, under what names it (`trackKey`): `transform`, `light.intensity`. */
  values: Readonly<Record<string, ChannelValues>>
  /** Its Skeletal Animation track at the head of its own sequence's clock. */
  animation?: AnimationAt
}

export type SequenceFrame = {
  bindings: readonly BindingFrame[]
  /** The camera on air, or null between cuts and on a sequence without any. */
  cut: CameraCut | null
}

/**
 * The tracks a frame reads, by actor: what reads a few of them only (an aiming camera's place, each
 * frame) evaluates none of the others.
 */
export type TrackPick = (actorId: string, track: SequenceTrack) => boolean

/**
 * `sequence` read at `time`; with `pick`, only the tracks it picks — a binding none of whose tracks
 * it picks left out, and the Skeletal Animation sections, no track, with it.
 */
export function frameAt(sequence: Sequence, time: Us, pick?: TrackPick): SequenceFrame {
  const bindings: BindingFrame[] = []
  for (const binding of sequence.bindings) {
    const values: Record<string, ChannelValues> = {}
    let picked = false
    for (const track of binding.tracks) {
      if (pick && !pick(binding.actorId, track)) continue
      picked = true
      values[trackKey(track)] = track.channels.map(channel => valueAt(channel.keys, time, channel))
    }
    if (pick && !picked) continue
    const lanes = pick ? undefined : binding.animation?.lanes
    bindings.push({
      actorId: binding.actorId,
      values,
      ...(lanes ? { animation: { lanes, time } } : {}),
    })
  }
  return { bindings, cut: cutAt(sequence.cuts, time) }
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
