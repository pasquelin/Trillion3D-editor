import { z } from 'zod'
import { isPlainRecord } from '@shared/guards'
import { settledChannel } from '@/runtime/sequenceCurve'
import { MAX_PLAY_RATE } from './level'
import { Sequence, SEQUENCE_VERSION } from './sequence'

/** The playback a sequence of version 1 held, which a sequence player holds since (`level.ts`). */
export type LegacyPlayback = {
  loop: boolean
  playRate: number
  pauseAtEnd: boolean
  playOnStart: boolean
}

/**
 * What a file of version 1 said of how it plays, read off its raw JSON with the defaults it was
 * read with then — a rate held to what a sequence player takes, so one written by hand past it
 * still moves onto one —; null for a file of another version, or no sequence.
 */
export function legacyPlaybackOf(raw: unknown): LegacyPlayback | null {
  if (!isPlainRecord(raw) || raw.version !== 1) return null
  return {
    loop: raw.loop === true,
    playRate:
      typeof raw.playRate === 'number' && raw.playRate > 0
        ? Math.min(raw.playRate, MAX_PLAY_RATE)
        : 1,
    pauseAtEnd: raw.pauseAtEnd === true,
    playOnStart: raw.playOnStart === true,
  }
}

/**
 * A file of version 1 brought to this one, raw JSON before the schema reads it, as
 * `levelUpgrade.ts` reads an older scene: its playback settings dropped — the project's opening
 * put them on a sequence player first (`project/sequenceMigration.ts`).
 */
export function upgradedSequence(raw: unknown): unknown {
  if (!isPlainRecord(raw) || raw.version !== 1) return raw
  const { loop: _loop, playRate: _rate, pauseAtEnd: _hold, playOnStart: _start, ...film } = raw
  return { ...film, version: SEQUENCE_VERSION }
}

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
 * an edit, an agent's `levelSequence.set`: the schema's JSON either way, a file of version 1
 * brought to this one (`upgradedSequence`), refused with the schema's reason.
 */
export function sequenceOf(value: unknown): Sequence {
  const read = Sequence.safeParse(upgradedSequence(value))
  if (!read.success) throw new Error(z.prettifyError(read.error))
  return settledSequence(read.data)
}
