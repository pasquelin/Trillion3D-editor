import { z } from 'zod'
import { settledChannel } from '@/runtime/sequenceCurve'
import { Sequence } from './sequence'

/**
 * The sequence with the tangents of every curve settled, as the editor settles them when it edits:
 * a file written outside the editor holds slopes nobody worked out, and must draw as it plays.
 */
function settledSequence(sequence: Sequence): Sequence {
  return {
    ...sequence,
    bindings: sequence.bindings.map(({ animation, ...binding }) => ({
      ...binding,
      tracks: binding.tracks.map(track => ({
        ...track,
        channels: track.channels.map(channel => settledChannel(channel)),
      })),
      ...(animation && {
        animation: {
          ...animation,
          lanes: animation.lanes.map(lane => ({
            ...lane,
            sections: lane.sections.map(section =>
              section.weight ? { ...section, weight: settledChannel(section.weight) } : section,
            ),
          })),
        },
      }),
    })),
    audio: sequence.audio.map(sound => ({
      ...sound,
      ...(sound.volumeCurve && { volumeCurve: settledChannel(sound.volumeCurve) }),
      ...(sound.pitch && { pitch: settledChannel(sound.pitch) }),
    })),
  }
}

/**
 * A Level Sequence read from its `.seq.json`, or from what a document of the family is handed —
 * an edit, an agent's `levelSequence.set`: the schema's JSON either way, refused with the schema's
 * reason.
 */
export function sequenceOf(value: unknown): Sequence {
  const read = Sequence.safeParse(value)
  if (!read.success) throw new Error(z.prettifyError(read.error))
  return settledSequence(read.data)
}
