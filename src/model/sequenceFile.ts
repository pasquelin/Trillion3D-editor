import { z } from 'zod'
import { isPlainRecord } from '@shared/guards'
import { withCurrentNames } from '@shared/legacyNames'
import { settledChannel } from '@/runtime/sequenceCurve'
import { MAX_PLAY_RATE } from './level'
import {
  CAMERA_FOV,
  LIGHT_COLOR,
  LIGHT_INTENSITY,
  MATERIAL_COLOR,
  Sequence,
  SEQUENCE_VERSION,
  type TrackKind,
} from './sequence'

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
 * The tracks a file written before any engine setting was keyable named by what they drove: each
 * the field track of the setting it keyed, its channels and keys as they were (sRGB colours,
 * degrees).
 */
const NAMED_TRACKS: ReadonlyMap<unknown, TrackKind> = new Map([
  ['lightIntensity', LIGHT_INTENSITY],
  ['lightColor', LIGHT_COLOR],
  ['materialColor', MATERIAL_COLOR],
  ['fov', CAMERA_FOV],
])

/** A raw track of an older name as the field track it was; any other as it is. */
function fieldTrackOf(track: unknown): unknown {
  if (!isPlainRecord(track)) return track
  const named = NAMED_TRACKS.get(track.property)
  return named ? { ...track, ...named } : track
}

/** A raw binding with its tracks of older names made field tracks. */
const withFieldTracks = (binding: unknown): unknown =>
  isPlainRecord(binding) && Array.isArray(binding.tracks)
    ? { ...binding, tracks: binding.tracks.map(fieldTrackOf) }
    : binding

/**
 * Raw bindings with each actor they carry hung under nothing where it hung under an actor they do
 * not carry — a scene's, whose id an earlier editor kept and built it at the world's root all the
 * same —: it plays where it did, and no edit hangs one so again (`hangingRefused`).
 */
function hungOnCarried(bindings: readonly unknown[]): unknown[] {
  const carried = new Set(
    bindings.map(binding =>
      isPlainRecord(binding) && isPlainRecord(binding.spawn) ? binding.spawn.id : null,
    ),
  )
  return bindings.map(binding => {
    if (!isPlainRecord(binding) || !isPlainRecord(binding.spawn)) return binding
    const { spawn } = binding
    if (typeof spawn.parentId !== 'string' || carried.has(spawn.parentId)) return binding
    return { ...binding, spawn: { ...spawn, parentId: null } }
  })
}

/**
 * An older file brought to this version, raw JSON before the schema reads it, as `levelUpgrade.ts`
 * reads an older scene, whatever its version: every name renamed since under its new one first
 * (`withCurrentNames`), whoever read the file — the editor, an exported game —; the tracks it
 * named by what they drove made the field tracks they were (`NAMED_TRACKS`), an actor it carries
 * hung under an actor of a scene hung under nothing (`hungOnCarried`) — and, of version 1, without
 * its playback settings, the project's opening put them on a sequence player first
 * (`project/sequenceMigration.ts`).
 */
export function upgradedSequence(saved: unknown): unknown {
  const raw = withCurrentNames(saved)
  if (!isPlainRecord(raw)) return raw
  const bindings = Array.isArray(raw.bindings)
    ? { bindings: hungOnCarried(raw.bindings.map(withFieldTracks)) }
    : {}
  if (raw.version !== 1) return { ...raw, ...bindings }
  const { loop: _loop, playRate: _rate, pauseAtEnd: _hold, playOnStart: _start, ...film } = raw
  return { ...film, ...bindings, version: SEQUENCE_VERSION }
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
 * an edit, an agent's `levelSequence.set`: the schema's JSON either way, an older file brought to
 * this version (`upgradedSequence`), refused with the schema's reason.
 */
export function sequenceOf(value: unknown): Sequence {
  const read = Sequence.safeParse(upgradedSequence(value))
  if (!read.success) throw new Error(z.prettifyError(read.error))
  return settledSequence(read.data)
}
