import { sameOrder } from '@shared/collections'
import { frameDuration, snapToFrame, type Us } from '@shared/domain/time'
import { defined } from '@shared/guards'
import {
  sideHandle,
  keepsWeights,
  movedChannel,
  newKey,
  settledChannel,
} from '@/runtime/sequenceCurve'
import type { Actor } from './level'
import {
  carriedFamily,
  DEFAULT_CUT_BLEND,
  emptyChannels,
  isAutoMode,
  trackFacts,
  trackKey,
  type CameraCut,
  type CameraFocusOn,
  type CameraFollow,
  type CameraLookAt,
  type HandleSide,
  type Interpolation,
  type Sequence,
  type SequenceAnimLane,
  type SequenceAnimSection,
  type SequenceAnimTrack,
  type SequenceChannel,
  type SequenceAudio,
  type SequenceBinding,
  type SequenceEvent,
  type SequenceKey,
  type SequenceSub,
  type SequenceTrack,
  type TangentMode,
  type WeightMode,
  type Completion,
  type Extrapolation,
  type TrackKind,
} from './sequence'

/**
 * The edits of a Level Sequence, as pure functions: each takes the sequence and gives the next
 * one, or refuses in words an agent can act on. The actions (`features/sequenceEditor/actions.ts`)
 * and the Sequence editor's gestures make every change through these.
 */

/**
 * A key of a track at one instant: every channel's key there, as the band shows one diamond — or
 * one channel's alone, as the Curve Editor draws each channel as its own curve.
 */
export type KeyAt = { trackId: string; time: Us; channel?: number }

/** An actor as a binding names it. */
type ActorRef = { id: string; name: string }

const withBindings = (sequence: Sequence, bindings: SequenceBinding[]): Sequence => ({
  ...sequence,
  bindings,
})

/** The items without those of these ids: every « remove » of the sequence. */
function withoutIds<T extends { id: string }>(items: readonly T[], ids: readonly string[]): T[] {
  const gone = new Set(ids)
  return items.filter(item => !gone.has(item.id))
}

/** The item put in the list, or the one of its id replaced, the list kept in order of `at`. */
function placedById<T extends { id: string }>(
  items: readonly T[],
  item: T,
  at: (one: T) => Us,
): T[] {
  return [...items.filter(one => one.id !== item.id), item].sort(
    (one, other) => at(one) - at(other),
  )
}

const startOf = (clip: { start: Us }) => clip.start

/**
 * `block` put elsewhere (`before` is the block it replaces), its curves (`fields`) moved with it
 * unless the edit changed the curve itself, which is then already where it should be. They move
 * with the block's place on the clock: a move shifts them by the move of its start. Trimming the
 * start edge moves the start and the offset together (the offset by the trim times the rate): the
 * content stays where it is, and so do its curves. An edit of the rate or of the offset alone
 * moves nothing.
 */
function withTravelled<
  K extends string,
  T extends { start: Us; offset: Us; playRate?: number } & Partial<Record<K, SequenceChannel>>,
>(block: T, before: T | undefined, fields: readonly K[]): T {
  if (!before) return block
  const moved = block.start - before.start
  const trimmed = block.offset - before.offset
  const rate = block.playRate ?? 1
  // A rounded offset is a microsecond off the trim it follows.
  const trim = trimmed !== 0 && Math.abs(trimmed - moved * rate) <= 1
  const by = trim ? 0 : moved
  if (by === 0) return block
  const travelled: Partial<Record<K, SequenceChannel>> = {}
  for (const field of fields) {
    const curve = block[field]
    if (curve && curve === before[field]) travelled[field] = movedChannel(curve, by)
  }
  return { ...block, ...travelled }
}

/** A clip held to the clock: never before zero, never into its file before it begins, never empty. */
function heldClip<T extends { start: Us; offset: Us; duration: Us }>(
  sequence: Sequence,
  clip: T,
): T {
  return {
    ...clip,
    start: Math.max(0, clip.start),
    offset: Math.max(0, clip.offset),
    duration: Math.max(frameDuration(sequence.fps), clip.duration),
  }
}

const bindingOfActor = (sequence: Sequence, actorId: string): SequenceBinding | undefined =>
  sequence.bindings.find(binding => binding.actorId === actorId)

/**
 * The actor's binding changed — made first when the actor has none, its id drawn before `change`
 * runs: the ids a new binding is given come in the order the tests pin.
 */
function withBindingOf(
  sequence: Sequence,
  actor: ActorRef,
  newId: () => string,
  change: (binding: SequenceBinding) => SequenceBinding,
): Sequence {
  const bound = bindingOfActor(sequence, actor.id)
  if (bound)
    return withBindings(
      sequence,
      sequence.bindings.map(binding => (binding === bound ? change(binding) : binding)),
    )
  const made = change({ id: newId(), actorId: actor.id, name: actor.name, tracks: [] })
  return withBindings(sequence, [...sequence.bindings, made])
}

export function trackById(
  sequence: Sequence,
  trackId: string,
): { binding: SequenceBinding; track: SequenceTrack } | null {
  for (const binding of sequence.bindings)
    for (const track of binding.tracks) if (track.id === trackId) return { binding, track }
  return null
}

/** Each actor bound once, with a transform track, as an actor added is given. */
export function bindActors(
  sequence: Sequence,
  actors: readonly ActorRef[],
  newId: () => string,
): Sequence {
  return actors.reduce(
    (held, actor) =>
      bindingOfActor(held, actor.id)
        ? held
        : withBindingOf(held, actor, newId, binding => ({
            ...binding,
            tracks: [
              {
                id: newId(),
                property: 'transform',
                channels: emptyChannels({ property: 'transform' }),
              },
            ],
          })),
    sequence,
  )
}

/**
 * The bindings taken out, their tracks with them — with an actor the sequence carries, every one
 * it carries hung below it (`carriedFamily`), as a scene's children go with the actor they hang
 * under. An actor the sequence carries goes from everywhere, the cuts to it with it — nothing else
 * would ever put it on air —, unless an actor of the scene its tab shows answers to its id
 * (`inScene`: an older file's, a scene copied), whose camera those cuts then put on air; the cuts
 * to an actor of the scene stay, as its camera does. A camera that looked at or followed one of
 * them no longer does.
 */
export function unbind(
  sequence: Sequence,
  bindingIds: readonly string[],
  inScene: ReadonlySet<string>,
): Sequence {
  const asked = new Set(bindingIds)
  const family = new Set(
    carriedFamily(
      sequence,
      sequence.bindings.flatMap(binding =>
        asked.has(binding.id) && binding.spawn ? [binding.spawn.id] : [],
      ),
    ),
  )
  const gone = new Set(
    sequence.bindings.flatMap(binding =>
      asked.has(binding.id) || (binding.spawn && family.has(binding.spawn.id)) ? [binding.id] : [],
    ),
  )
  // The carried actor by its own id, as a cut, the band and the preview name it.
  const carried = new Set(
    sequence.bindings.flatMap(binding => {
      const spawn = gone.has(binding.id) ? binding.spawn : undefined
      return spawn && !inScene.has(spawn.id) ? [spawn.id] : []
    }),
  )
  // Its target gone, the aim would name nothing ever again.
  const kept = withoutIds(sequence.bindings, [...gone]).map(binding =>
    aimed(binding, {
      ...(binding.lookAt && gone.has(binding.lookAt.bindingId) ? { lookAt: null } : {}),
      ...(binding.follow && gone.has(binding.follow.bindingId) ? { follow: null } : {}),
      ...(binding.focusOn && gone.has(binding.focusOn.bindingId) ? { focusOn: null } : {}),
    }),
  )
  return {
    ...withBindings(sequence, kept),
    cuts: sequence.cuts.filter(cut => !carried.has(cut.cameraId)),
  }
}

/** What `aimCamera` sets of a camera's aim: a part given replaces the one held, null takes it off. */
export type AimChange = {
  lookAt?: CameraLookAt | null
  follow?: CameraFollow | null
  focusOn?: CameraFocusOn | null
}

/** `binding` with the parts `change` names replaced or taken off; the same one when none is. */
function aimed(binding: SequenceBinding, change: AimChange): SequenceBinding {
  if (change.lookAt === undefined && change.follow === undefined && change.focusOn === undefined)
    return binding
  const { lookAt: heldLook, follow: heldFollow, focusOn: heldFocus, ...rest } = binding
  const lookAt = change.lookAt === undefined ? heldLook : (change.lookAt ?? undefined)
  const follow = change.follow === undefined ? heldFollow : (change.follow ?? undefined)
  const focusOn = change.focusOn === undefined ? heldFocus : (change.focusOn ?? undefined)
  return {
    ...rest,
    ...(lookAt ? { lookAt } : {}),
    ...(follow ? { follow } : {}),
    ...(focusOn ? { focusOn } : {}),
  }
}

/**
 * A camera binding's aim — where it looks (`lookAt`), where it stands (`follow`), what it keeps in
 * focus (`focusOn`) — set or taken off, each at another binding of the sequence.
 */
export function aimCamera(sequence: Sequence, bindingId: string, change: AimChange): Sequence {
  if (!sequence.bindings.some(binding => binding.id === bindingId))
    throw new Error(`No binding ${bindingId} in this sequence: levelSequence.get lists them`)
  for (const part of [change.lookAt, change.follow, change.focusOn]) {
    if (!part) continue
    if (part.bindingId === bindingId)
      throw new Error('A camera aims at another binding of the sequence, never at itself')
    if (!sequence.bindings.some(binding => binding.id === part.bindingId))
      throw new Error(
        `No binding ${part.bindingId} in this sequence to aim at: levelSequence.get lists them`,
      )
  }
  return withBindings(
    sequence,
    sequence.bindings.map(binding => (binding.id === bindingId ? aimed(binding, change) : binding)),
  )
}

/** The actor's track of that kind — of that property, or on that field —, made (and the actor
 *  bound) when it has none. */
export function ensureTrack(
  sequence: Sequence,
  actor: ActorRef,
  kind: TrackKind,
  newId: () => string,
): { sequence: Sequence; trackId: string } {
  const key = trackKey(kind)
  const held = bindingOfActor(sequence, actor.id)?.tracks.find(one => trackKey(one) === key)
  if (held) return { sequence, trackId: held.id }
  const track: SequenceTrack = { ...kind, id: newId(), channels: emptyChannels(kind) }
  return {
    sequence: withBindingOf(sequence, actor, newId, binding => ({
      ...binding,
      tracks: [...binding.tracks, track],
    })),
    trackId: track.id,
  }
}

export function removeTracks(sequence: Sequence, trackIds: readonly string[]): Sequence {
  const gone = new Set(trackIds)
  return withBindings(
    sequence,
    sequence.bindings.map(binding => {
      const kept = { ...binding, tracks: withoutIds(binding.tracks, trackIds) }
      if (!binding.animation || !gone.has(binding.animation.id)) return kept
      const { animation: _animation, ...rest } = kept
      return rest
    }),
  )
}

/** A Skeletal Animation track, the binding that holds it and the lane a section stands in. */
export type SectionAt = {
  binding: SequenceBinding
  track: SequenceAnimTrack
  lane: SequenceAnimLane
  section: SequenceAnimSection
}

export function sectionById(sequence: Sequence, sectionId: string): SectionAt | null {
  for (const binding of sequence.bindings) {
    const track = binding.animation
    if (!track) continue
    for (const lane of track.lanes)
      for (const section of lane.sections)
        if (section.id === sectionId) return { binding, track, lane, section }
  }
  return null
}

function animTrackById(
  sequence: Sequence,
  trackId: string,
): { binding: SequenceBinding; track: SequenceAnimTrack } | null {
  for (const binding of sequence.bindings)
    if (binding.animation?.id === trackId) return { binding, track: binding.animation }
  return null
}

/** The model's Skeletal Animation track, made with one lane (and the actor bound) when needed. */
export function ensureAnimTrack(
  sequence: Sequence,
  actor: ActorRef,
  newId: () => string,
): { sequence: Sequence; trackId: string; laneId: string } {
  const held = bindingOfActor(sequence, actor.id)?.animation
  if (held) return { sequence, trackId: held.id, laneId: held.lanes[0]?.id ?? '' }
  const animation: SequenceAnimTrack = { id: newId(), lanes: [{ id: newId(), sections: [] }] }
  const laneId = animation.lanes[0]?.id ?? ''
  return {
    sequence: withBindingOf(sequence, actor, newId, binding => ({ ...binding, animation })),
    trackId: animation.id,
    laneId,
  }
}

function mapAnimTrack(
  sequence: Sequence,
  trackId: string,
  change: (track: SequenceAnimTrack) => SequenceAnimTrack,
): Sequence {
  if (!animTrackById(sequence, trackId))
    throw new Error(`No animation track ${trackId} in this sequence`)
  return withBindings(
    sequence,
    sequence.bindings.map(binding =>
      binding.animation?.id === trackId
        ? { ...binding, animation: change(binding.animation) }
        : binding,
    ),
  )
}

/** A section held to the clock as every clip is, its blends inside it. */
function heldSection(sequence: Sequence, section: SequenceAnimSection): SequenceAnimSection {
  const held = heldClip(sequence, section)
  return {
    ...held,
    fadeIn: Math.min(Math.max(0, section.fadeIn), held.duration),
    fadeOut: Math.min(Math.max(0, section.fadeOut), held.duration),
  }
}

/** A section put in a lane of the track, or the one of that id replaced — moved there if need be. */
export function putSection(
  sequence: Sequence,
  trackId: string,
  laneId: string,
  section: SequenceAnimSection,
): Sequence {
  const before = sectionById(sequence, section.id)?.section
  const placed = heldSection(sequence, section)
  const held = withTravelled(placed, before, ['weight'])
  return mapAnimTrack(sequence, trackId, track => {
    if (!track.lanes.some(lane => lane.id === laneId))
      throw new Error(`No lane ${laneId} on animation track ${trackId}`)
    return {
      ...track,
      lanes: track.lanes.map(lane => ({
        ...lane,
        sections:
          lane.id === laneId
            ? placedById(lane.sections, held, startOf)
            : withoutIds(lane.sections, [section.id]),
      })),
    }
  })
}

export function removeSections(sequence: Sequence, sectionIds: readonly string[]): Sequence {
  return withBindings(
    sequence,
    sequence.bindings.map(binding =>
      binding.animation
        ? {
            ...binding,
            animation: {
              ...binding.animation,
              lanes: binding.animation.lanes.map(lane => ({
                ...lane,
                sections: withoutIds(lane.sections, sectionIds),
              })),
            },
          }
        : binding,
    ),
  )
}

/** ADS's `lanesPlus`: one more lane at the bottom of the track, played with those above. */
export function addLane(sequence: Sequence, trackId: string, laneId: string): Sequence {
  return mapAnimTrack(sequence, trackId, track => ({
    ...track,
    lanes: [...track.lanes, { id: laneId, sections: [] }],
  }))
}

/** ADS's `lanesMinus`: a lane and its sections off the track; the last one is kept. */
export function removeLane(sequence: Sequence, trackId: string, laneId: string): Sequence {
  return mapAnimTrack(sequence, trackId, track => {
    if (!track.lanes.some(lane => lane.id === laneId))
      throw new Error(`No lane ${laneId} on animation track ${trackId}`)
    if (track.lanes.length <= 1)
      throw new Error('A track keeps one lane: remove the track itself (levelSequence.removeTrack)')
    return { ...track, lanes: track.lanes.filter(lane => lane.id !== laneId) }
  })
}

/**
 * Each track changed; a binding none of whose tracks changed is kept as it was, so what is read
 * of it once (its keys, on the band) is not read again for an edit elsewhere.
 */
function mapTracks(sequence: Sequence, change: (track: SequenceTrack) => SequenceTrack): Sequence {
  return withBindings(
    sequence,
    sequence.bindings.map(binding => {
      const tracks = binding.tracks.map(change)
      return sameOrder(tracks, binding.tracks) ? binding : { ...binding, tracks }
    }),
  )
}

const settled = (
  track: SequenceTrack,
  keysOf: (keys: readonly SequenceKey[], channel: number) => SequenceKey[],
): SequenceTrack => ({
  ...track,
  channels: track.channels.map((channel, index) =>
    settledChannel({ ...channel, keys: keysOf(channel.keys, index) }),
  ),
})

/** A value `setKeys` keys a channel with: a finite number, nothing else. */
const keying = (value: number | undefined): value is number =>
  value !== undefined && Number.isFinite(value)

/**
 * Whether `setKeys` with `values` keys `track` at all: a value it keys with given to one of its
 * channels — a key made even where the key there already held it.
 */
export const setsKeys = (track: SequenceTrack, values: readonly (number | undefined)[]): boolean =>
  track.channels.some((_, index) => keying(values[index]))

/**
 * Keys every channel given a value at `time` — « Add key »: a key already there keeps its
 * interpolation and tangents and takes the new value. A visibility key always holds.
 */
export function setKeys(
  sequence: Sequence,
  trackId: string,
  time: Us,
  values: readonly (number | undefined)[],
  interpolation?: Interpolation,
): Sequence {
  const found = trackById(sequence, trackId)
  if (!found) throw new Error(`No track ${trackId} in this sequence`)
  const facts = trackFacts(found.track)
  const mode = facts.holds ? 'constant' : (interpolation ?? facts.interpolation)
  return mapTracks(sequence, track =>
    track.id !== trackId
      ? track
      : settled(track, (keys, index) => {
          const value = values[index]
          if (!keying(value)) return [...keys]
          const own = keys.find(key => key.time === time)
          const key = own
            ? { ...own, value, ...(interpolation ? { interpolation: mode } : {}) }
            : newKey(time, value, mode)
          return [...keys.filter(one => one.time !== time), key]
        }),
  )
}

/** A track's instants picked, each with the channels picked there; null for all of them. */
type Picked = Map<Us, Set<number> | null>

const refsByTrack = (refs: readonly KeyAt[]): Map<string, Picked> => {
  const map = new Map<string, Picked>()
  for (const { trackId, time, channel } of refs) {
    const times: Picked = map.get(trackId) ?? new Map()
    const channels = times.get(time)
    const all = channel === undefined || channels === null
    times.set(time, all ? null : (channels ?? new Set<number>()).add(channel))
    map.set(trackId, times)
  }
  return map
}

const picks = (times: Picked, key: SequenceKey, channel: number): boolean => {
  const channels = times.get(key.time)
  return channels === null || (channels?.has(channel) ?? false)
}

export function removeKeys(sequence: Sequence, refs: readonly KeyAt[]): Sequence {
  const picked = refsByTrack(refs)
  return mapTracks(sequence, track => {
    const times = picked.get(track.id)
    if (!times) return track
    return settled(track, (keys, channel) => keys.filter(key => !picks(times, key, channel)))
  })
}

/**
 * The step a move of the keys at `refs` takes, one for all so none meet another or pass it: keys
 * all on the frames move by whole frames (`delta` rounded), so they stay on them; with one off them
 * (keyed at a head between two frames), by the very step — the key a drag grabbed lands on the frame
 * it reached.
 */
export function moveStep(refs: readonly KeyAt[], delta: Us, fps: number): Us {
  const framed = refs.every(ref => snapToFrame(ref.time, fps) === ref.time)
  return framed ? Math.round(delta / frameDuration(fps)) * frameDuration(fps) : delta
}

/** The keys moved by one `moveStep`, never before zero; a moved key lands over one standing there. */
export function moveKeys(sequence: Sequence, refs: readonly KeyAt[], delta: Us): Sequence {
  const step = moveStep(refs, delta, sequence.fps)
  if (step === 0) return sequence
  const picked = refsByTrack(refs)
  return mapTracks(sequence, track => {
    const times = picked.get(track.id)
    if (!times) return track
    return settled(track, (keys, channel) => [
      ...keys.filter(key => !picks(times, key, channel)),
      ...keys
        .filter(key => picks(times, key, channel))
        .map(key => ({ ...key, time: Math.max(0, key.time + step) })),
    ])
  })
}

export type KeyChange = {
  interpolation?: Interpolation
  tangentMode?: TangentMode
  /** Slopes, value per second. Setting one makes an auto key a user key. */
  arrive?: number
  leave?: number
  value?: number
  /**
   * Which tangents carry a handle of their own length. Turned on, a handle not yet given a length
   * takes the engine's own — a third of its segment's length in seconds and values; `none` clears
   * the mode and both lengths.
   */
  weightMode?: WeightMode
  arriveWeight?: number
  leaveWeight?: number
  /** Only that channel of the track (0 = x of a location, r of a colour); absent, all of them. */
  channel?: number
}

/** The keys' interpolation, tangents or value — its key properties, one step. */
export function editKeys(sequence: Sequence, refs: readonly KeyAt[], change: KeyChange): Sequence {
  const picked = refsByTrack(refs)
  return mapTracks(sequence, track => {
    const times = picked.get(track.id)
    if (!times) return track
    const holds = trackFacts(track).holds === true
    return settled(track, (keys, index) =>
      keys.map((key, at) => {
        if (!picks(times, key, index) || (change.channel !== undefined && change.channel !== index))
          return key
        const slopes = change.arrive !== undefined || change.leave !== undefined
        const tangentMode =
          change.tangentMode ?? (slopes && isAutoMode(key.tangentMode) ? 'user' : key.tangentMode)
        // A user key has ONE slope: whichever side is given sets both.
        const one = change.arrive ?? change.leave ?? key.leave
        const arrive = tangentMode === 'user' ? one : (change.arrive ?? key.arrive)
        const leave = tangentMode === 'user' ? one : (change.leave ?? key.leave)
        const interpolation = holds ? 'constant' : (change.interpolation ?? key.interpolation)
        // Weights are the engine's only on a key that keeps them: a linear key, or one whose
        // slopes the engine works out, takes none, and is left as it is.
        const counts = keepsWeights({ ...key, interpolation, tangentMode })
        const weightMode = !counts
          ? key.weightMode
          : change.weightMode === 'none'
            ? undefined
            : (change.weightMode ?? key.weightMode)
        /** A side's weight: asked, else held, else the default length across its segment. */
        const weightOf = (side: HandleSide): number | undefined => {
          const arrives = side === 'arrive'
          const held = arrives ? key.arriveWeight : key.leaveWeight
          if (!counts) return held
          if (weightMode !== 'both' && weightMode !== side) return undefined
          const asked = arrives ? change.arriveWeight : change.leaveWeight
          if (asked !== undefined || held !== undefined) return asked ?? held
          return sideHandle(keys, at, side, arrives ? arrive : leave)
        }
        return {
          ...key,
          value: change.value ?? key.value,
          interpolation,
          tangentMode,
          arrive,
          leave,
          // Set back to none, a key holds no weights at all.
          weightMode,
          arriveWeight: weightOf('arrive'),
          leaveWeight: weightOf('leave'),
        }
      }),
    )
  })
}

/** Every instant the tracks key any channel at, once each, in order. */
export function keyTimesOf(tracks: Iterable<SequenceTrack>): Us[] {
  const times = new Set<Us>()
  for (const track of tracks)
    for (const channel of track.channels) for (const key of channel.keys) times.add(key.time)
  return [...times].sort((one, other) => one - other)
}

/** Every key instant of the sequence's tracks, once each, in order: where `,` and `.` stop. */
export const keyTimes = (sequence: Sequence): Us[] =>
  keyTimesOf(sequence.bindings.flatMap(binding => binding.tracks))

const sortedCuts = (cuts: readonly CameraCut[]) => [...cuts].sort((a, b) => a.start - b.start)

/**
 * `cut` with each ease held to its length, as the reference holds a section's, none written where
 * it is 0 nor a blend that is the default: a hard cut leaves the file as it was.
 */
function heldCut(cut: CameraCut): CameraCut {
  const { easeIn, easeOut, blend, ...rest } = cut
  const held = (ease: Us | undefined) => Math.min(ease ?? 0, cut.duration)
  return {
    ...rest,
    ...(held(easeIn) > 0 ? { easeIn: held(easeIn) } : {}),
    ...(held(easeOut) > 0 ? { easeOut: held(easeOut) } : {}),
    ...(blend && blend !== DEFAULT_CUT_BLEND ? { blend } : {}),
  }
}

/**
 * A camera on air from `start` — « add camera cut »: to the next cut, or to the end of
 * the playback range when none follows, and the cut it falls in ends where it starts.
 */
export function addCut(
  sequence: Sequence,
  cut: Omit<CameraCut, 'duration'> & { duration?: Us },
): Sequence {
  const frame = frameDuration(sequence.fps)
  const next = sortedCuts(sequence.cuts).find(other => other.start > cut.start)
  const room = (next?.start ?? Math.max(sequence.end, cut.start + frame)) - cut.start
  const duration = Math.max(frame, Math.min(cut.duration ?? room, room))
  const cuts = sequence.cuts.flatMap((other): CameraCut[] => {
    if (other.start === cut.start) return []
    const end = other.start + other.duration
    if (other.start < cut.start && end > cut.start)
      return [heldCut({ ...other, duration: cut.start - other.start })]
    return [other]
  })
  return { ...sequence, cuts: [...cuts, heldCut({ ...cut, duration })] }
}

/**
 * A cut moved, trimmed, given another camera or other eases, held between its neighbours, its
 * eases within it.
 */
export function editCut(
  sequence: Sequence,
  cutId: string,
  change: Partial<Omit<CameraCut, 'id'>>,
): Sequence {
  const ordered = sortedCuts(sequence.cuts)
  const at = ordered.findIndex(cut => cut.id === cutId)
  const cut = ordered[at]
  if (!cut) throw new Error(`No camera cut ${cutId} in this sequence`)
  const frame = frameDuration(sequence.fps)
  const floor = ordered[at - 1]
    ? (ordered[at - 1]?.start ?? 0) + (ordered[at - 1]?.duration ?? 0)
    : 0
  const ceiling = ordered[at + 1]?.start ?? Number.POSITIVE_INFINITY
  const start = Math.min(Math.max(change.start ?? cut.start, floor), ceiling - frame)
  const duration = Math.max(frame, Math.min(change.duration ?? cut.duration, ceiling - start))
  const next = heldCut({ ...cut, ...defined(change), start, duration })
  return { ...sequence, cuts: sequence.cuts.map(one => (one.id === cutId ? next : one)) }
}

export const removeCuts = (sequence: Sequence, cutIds: readonly string[]): Sequence => ({
  ...sequence,
  cuts: withoutIds(sequence.cuts, cutIds),
})

export function putEvent(sequence: Sequence, event: SequenceEvent, moveEnd = true): Sequence {
  const before = sequence.events.find(one => one.id === event.id)
  // A repeater's end goes with its start — unless the edit set the end itself (`moveEnd` false).
  const moved =
    moveEnd && before?.until !== undefined && event.until === before.until
      ? { ...event, until: before.until + (event.at - before.at) }
      : event
  return { ...sequence, events: placedById(sequence.events, moved, one => one.at) }
}

export const removeEvents = (sequence: Sequence, eventIds: readonly string[]): Sequence => ({
  ...sequence,
  events: withoutIds(sequence.events, eventIds),
})

/** A sound put on the clock, or the one of that id replaced. */
export function putAudio(sequence: Sequence, sound: SequenceAudio): Sequence {
  const before = sequence.audio.find(one => one.id === sound.id)
  const placed = heldClip(sequence, sound)
  const held = withTravelled(placed, before, ['volumeCurve', 'pitch'])
  return { ...sequence, audio: placedById(sequence.audio, held, startOf) }
}

export const removeAudio = (sequence: Sequence, audioIds: readonly string[]): Sequence => ({
  ...sequence,
  audio: withoutIds(sequence.audio, audioIds),
})

/** A sub-sequence put on the clock, or the one of that id replaced. */
export const putSub = (sequence: Sequence, sub: SequenceSub): Sequence => ({
  ...sequence,
  subs: placedById(sequence.subs, heldClip(sequence, sub), startOf),
})

export const removeSubs = (sequence: Sequence, subIds: readonly string[]): Sequence => ({
  ...sequence,
  subs: withoutIds(sequence.subs, subIds),
})

/** « Convert to Spawnable »: each actor's binding carries the actor from now on. */
export function spawnActors(sequence: Sequence, actors: readonly Actor[]): Sequence {
  const byId = new Map(actors.map(actor => [actor.id, actor]))
  return {
    ...sequence,
    bindings: sequence.bindings.map(binding => {
      const actor = byId.get(binding.actorId)
      return actor ? { ...binding, name: actor.name, spawn: actor } : binding
    }),
  }
}

/**
 * Actors the sequence brings itself, in no scene file: each bound with a transform track and
 * carried by its binding (a spawnable).
 */
export const carryActors = (
  sequence: Sequence,
  actors: readonly Actor[],
  newId: () => string,
): Sequence => spawnActors(bindActors(sequence, actors, newId), actors)

/** A binding whose actor the sequence no longer builds keeps no Spawned track: none plays there. */
const unspawned = <B extends SequenceBinding>(binding: B): B =>
  binding.tracks.some(track => track.property === 'spawned')
    ? { ...binding, tracks: binding.tracks.filter(track => track.property !== 'spawned') }
    : binding

/** « Convert to Possessable »: the bindings name actors of the scene again. */
export function possessActors(sequence: Sequence, actorIds: readonly string[]): Sequence {
  const back = new Set(actorIds)
  return {
    ...sequence,
    bindings: sequence.bindings.map(binding => {
      if (!back.has(binding.actorId) || !binding.spawn) return binding
      const { spawn: _spawn, ...possessed } = binding
      return unspawned(possessed)
    }),
  }
}

/**
 * The bindings `ids` made the player's avatar (`player`), or the actor they name again: a Player
 * binding plays the avatar wherever the sequence plays. A spawnable stays one, its Spawned track
 * gone: the Sequence editor previews it on its spawn, which the game never builds (`castSequence`).
 */
export function markPlayer(sequence: Sequence, ids: readonly string[], player: boolean): Sequence {
  const marked = new Set(ids)
  return {
    ...sequence,
    bindings: sequence.bindings.map(binding => {
      if (!marked.has(binding.id)) return binding
      const { player: _was, ...own } = binding
      return player ? { ...unspawned(own), player: true } : own
    }),
  }
}

/**
 * The bindings of the actors `fresh` names, and the cuts to them, following each to its new id:
 * an actor converted to the sequence's own or back takes a fresh one, its tracks staying on its
 * binding's. What a binding carries is left as it is: `spawnActors` lays it, `possessActors` drops
 * it.
 */
export function renameActors(sequence: Sequence, fresh: ReadonlyMap<string, string>): Sequence {
  return {
    ...sequence,
    bindings: sequence.bindings.map(binding => {
      const id = fresh.get(binding.actorId)
      return id ? { ...binding, actorId: id } : binding
    }),
    cuts: sequence.cuts.map(cut => {
      const id = fresh.get(cut.cameraId)
      return id ? { ...cut, cameraId: id } : cut
    }),
  }
}

type TrackSettings = {
  completion?: Completion
  /** What its channels give before their first key and after their last. */
  preInfinity?: Extrapolation
  postInfinity?: Extrapolation
}

/**
 * A track's completion, and the extrapolations of every channel of a property track. A
 * Skeletal Animation track has a completion only: its blocks are not curves.
 */
export function setTrackSettings(
  sequence: Sequence,
  trackId: string,
  change: TrackSettings,
): Sequence {
  const { completion, preInfinity, postInfinity } = change
  const kept = completion ? { completion } : {}
  if (animTrackById(sequence, trackId)) {
    if (preInfinity !== undefined || postInfinity !== undefined)
      throw new Error('A Skeletal Animation track has no curves to extrapolate')
    return mapAnimTrack(sequence, trackId, track => ({ ...track, ...kept }))
  }
  if (!sequence.bindings.some(binding => binding.tracks.some(one => one.id === trackId)))
    throw new Error(`No track ${trackId} in this sequence`)
  return mapTracks(sequence, track =>
    track.id !== trackId
      ? track
      : {
          ...track,
          ...kept,
          channels: track.channels.map(channel => ({
            ...channel,
            ...(preInfinity ? { preInfinity } : {}),
            ...(postInfinity ? { postInfinity } : {}),
          })),
        },
  )
}
