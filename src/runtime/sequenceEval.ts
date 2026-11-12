import { clamp } from '@shared/numeric'
import type { Us } from '@shared/domain/time'
import type {
  CameraCut,
  Sequence,
  SequenceAnimLane,
  SequenceAnimSection,
  TrackProperty,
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
  values: Partial<Record<TrackProperty, ChannelValues>>
  /** Its Skeletal Animation track at the head of its own sequence's clock. */
  animation?: AnimationAt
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
        values[track.property] = track.channels.map(channel => valueAt(channel.keys, time, channel))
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
