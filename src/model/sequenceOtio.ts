import { z } from 'zod'
import { nameOf } from '@shared/domain/folder'
import {
  isOtioTimeline,
  otioStudioMetadata as studioOf,
  type OtioClip,
  type OtioGap,
  type OtioLinearTimeWarp,
  type OtioMediaReference,
  type OtioRationalTime,
  type OtioTimeRange,
  type OtioTimeline,
  type OtioTrack,
} from '@shared/domain/otio'
import { STUDIO_METADATA_KEY } from '@shared/domain/studioMetadata'
import { isRecord } from '@shared/guards'
import { SECOND, type Us } from '@shared/domain/time'
import { isMotionPath, motionNameOf } from '@/runtime/animation/motionPath'
import { sameOrder } from '@shared/collections'
import { settledChannel } from '@/runtime/sequenceCurve'
import {
  CameraCut,
  Sequence,
  SequenceAnimSection,
  SequenceAudio,
  SequenceEvent,
  SequenceSub,
  sequenceName,
  type SequenceBinding,
} from './sequence'
import { SoundGroup } from './sound'

/**
 * A Level Sequence as an OpenTimelineIO file — AI Desktop Studio's montage format, so another
 * application opens the cut: the camera cuts are the clips of a `Video` track (a live 3D view is
 * a `MissingReference`, as ADS writes a scene clip), the events its markers. What the standard
 * has no field for — the bindings and their keys, the playback settings — rides under ADS's
 * `aidesktopstudio` domain of `metadata`, verbatim, which the core of OTIO carries and never reads.
 *
 * The standard part is the truth: a cut trimmed in Resolve is read back trimmed.
 */

/** What the studio domain says the file is: ADS reads it to tell its two montages apart. */
const KIND = 'levelSequence'

/** The track the cuts ride on, told from any other by its studio role. */
const CUTS_ROLE = 'cameraCuts'

/** The tracks the sounds ride on: as many as sounds play at once. */
const AUDIO_ROLE = 'audio'

/** The track the sub-sequences ride on, each a timeline nested in it. */
const SUBS_ROLE = 'subSequences'

/** The tracks a model's Skeletal Animation sections ride on: one per lane, or more where they overlap. */
const ANIMATION_ROLE = 'skeletalAnimation'

/**
 * A sequence played inside this one: OTIO nests a timeline as a `Stack` among a track's clips,
 * its `source_range` the part of it played. Inside, one clip names the file it is.
 */
type OtioNestedStack = Omit<OtioClip, 'OTIO_SCHEMA' | 'media_reference' | 'effects'> & {
  OTIO_SCHEMA: 'Stack.1'
  effects: readonly unknown[]
  children: readonly OtioTrack[]
}

/** A track of whatever children: the subs track nests stacks, which the core track type has not. */
type TrackOf<C> = Omit<OtioTrack, 'children'> & { children: readonly C[] }

type OtioSubsTrack = TrackOf<OtioGap | OtioNestedStack>

/** The timeline this writes: ADS's, with the nested stacks its own montage never holds. */
type SequenceOtio = Omit<OtioTimeline, 'tracks'> & {
  tracks: Omit<OtioTimeline['tracks'], 'children'> & {
    children: readonly (OtioTrack | OtioSubsTrack)[]
  }
}

type OtioMarker = {
  OTIO_SCHEMA: 'Marker.2'
  name: string
  metadata: Record<string, unknown>
  marked_range: OtioTimeRange
  color: string
  comment: string
}

const time = (us: Us, rate: number): OtioRationalTime => ({
  OTIO_SCHEMA: 'RationalTime.1',
  rate,
  value: (us * rate) / SECOND,
})

const range = (start: Us, duration: Us, rate: number): OtioTimeRange => ({
  OTIO_SCHEMA: 'TimeRange.1',
  start_time: time(start, rate),
  duration: time(duration, rate),
})

const usOf = (rational: unknown): Us => {
  if (!isRecord(rational)) return 0
  const { value, rate } = rational
  return typeof value === 'number' && typeof rate === 'number' && rate > 0
    ? Math.round((value / rate) * SECOND)
    : 0
}

const studio = (fields: Record<string, unknown>) => ({ [STUDIO_METADATA_KEY]: fields })

/**
 * The fields a clip, a gap and a nested stack begin with, in the order ADS's writer lays a clip
 * (`clipOf`) — each then adds its effects and what it plays.
 */
const itemOf = <S extends string>(
  schema: S,
  name: string,
  metadata: Record<string, unknown>,
  sourceRange: OtioTimeRange,
) => ({
  OTIO_SCHEMA: schema,
  name,
  metadata,
  source_range: sourceRange,
  markers: [],
  enabled: true,
})

const gap = (duration: Us, rate: number): OtioGap => ({
  ...itemOf('Gap.1', '', {}, range(0, duration, rate)),
  effects: [],
})

/** ADS's `timeWarpOf`: a play rate, as the core schema holds one. */
const timeWarpOf = (speed: number): OtioLinearTimeWarp => ({
  OTIO_SCHEMA: 'LinearTimeWarp.1',
  name: '',
  metadata: {},
  effect_name: 'LinearTimeWarp',
  time_scalar: speed,
})

const clipOf = (
  name: string,
  metadata: Record<string, unknown>,
  sourceRange: OtioTimeRange,
  reference: OtioMediaReference,
  effects: readonly OtioLinearTimeWarp[] = [],
): OtioClip => ({
  ...itemOf('Clip.1', name, metadata, sourceRange),
  effects,
  media_reference: reference,
})

/**
 * A file a clip plays, relative to the project as every path the studio writes: another
 * application resolves it against the folder the file sits in, and the project is moved whole.
 */
const externalReference = (name: string, path: string): OtioMediaReference => ({
  OTIO_SCHEMA: 'ExternalReference.1',
  name,
  metadata: {},
  available_range: null,
  target_url: path,
})

/** A clip with no file of its own: a live 3D view, or a clip the model's own file carries. */
const missingReference = (name: string): OtioMediaReference => ({
  OTIO_SCHEMA: 'MissingReference.1',
  name,
  metadata: {},
  available_range: null,
})

type TrackHead = Pick<OtioTrack, 'name' | 'metadata' | 'kind'>

function track<C>(head: TrackHead, children: readonly C[]): TrackOf<C> {
  return {
    OTIO_SCHEMA: 'Track.1',
    name: head.name,
    metadata: head.metadata,
    kind: head.kind,
    children,
    source_range: null,
    effects: [],
    markers: [],
    enabled: true,
  }
}

/** Items laid end to end, a gap before each: an OTIO track has no hole of its own. */
function laidTrack<T extends { start: Us; duration: Us }, C>(
  head: TrackHead,
  items: readonly T[],
  child: (item: T) => C,
  rate: number,
): TrackOf<OtioGap | C> {
  const children: (OtioGap | C)[] = []
  let at: Us = 0
  for (const item of items) {
    if (item.start > at) children.push(gap(item.start - at, rate))
    children.push(child(item))
    at = Math.max(at, item.start + item.duration)
  }
  return track(head, children)
}

/**
 * The fields only the engine's sequence reads (curves, eases, repeaters…), kept whole in the
 * studio metadata under `engine` and checked again by the schema when read back.
 */
function engineFields<T extends object>(item: T, names: readonly (keyof T)[]): object {
  const kept = Object.fromEntries(
    names.flatMap(name => (item[name] === undefined ? [] : [[name, item[name]]])),
  )
  return Object.keys(kept).length > 0 ? { engine: kept } : {}
}

const engineOf = (own: Record<string, unknown>): Record<string, unknown> =>
  isRecord(own.engine) ? own.engine : {}

const cutClip = (cut: CameraCut, name: string, rate: number): OtioClip =>
  clipOf(
    name,
    studio({ id: cut.id, cameraId: cut.cameraId }),
    range(0, cut.duration, rate),
    missingReference(name),
  )

function cutsTrack(sequence: Sequence, cameraName: (id: string) => string): OtioTrack {
  return laidTrack(
    { name: 'Camera Cuts', metadata: studio({ role: CUTS_ROLE }), kind: 'Video' },
    [...sequence.cuts].sort((one, other) => one.start - other.start),
    cut => cutClip(cut, cameraName(cut.cameraId), sequence.fps),
    sequence.fps,
  )
}

function soundClip(sound: SequenceAudio, rate: number): OtioClip {
  const name = nameOf(sound.path)
  return clipOf(
    name,
    studio({
      id: sound.id,
      volume: sound.volume,
      group: sound.group,
      ...engineFields(sound, ['loop', 'easeIn', 'easeOut', 'volumeCurve', 'pitch']),
    }),
    range(sound.offset, sound.duration, rate),
    externalReference(name, sound.path),
  )
}

/**
 * What is laid on the clock, in lanes: an OTIO track plays one item at a time, so two that
 * overlap go on tracks of their own, each laid end to end with gaps.
 */
function lanesOf<T extends { start: Us; duration: Us }>(items: readonly T[]): T[][] {
  const lanes: T[][] = []
  for (const item of [...items].sort((one, other) => one.start - other.start)) {
    const free = lanes.find(lane => {
      const last = lane.at(-1)
      return !last || last.start + last.duration <= item.start
    })
    if (free) free.push(item)
    else lanes.push([item])
  }
  return lanes
}

/** Items laid in lanes, a track each: `Audio 1`, `Audio 2`… as many as play at once. */
function laneTracks<T extends { start: Us; duration: Us }, C>(
  items: readonly T[],
  head: { name: string; role: string; kind: OtioTrack['kind'] },
  child: (item: T) => C,
  rate: number,
): TrackOf<OtioGap | C>[] {
  return lanesOf(items).map((lane, index) =>
    laidTrack(
      { name: `${head.name} ${index + 1}`, metadata: studio({ role: head.role }), kind: head.kind },
      lane,
      child,
      rate,
    ),
  )
}

/**
 * A section as OTIO trims a clip: its range into the clip, its play rate the core's
 * `LinearTimeWarp`, a motion file its external reference — a clip the model's own file carries has
 * no file of its own, and is a `MissingReference` named after it, as a scene clip is.
 */
function sectionClip(section: SequenceAnimSection, rate: number): OtioClip {
  const name = motionNameOf(section.clip)
  return clipOf(
    name,
    studio({
      id: section.id,
      clip: section.clip,
      playRate: section.playRate,
      loop: section.loop,
      fadeIn: section.fadeIn,
      fadeOut: section.fadeOut,
      ...engineFields(section, ['endOffset', 'firstLoopStartOffset', 'reverse', 'weight']),
    }),
    range(section.offset, section.duration, rate),
    isMotionPath(section.clip) ? externalReference(name, section.clip) : missingReference(name),
    section.playRate === 1 ? [] : [timeWarpOf(section.playRate)],
  )
}

/** Each bound model's lanes of sections, a track each — more where a lane's sections overlap. */
function animationTracks(sequence: Sequence): OtioTrack[] {
  return sequence.bindings.flatMap(binding => {
    const animation = binding.animation
    if (!animation) return []
    return animation.lanes.flatMap((lane, index) =>
      lanesOf(lane.sections).map(placed =>
        laidTrack(
          {
            name: `${binding.name} Animation ${index + 1}`,
            metadata: studio({
              role: ANIMATION_ROLE,
              bindingId: binding.id,
              trackId: animation.id,
              laneId: lane.id,
            }),
            kind: 'Video',
          },
          placed,
          section => sectionClip(section, sequence.fps),
          sequence.fps,
        ),
      ),
    )
  })
}

/** A binding as the metadata keeps it: its lanes without their sections, which the tracks hold. */
const bindingShell = (binding: SequenceBinding): SequenceBinding =>
  binding.animation
    ? {
        ...binding,
        animation: {
          ...binding.animation,
          lanes: binding.animation.lanes.map(lane => ({ ...lane, sections: [] })),
        },
      }
    : binding

function nestedStack(sub: SequenceSub, rate: number): OtioNestedStack {
  const name = sequenceName(sub.path)
  const file = clipOf(
    name,
    {},
    range(0, sub.offset + sub.duration, rate),
    externalReference(name, sub.path),
  )
  return {
    ...itemOf(
      'Stack.1',
      name,
      studio({ id: sub.id, path: sub.path }),
      range(sub.offset, sub.duration, rate),
    ),
    effects: [],
    children: [track({ name, metadata: {}, kind: 'Video' }, [file])],
  }
}

const marker = (event: SequenceEvent, rate: number): OtioMarker => ({
  OTIO_SCHEMA: 'Marker.2',
  name: event.name,
  metadata: studio({
    id: event.id,
    ...(event.payload ? { payload: event.payload } : {}),
    ...engineFields(event, ['until', 'fireForwards', 'fireBackwards']),
  }),
  marked_range: range(event.at, 0, rate),
  color: 'RED',
  comment: '',
})

type SequenceOtioOptions = {
  /** The timeline's name: the file's. */
  name: string
  /** A camera's name in the scene, for the clip another application lists. */
  cameraName: (actorId: string) => string
}

export function sequenceToOtio(sequence: Sequence, options: SequenceOtioOptions): SequenceOtio {
  const {
    cuts: _cuts,
    events,
    audio: _audio,
    subs: _subs,
    bindings,
    playRate,
    pauseAtEnd,
    ...rest
  } = sequence
  return {
    OTIO_SCHEMA: 'Timeline.1',
    name: options.name,
    metadata: studio({
      kind: KIND,
      levelSequence: {
        ...rest,
        // Written only once set, so a sequence that never used them is the file it always was.
        ...(playRate === 1 ? {} : { playRate }),
        ...(pauseAtEnd ? { pauseAtEnd } : {}),
        bindings: bindings.map(bindingShell),
      },
    }),
    global_start_time: time(0, sequence.fps),
    tracks: {
      OTIO_SCHEMA: 'Stack.1',
      name: 'tracks',
      metadata: {},
      children: [
        // The sub-sequences, nested stacks among gaps — the Subsequences track, as OTIO nests.
        ...laneTracks(
          sequence.subs,
          { name: 'Subsequences', role: SUBS_ROLE, kind: 'Video' },
          sub => nestedStack(sub, sequence.fps),
          sequence.fps,
        ),
        cutsTrack(sequence, options.cameraName),
        ...laneTracks(
          sequence.audio,
          { name: 'Audio', role: AUDIO_ROLE, kind: 'Audio' },
          sound => soundClip(sound, sequence.fps),
          sequence.fps,
        ),
        ...animationTracks(sequence),
      ],
      source_range: null,
      effects: [],
      markers: events.map(event => marker(event, sequence.fps)),
      enabled: true,
    },
  }
}

/** One item of a track, where the items before it put it on the clock. */
type PlacedItem = {
  item: Record<string, unknown>
  at: Us
  duration: Us
  /** Where into its media the item starts. */
  offset: Us
  own: Record<string, unknown>
  /** The file its external reference names, if any. */
  url: unknown
}

/**
 * A track's items of one schema as the track holds them now, each where its gaps put it: OTIO
 * keeps no start of its own, so every item before, of any schema, moves the clock.
 */
function placedItems<T>(
  track: unknown,
  schema: string,
  read: (placed: PlacedItem, found: number) => T | undefined,
): T[] {
  if (!isRecord(track) || !Array.isArray(track.children)) return []
  const found: T[] = []
  let at: Us = 0
  for (const item of track.children) {
    if (!isRecord(item)) continue
    const span = isRecord(item.source_range) ? item.source_range : {}
    const duration = usOf(span.duration)
    if (item.OTIO_SCHEMA === schema) {
      const reference = isRecord(item.media_reference) ? item.media_reference : {}
      const offset = usOf(span.start_time)
      const own = studioOf(item)
      const value = read(
        { item, at, duration, offset, own, url: reference.target_url },
        found.length,
      )
      if (value) found.push(value)
    }
    at += duration
  }
  return found
}

const cutsOf = (track: unknown): CameraCut[] =>
  placedItems(track, 'Clip.1', ({ at, duration, own }, found) =>
    typeof own.cameraId === 'string' && duration > 0
      ? {
          id: typeof own.id === 'string' ? own.id : `cut-${found + 1}`,
          cameraId: own.cameraId,
          start: at,
          duration,
        }
      : undefined,
  )

const soundsOf = (track: unknown): SequenceAudio[] =>
  placedItems(
    track,
    'Clip.1',
    ({ at, duration, offset, own, url }) =>
      SequenceAudio.safeParse({
        // The engine's own fields first: what the file's core says cannot be overridden by them.
        ...engineOf(own),
        id: typeof own.id === 'string' ? own.id : `sound-${at}`,
        path: url,
        start: at,
        duration,
        offset,
        volume: typeof own.volume === 'number' ? own.volume : 1,
        group: SoundGroup.safeParse(own.group).data,
      }).data,
  )

/** The sub-sequences, each a nested stack. */
const subsOf = (track: unknown): SequenceSub[] =>
  placedItems(
    track,
    'Stack.1',
    ({ at, duration, offset, own }) =>
      SequenceSub.safeParse({
        id: typeof own.id === 'string' ? own.id : `sub-${at}`,
        path: own.path,
        start: at,
        duration,
        offset,
      }).data,
  )

/** The play rate a clip's time warp says, else its studio metadata's, else 1. */
function rateOf(item: Record<string, unknown>, own: Record<string, unknown>): number {
  const warp = Array.isArray(item.effects)
    ? item.effects.find(effect => isRecord(effect) && effect.OTIO_SCHEMA === 'LinearTimeWarp.1')
    : undefined
  if (isRecord(warp) && typeof warp.time_scalar === 'number') return warp.time_scalar
  return typeof own.playRate === 'number' ? own.playRate : 1
}

type PlacedSection = { bindingId: string; laneId: string; section: SequenceAnimSection }

/** The sections an animation track holds, with the lane its studio metadata names. */
function sectionsOf(track: unknown): PlacedSection[] {
  const lane = studioOf(track)
  if (typeof lane.bindingId !== 'string' || typeof lane.laneId !== 'string') return []
  const { bindingId, laneId } = lane
  return placedItems(track, 'Clip.1', ({ item, at, duration, offset, own, url }) => {
    const read = SequenceAnimSection.safeParse({
      // The engine's own fields first: what the file's core says cannot be overridden by them.
      ...engineOf(own),
      id: typeof own.id === 'string' ? own.id : `section-${at}`,
      clip: typeof own.clip === 'string' ? own.clip : (url ?? item.name),
      start: at,
      duration,
      offset,
      playRate: rateOf(item, own),
      loop: typeof own.loop === 'boolean' ? own.loop : true,
      fadeIn: typeof own.fadeIn === 'number' ? own.fadeIn : 0,
      fadeOut: typeof own.fadeOut === 'number' ? own.fadeOut : 0,
    })
    return read.success ? { bindingId, laneId, section: read.data } : undefined
  })
}

/** The bindings of the metadata with the sections the animation tracks hold laid back in. */
function withSections(bindings: unknown, placed: readonly PlacedSection[]): unknown {
  if (!Array.isArray(bindings)) return bindings
  return bindings.map(binding => {
    if (!isRecord(binding) || !isRecord(binding.animation)) return binding
    const lanes = Array.isArray(binding.animation.lanes) ? binding.animation.lanes : []
    const mine = placed.filter(one => one.bindingId === binding.id)
    const ids = lanes.flatMap(lane =>
      isRecord(lane) && typeof lane.id === 'string' ? [lane.id] : [],
    )
    // A lane a track names and the metadata lost still plays: it goes at the bottom.
    for (const one of mine) if (!ids.includes(one.laneId)) ids.push(one.laneId)
    return {
      ...binding,
      animation: {
        ...binding.animation,
        lanes: ids.map(id => ({
          id,
          sections: mine
            .filter(one => one.laneId === id)
            .map(one => one.section)
            .sort((one, other) => one.start - other.start),
        })),
      },
    }
  })
}

function eventsOf(markers: unknown): SequenceEvent[] {
  if (!Array.isArray(markers)) return []
  return markers.flatMap((item, index): SequenceEvent[] => {
    if (!isRecord(item) || typeof item.name !== 'string' || !item.name) return []
    const own = studioOf(item)
    const read = SequenceEvent.safeParse({
      // The engine's own fields first: what the file's core says cannot be overridden by them.
      ...engineOf(own),
      id: typeof own.id === 'string' ? own.id : `event-${index + 1}`,
      at: isRecord(item.marked_range) ? usOf(item.marked_range.start_time) : 0,
      name: item.name,
      payload: own.payload,
    })
    return read.success ? [read.data] : []
  })
}

/** Refuses, in the format's words, a file that is not a sequence of this editor. */
export function sequenceFromOtio(value: unknown): Sequence {
  if (!isOtioTimeline(value)) throw new Error('not an OpenTimelineIO timeline (Timeline.1)')
  const own = studioOf(value)
  if (own.kind !== KIND)
    throw new Error('this timeline is not a Level Sequence (a video montage opens in ADS)')
  const tracks = isRecord(value.tracks) ? value.tracks : {}
  const children: unknown[] = Array.isArray(tracks.children) ? tracks.children : []
  const withRole = (role: string) => children.filter(child => studioOf(child).role === role)
  const held = isRecord(own.levelSequence) ? own.levelSequence : {}
  const read = Sequence.safeParse({
    ...held,
    bindings: withSections(held.bindings, withRole(ANIMATION_ROLE).flatMap(sectionsOf)),
    cuts: cutsOf(withRole(CUTS_ROLE)[0]),
    events: eventsOf(tracks.markers),
    audio: withRole(AUDIO_ROLE).flatMap(soundsOf),
    subs: withRole(SUBS_ROLE).flatMap(subsOf),
  })
  if (!read.success) throw new Error(z.prettifyError(read.error))
  return read.data
}

/** `items` changed by `change`, the same array where none was: a settled document is not copied. */
function mapped<T>(items: readonly T[], change: (item: T) => T): readonly T[] {
  const next = items.map(change)
  return sameOrder(next, items) ? items : next
}

/** `original` where nothing changed, else what `copy` makes of it. */
const sameOr = <T>(original: T, same: boolean, copy: () => T): T => (same ? original : copy())

/**
 * The sequence with the tangents of every curve settled, as the editor settles them when it edits:
 * a file written outside the editor holds slopes nobody worked out, and must draw as it plays. The
 * same sequence where nothing needs settling: a document already settled is not copied.
 */
function settledSequence(sequence: Sequence): Sequence {
  const bindings = mapped(sequence.bindings, binding => {
    const tracks = mapped(binding.tracks, track => {
      const channels = mapped(track.channels, channel => settledChannel(channel))
      return sameOr(track, channels === track.channels, () => ({
        ...track,
        channels: [...channels],
      }))
    })
    const animation = binding.animation
    const lanes =
      animation &&
      mapped(animation.lanes, lane => {
        const sections = mapped(lane.sections, section =>
          section.weight ? { ...section, weight: settledChannel(section.weight) } : section,
        )
        return sameOr(lane, sections === lane.sections, () => ({
          ...lane,
          sections: [...sections],
        }))
      })
    return sameOr(
      binding,
      tracks === binding.tracks && (!animation || lanes === animation.lanes),
      () => ({
        ...binding,
        tracks: [...tracks],
        ...(animation && lanes ? { animation: { ...animation, lanes: [...lanes] } } : {}),
      }),
    )
  })
  const audio = mapped(sequence.audio, sound => {
    const volumeCurve = sound.volumeCurve && settledChannel(sound.volumeCurve)
    const pitch = sound.pitch && settledChannel(sound.pitch)
    return sameOr(sound, volumeCurve === sound.volumeCurve && pitch === sound.pitch, () => ({
      ...sound,
      ...(volumeCurve ? { volumeCurve } : {}),
      ...(pitch ? { pitch } : {}),
    }))
  })
  return sameOr(sequence, bindings === sequence.bindings && audio === sequence.audio, () => ({
    ...sequence,
    bindings: [...bindings],
    audio: [...audio],
  }))
}

/**
 * What a document of the family is read from: the file (OTIO), or the held value itself — the
 * JSON an edit, an agent's `levelSequence.set` or the store's own check hands back.
 */
export function sequenceOf(value: unknown): Sequence {
  if (isOtioTimeline(value)) return settledSequence(sequenceFromOtio(value))
  const read = Sequence.safeParse(value)
  if (!read.success) throw new Error(z.prettifyError(read.error))
  return settledSequence(read.data)
}
