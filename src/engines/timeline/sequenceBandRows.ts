import { nameOf } from '@shared/domain/folder'
import type { Us } from '@shared/domain/time'
import { cachedOn } from '../core/cachedOn'
import { moduleOn, type ProjectModules } from '@/engine/projectModules'
import { documentStemOf } from '@/model/project'
import {
  moduleOfHeldTrack,
  type Sequence,
  type SequenceBinding,
  type SequenceEvent,
  type SequenceTrack,
} from '@/model/sequence'
import { keyTimesOf, type KeyAt } from '@/model/sequenceEdits'
import { motionNameOf } from '@/runtime/animation/motionPath'
import { ROW_PADDING } from './timelineGeometry'

/**
 * What the Sequence editor's band is made of: the Camera Cuts and Events lines at the top, as a sequence editor
 * stacks its master tracks, then one line per bound actor with its tracks folded underneath —
 * ADS's dope sheet (`bandRows.ts`), subject and channel, on a Level Sequence.
 */

/** ADS's row heights, derived from what a header must hold: a name, then a row of controls. */
const CONTROL_ROW = 28
const NAME_ROW = 16
export const SUBJECT_HEIGHT = NAME_ROW + CONTROL_ROW + ROW_PADDING
const CHANNEL_HEIGHT = CONTROL_ROW + ROW_PADDING

/**
 * What a lane of clips plays: sounds (the audio track), sequences (the Subsequences) or a
 * model's animations (its Skeletal Animation track).
 */
export type ClipLane = 'audio' | 'sub' | 'anim'

/** What a picked bar or flag is, the prefix of its id in the band's selection. */
export type ClipKind = ClipLane | 'cut' | 'event'

/** The id the band, the settings and the actions share for a picked bar: `cut:<id>`… */
export const clipRef = (kind: ClipKind, id: string): string => `${kind}:${id}`

/** The key id the band, the selection and the actions share: a track and an instant. */
export const keyRef = (trackId: string, time: Us): string => `${trackId}@${time}`

/** What a key id holds, or nothing — the LAST `@` separates, as ADS's `keyParts` reads it. */
export function keyRefParts(id: string): { trackId: string; time: Us } | null {
  const cut = id.lastIndexOf('@')
  if (cut <= 0) return null
  const written = id.slice(cut + 1)
  const time = Number(written)
  return written !== '' && Number.isInteger(time) ? { trackId: id.slice(0, cut), time } : null
}

/** The ids of one kind among what is picked. */
export function pickedIds(selected: Iterable<string>, kind: ClipKind): string[] {
  const prefix = clipRef(kind, '')
  return [...selected].flatMap(id => (id.startsWith(prefix) ? [id.slice(prefix.length)] : []))
}

/** The bars or flags of each kind `sequence` holds, as the band picks them: every `ClipKind`. */
const BARS_OF: Record<ClipKind, (sequence: Sequence) => readonly { id: string }[]> = {
  cut: sequence => sequence.cuts,
  event: sequence => sequence.events,
  audio: sequence => sequence.audio,
  sub: sequence => sequence.subs,
  anim: sequence =>
    sequence.bindings.flatMap(
      binding => binding.animation?.lanes.flatMap(lane => lane.sections) ?? [],
    ),
}

const isClipKind = (prefix: string): prefix is ClipKind => Object.hasOwn(BARS_OF, prefix)

/**
 * The engine module a lane of clips plays through (`projectModules.ts`): the audio track's sounds
 * are the audio's. While the project switches it off the lane is no row of the band and no pick of
 * it stands — nothing of it shown, picked, dragged, set nor deleted —; the sequence keeps every
 * clip of it.
 */
const LANE_MODULES: Readonly<Partial<Record<ClipKind, string>>> = { audio: 'audio' }

/**
 * Whether `track` is a line of the band under the project's word `modules`: none of a module
 * switched off (`moduleOfHeldTrack`: a camera's aperture or focus while the effects are, an
 * effect's Active track while the particles are) — not shown, no key of it picked, so none
 * dragged, set nor deleted —; the sequence keeps it, keys and all.
 */
export const trackShown = (track: SequenceTrack, modules: ProjectModules): boolean =>
  moduleOn(modules, moduleOfHeldTrack(track))

/** `tracks` the band shows (`trackShown`): the list itself while every one is. */
const shownTracks = (
  tracks: readonly SequenceTrack[],
  modules: ProjectModules,
): readonly SequenceTrack[] =>
  tracks.every(track => trackShown(track, modules))
    ? tracks
    : tracks.filter(track => trackShown(track, modules))

/** Whether a key of `track` stands at `time`, on any of its channels. */
const keyedAt = (track: SequenceTrack, time: Us): boolean =>
  track.channels.some(channel => channel.keys.some(key => key.time === time))

/**
 * What `sequence` still holds of what is `selected` on its band — `selected` itself when all of it
 * stands —: a pick naming a key, a bar or a flag gone (an undo, a file replaced), or a bar of a
 * lane or a key of a track whose module the project switched off (`modules`, `LANE_MODULES`,
 * `trackShown`), is left out, so that no reader takes it. Only the kinds picked are looked at.
 */
export function picksIn(
  sequence: Sequence,
  selected: readonly string[],
  modules?: ProjectModules,
): readonly string[] {
  if (selected.length === 0) return selected
  const bars = new Map<ClipKind, ReadonlySet<string>>()
  const barsOf = (kind: ClipKind): ReadonlySet<string> => {
    const held = bars.get(kind) ?? new Set(BARS_OF[kind](sequence).map(bar => bar.id))
    bars.set(kind, held)
    return held
  }
  let tracks: ReadonlyMap<string, SequenceTrack> | null = null
  const trackOf = (id: string): SequenceTrack | undefined => {
    tracks ??= new Map(
      sequence.bindings.flatMap(binding =>
        binding.tracks.map((track): [string, SequenceTrack] => [track.id, track]),
      ),
    )
    return tracks.get(id)
  }
  const stands = (ref: string): boolean => {
    const colon = ref.indexOf(':')
    const prefix = ref.slice(0, colon)
    if (colon > 0 && isClipKind(prefix))
      return moduleOn(modules, LANE_MODULES[prefix]) && barsOf(prefix).has(ref.slice(colon + 1))
    const key = keyRefParts(ref)
    if (!key) return false
    const track = trackOf(key.trackId)
    return track !== undefined && trackShown(track, modules) && keyedAt(track, key.time)
  }
  const kept = selected.filter(stands)
  return kept.length === selected.length ? selected : kept
}

/** A bar on the clock — a camera cut, or a clip of a lane named after the file it plays. */
export type ClipBar = { id: string; start: Us; duration: Us; name: string }

export type CutsRow = { kind: 'cuts'; id: 'cuts'; height: number; bars: readonly ClipBar[] }

export type ClipRow = {
  kind: 'clips'
  id: Exclude<ClipLane, 'anim'>
  height: number
  bars: readonly ClipBar[]
}

export type EventsRow = {
  kind: 'events'
  id: 'events'
  height: number
  events: readonly SequenceEvent[]
}

export type BindingRow = {
  kind: 'binding'
  id: string
  height: number
  binding: SequenceBinding
  name: string
  /** The actor is not in the open scene: its tracks play on nothing. */
  missing: boolean
  expanded: boolean
  /** Its tracks the band shows (`trackShown`): what its line keys and its diamonds stand for. */
  tracks: readonly SequenceTrack[]
  /** Every key of every track shown, merged: what the folded line shows. */
  keys: readonly Us[]
}

export type TrackRow = {
  kind: 'track'
  id: string
  height: number
  /** The actor its binding drives: what « key this track » keys. */
  actorId: string
  track: SequenceTrack
  keys: readonly Us[]
}

/** A section of a Skeletal Animation lane: a clip bar, with the blends it crosses over. */
export type AnimBar = ClipBar & { fadeIn: Us; fadeOut: Us }

/** One lane of a model's Skeletal Animation track — ADS's lane row under its subject. */
export type AnimLaneRow = {
  kind: 'animLane'
  /** The lane's own id. */
  id: string
  height: number
  /** The model its binding drives: what « + Animation » lays a clip on. */
  actorId: string
  trackId: string
  /** From 1, as ADS numbers its lanes (« Anim. 1 »). */
  index: number
  /** The bottom lane: the one that offers a new lane under it. */
  last: boolean
  /** The track's only lane: taking it away takes the track. */
  alone: boolean
  bars: readonly AnimBar[]
}

export type SequenceRow = CutsRow | EventsRow | ClipRow | BindingRow | TrackRow | AnimLaneRow

/** An actor's name in the open scene, or null when it is not there. */
export type ActorName = (actorId: string) => string | null

const trackTimes = new WeakMap<SequenceTrack, readonly Us[]>()
const bindingTimes = new WeakMap<readonly SequenceTrack[], readonly Us[]>()

/**
 * The key instants of a track, or merged over a binding's: kept while the track (or the list)
 * lives, since an edit replaces what it touches — a drag of one key re-reads one track, not the
 * thousands of keys of every other.
 */
const timesOfTrack = (track: SequenceTrack) =>
  cachedOn(trackTimes, track, () => keyTimesOf([track]))
const timesOfBinding = (tracks: readonly SequenceTrack[]) =>
  cachedOn(bindingTimes, tracks, () => keyTimesOf(tracks))

export function sequenceRows(
  sequence: Sequence,
  actorName: ActorName,
  expanded: ReadonlySet<string>,
  /** The project's word on the modules (`LANE_MODULES`, `trackShown`); absent, every lane and
   *  every track is shown. */
  modules?: ProjectModules,
): SequenceRow[] {
  const rows: SequenceRow[] = [
    {
      kind: 'cuts',
      id: 'cuts',
      height: SUBJECT_HEIGHT,
      bars: sequence.cuts.map(cut => ({
        id: cut.id,
        start: cut.start,
        duration: cut.duration,
        // A camera the sequence carries (a spawnable) is in no scene: it is named by its binding,
        // first — an actor of the scene may share its id, the cut putting the carried one on air.
        name:
          sequence.bindings.find(binding => binding.spawn?.id === cut.cameraId)?.spawn?.name ??
          actorName(cut.cameraId) ??
          '?',
      })),
    },
    {
      kind: 'clips',
      id: 'sub',
      height: SUBJECT_HEIGHT,
      bars: sequence.subs.map(sub => ({ ...sub, name: documentStemOf(sub.path) })),
    },
    { kind: 'events', id: 'events', height: SUBJECT_HEIGHT, events: sequence.events },
  ]
  // A lane of a module switched off is not built at all: none of its sounds named.
  if (moduleOn(modules, LANE_MODULES.audio))
    rows.push({
      kind: 'clips',
      id: 'audio',
      height: SUBJECT_HEIGHT,
      bars: sequence.audio.map(sound => ({ ...sound, name: nameOf(sound.path) })),
    })
  for (const binding of sequence.bindings) {
    // A spawnable is named as the sequence carries it: it is in no scene.
    const actor = binding.spawn?.name ?? actorName(binding.actorId)
    const open = expanded.has(binding.id)
    // A track of a module switched off is no line, and its keys none of the binding's line's.
    const tracks = shownTracks(binding.tracks, modules)
    rows.push({
      kind: 'binding',
      id: binding.id,
      height: SUBJECT_HEIGHT,
      binding,
      name: actor ?? binding.name,
      missing: actor === null,
      expanded: open,
      tracks,
      keys: timesOfBinding(tracks),
    })
    if (!open) continue
    for (const track of tracks)
      rows.push({
        kind: 'track',
        id: track.id,
        height: CHANNEL_HEIGHT,
        actorId: binding.actorId,
        track,
        keys: timesOfTrack(track),
      })
    const animation = binding.animation
    if (!animation) continue
    animation.lanes.forEach((lane, index) =>
      rows.push({
        kind: 'animLane',
        id: lane.id,
        // A name line over its controls, as the master rows: a lane has three of them.
        height: SUBJECT_HEIGHT,
        actorId: binding.actorId,
        trackId: animation.id,
        index: index + 1,
        last: index === animation.lanes.length - 1,
        alone: animation.lanes.length === 1,
        bars: lane.sections.map(section => ({
          id: section.id,
          start: section.start,
          duration: section.duration,
          fadeIn: section.fadeIn,
          fadeOut: section.fadeOut,
          name: motionNameOf(section.clip),
        })),
      }),
    )
  }
  return rows
}

/** The tracks a key on that row stands for: its own, or all of its binding's the band shows. */
export function tracksOfRow(row: SequenceRow): readonly SequenceTrack[] {
  if (row.kind === 'track') return [row.track]
  if (row.kind === 'binding') return row.tracks
  return []
}

/** The keys a diamond of that row stands for at `time`: its track's, or its binding's tracks'. */
export function refsAt(row: SequenceRow, time: Us): KeyAt[] {
  return tracksOfRow(row)
    .filter(track => keyedAt(track, time))
    .map(track => ({ trackId: track.id, time }))
}
