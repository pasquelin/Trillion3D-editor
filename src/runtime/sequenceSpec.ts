import type {
  AnimationSection,
  AudioSection,
  Camera,
  Clip,
  Completion,
  CurveKey,
  CurveSpec,
  Object3D,
  SequenceMixer,
  SequenceSoundVoice,
  SequenceSpec,
  SequenceTrack as EngineTrack,
  SequenceView,
  StepSpec,
} from 'trillion3d'
import { toLinear, toSrgb } from '@shared/domain/color'
import { defined } from '@shared/guards'
import { clamp } from '@shared/numeric'
import { SECOND, usToSeconds, type Us } from '@shared/domain/time'
import type { Actor } from '@/model/level'
import {
  DEFAULT_CUT_BLEND,
  type CameraCut,
  type EventThen,
  type Extrapolation,
  type FieldTarget,
  type HandleSide,
  type SequenceAnimLane,
  type SequenceAnimSection,
  type SequenceAudio,
  type SequenceChannel,
  type SequenceEvent,
  type SequenceKey,
  type SequenceTrack,
  type Sequence,
  type FieldTrack,
} from '@/model/sequence'
import { lookOwner } from './cameraLook'
import type { EasedShot } from './cutBlend'
import { fieldHolders, type Colour } from './fieldOwners'
import { effectAt } from './particles/effects'
import { rigTarget } from './mounts'
import { hasKeys, type ComposedSequence } from './sequenceCompose'
import { isOn, spawnedSpans, spawnedSteps } from './sequenceSpawned'
import { lastAtOrBefore } from './animation/curveMath'
import {
  computes,
  isCycling,
  isWeighted,
  keepsWeights,
  keptWeights,
  lapOf,
  movedChannel,
  newKey,
  readAt,
  segmentKind,
  settledKeys,
  slope,
  weightedPiece,
  type Handle,
} from './sequenceCurve'

/**
 * A composed sequence (`sequenceCompose.ts`) as the engine's own `SequenceSpec`: the document
 * stays the truth, the engine's sequence player (`animation.sequence`) evaluates and plays it —
 * its curves, its head, its events, its sounds, its cuts and its clips. Nothing here knows React
 * or the editor: it ships in the exported player.
 *
 * A sub-sequence's tracks are laid on the outer clock, cut to its section, in the order the
 * sequences write (`passes`): of two tracks on one property the later writes last, so the higher
 * bias — at a tie, the outer sequence — wins where it has keys, as `composedFrameAt` does. A
 * spawnable a section or a Spawned track limits stands in the world as they say, through a bool
 * track of its own (`spawnedSteps`).
 */

/**
 * An actor of the scene and the engine object that stands for it; for a spawnable the sequence
 * built, what puts it in the world or takes it out (`presence`): out of it, it is no target an aim
 * reads, and its Spawned track and its section write it.
 */
export type BoundActor = { actor: Actor; object: Object3D; presence?: Presence }

/** A spawnable in the world or out of it: what a Spawned track writes (`property: 'spawned'`). */
export type Presence = { spawned: boolean }

/** What a model's mixer lends a Skeletal Animation track, once the model has loaded. */
export type ModelTracks = {
  mixer: SequenceMixer
  /** A clip a section names (the model's own, a motion file, the library's); null if unread. */
  clip(name: string): Promise<Clip | null>
}

/** A model's animation, which may not have loaded yet: the sequence is made again when it has. */
export type ModelSource = {
  /** What the track plays on; null until the model has loaded. */
  tracks(): ModelTracks | null
  /** Tells `told` once the model has loaded; the result stops telling. */
  onBound(told: () => void): () => void
}

/**
 * The models a sequence waits for: `model(id)` answers what a model's animation track plays on, or
 * null while it loads — noting that the sequence is to be made again once it has (`onLoaded`) —,
 * and `release()` stops waiting. Shared by the game's player and the editor's preview, which
 * differ only in where a model comes from (`sourceOf`) and what they do when one has loaded.
 */
export function modelWaits(
  sourceOf: (actorId: string) => ModelSource | null,
  onLoaded: () => void,
) {
  const waits = keyedWaits<string>(onLoaded)
  return {
    model(id: string): ModelTracks | null {
      const source = sourceOf(id)
      const tracks = source?.tracks() ?? null
      if (source && !tracks) waits.wait(id, bound => source.onBound(bound))
      return tracks
    },
    release: waits.release,
  }
}

/**
 * What a sequence waits for, one wait per key, `over` told as each ends: `wait(key, start)` starts
 * one where none runs for `key` — `start` handed what ends it, answering what stops it, or null
 * where nothing is to come —, and `release()` stops every one.
 */
export function keyedWaits<K>(over: () => void) {
  const waits = new Map<K, () => void>()
  return {
    wait(key: K, start: (ended: () => void) => (() => void) | null): void {
      if (waits.has(key)) return
      const stop = start(() => {
        waits.delete(key)
        over()
      })
      if (stop) waits.set(key, stop)
    },
    release() {
      for (const stop of waits.values()) stop()
      waits.clear()
    },
  }
}

/** What the spec reads from the world it plays in. */
type SpecHost = {
  bound(actorId: string): BoundActor | null
  /** The camera a cut looks through for a camera actor, posed with it and with its lens. */
  camera(actorId: string): Camera | null
  /**
   * What a track leaves once the sequence stops or ends: the game keeps the last frame, the
   * editor's preview gives every object back as the scene file has it.
   */
  completion: Completion
  /** The view the cuts lend their cameras to; absent, the sequence has no camera cut track. */
  view?: SequenceView
  /**
   * Told the shots as the cut track plays them, in their order of start, where one of them eases:
   * the blends the view makes of what the engine cuts at once (`shotBlends`).
   */
  eased?(shots: readonly EasedShot[]): void
  /**
   * What a model's animation track plays on; null for no model, or one still loading (its track is
   * left out, and the host makes the sequence again when it has loaded).
   */
  model(actorId: string): ModelTracks | null
  /** The voice that plays a sound; null where nothing can sound. */
  voice(sound: SequenceAudio): SequenceSoundVoice | null
  /** How it plays, which a sequence player says; absent, once at the clock's pace (`ONCE`). */
  playback?: SequencePlayback
  /**
   * Gives `object` a material of its own, whose `field` a material track writes: the file it wears
   * is shared by every mesh wearing it (`ownedMaterials`). Absent, the track writes what it wears.
   */
  ownMaterial?(object: Object3D, field: string): void
  /**
   * Told of a mesh whose material, worn now, holds no field its material track keys, its material
   * file maybe not built yet: the host makes the sequence again once that build is on
   * (`onFirstBuild`), as for a model that loads. Absent, the track plays on what the mesh wears.
   */
  awaitMaterial?(object: Object3D): void
}

/** How one play of a sequence goes: what the sequence player playing it says (`level.ts`). */
export type SequencePlayback = {
  loop: boolean
  /** How fast the head runs, 1 as the clock does (the engine's `playRate`). */
  playRate: number
  /** Whether it holds its last frame at its end, its tracks not completed (`pauseAtEnd`). */
  pauseAtEnd: boolean
}

/** A sequence no sequence player plays — a script's, the preview's: once, as the clock runs. */
export const ONCE: SequencePlayback = { loop: false, playRate: 1, pauseAtEnd: false }

/** The sequence's own clock: a layer's times moved onto its outer one, cut to its section. */
type Window = { shift: Us; from: Us; to: Us; cut: boolean }

/** The outer sequence itself: nothing moved, nothing cut. */
const ROOT: Window = { shift: 0, from: 0, to: Infinity, cut: false }

/** Where a block of `start` to `end` stands in the window, on the outer clock; null if outside. */
function place(window: Window, start: Us, end: Us): { start: Us; end: Us } | null {
  const placed = {
    start: Math.max(start + window.shift, window.from),
    end: Math.min(end + window.shift, window.to),
  }
  return placed.end > placed.start ? placed : null
}

/**
 * A colour as the editor keys it over the engine's linear one: a colour picked in sRGB held to 0–1,
 * a scale per channel (`picked` false) as the engine holds it, at zero and up. The engine's track
 * reads the components it keeps and writes the ones it evaluates through this target, which
 * converts and holds them on every write, between keys too, as the game always did — and passes
 * on only a colour that changed: the round trip through sRGB, or a hold, would rewrite it at
 * every frame. The colour is the one its object holds at each read and write (`colourNow`):
 * none, it reads 0 and takes nothing.
 */
function heldColour(colourNow: () => Colour | null, picked: boolean): { color: Colour } {
  const read = picked ? toSrgb : (value: number) => value
  const held = picked
    ? (value: number) => toLinear(clamp(value, 0, 1))
    : (value: number) => Math.max(0, value)
  const channel = (key: 'r' | 'g' | 'b') => {
    const colour = colourNow()
    return colour ? read(colour[key]) : 0
  }
  return {
    color: {
      get r() {
        return channel('r')
      },
      get g() {
        return channel('g')
      },
      get b() {
        return channel('b')
      },
      setRGB: (r, g, b) => {
        const colour = colourNow()
        if (!colour) return
        const red = held(r)
        const green = held(g)
        const blue = held(b)
        if (red !== colour.r || green !== colour.g || blue !== colour.b)
          colour.setRGB(red, green, blue)
      },
    },
  }
}

/**
 * The floors the editor holds a field to where the engine takes any number: a light's intensity at
 * zero and up, as a light actor's own is (`LightActor`) and as the game always held it.
 */
const FLOORS: Partial<Record<FieldTarget, Readonly<Record<string, number>>>> = {
  light: { intensity: 0 },
}

/** The floor the editor holds `target`'s `field` to as a track writes it (`FLOORS`); none for most. */
export const floorOf = (target: FieldTarget, field: string): number | undefined =>
  FLOORS[target]?.[field]

/** What a number or bool track writes: one value, as the field takes it. */
type Held<T> = { value: T }

/**
 * `field` of the object `holder` gives at each read and write — `first` as the track is made — as
 * a track's target, each write passed through `hold` first and passed on only when it changes the
 * field: an integer between two keys, a value on its floor, would rewrite it at every frame. A
 * value the engine refuses — past the bound its rule sets, which the engine's track would throw at
 * in the middle of a frame (`docs/fr/ecarts-moteur.md`) — leaves the field as it was; one of
 * `refused`, a value refused once that always will be, is not handed to it again. While no object
 * holds it, nothing is written and the last value read is read.
 */
function heldField<T>(
  holder: () => object | null,
  first: object,
  field: string,
  hold: (value: T) => T,
  refused?: Set<T>,
): Held<T> {
  const read = (owner: object): T =>
    // `as`: a holder gives an object only while its field holds a T (`fieldHolders`).
    Reflect.get(owner, field) as T
  let last = read(first)
  return {
    get value(): T {
      const owner = holder()
      if (owner) last = read(owner)
      return last
    },
    set value(written: T) {
      const owner = holder()
      if (!owner) return
      const next = hold(written)
      if (next === read(owner) || refused?.has(next)) return
      try {
        Reflect.set(owner, field, next)
      } catch {
        // Refused by its rule: the field keeps the last value it took.
        refused?.add(next)
      }
    },
  }
}

/** How a number of a field is held as it is written: whole for an integer, on its floor. */
function numberHold(track: FieldTrack): (value: number) => number {
  const floor = floorOf(track.target, track.field)
  const whole = track.type === 'integer'
  return value => {
    const held = floor === undefined ? value : Math.max(floor, value)
    return whole ? Math.round(held) : held
  }
}

/**
 * A key's weights as the engine takes them, scaled with the values: a weight is the length of a
 * handle in the plane of seconds and values, so scaling the values changes it (`scaledHandle`).
 */
function weightsOf(key: SequenceKey, scale: number) {
  const weight = (length: number | undefined, tangent: number) =>
    length === undefined || scale === 1
      ? length
      : scaledHandle({ slope: tangent, weight: length }, scale).weight
  const arriveWeight = weight(key.arriveWeight, key.arrive)
  const leaveWeight = weight(key.leaveWeight, key.leave)
  return defined({ weightMode: key.weightMode, arriveWeight, leaveWeight })
}

/**
 * A key as the engine takes it, its values and slopes scaled. A key that computes its tangents is
 * sent none, for the engine to work out as the editor does (`settledKeys`) — or, with `given`, as
 * a manual key with the tangents the Curves panel draws, for curves where keys are added around
 * it that must not make the engine settle it again.
 */
function keyOf(key: SequenceKey, scale: number, given = false): CurveKey {
  const computed = computes(key)
  const none = computed && !given
  return {
    time: usToSeconds(key.time),
    value: key.value * scale,
    interpolation: key.interpolation,
    // The document's tangent modes are the engine's, by name.
    tangentMode: computed && given ? 'user' : key.tangentMode,
    arriveTangent: none ? 0 : key.arrive * scale,
    leaveTangent: none ? 0 : key.leave * scale,
    ...(keepsWeights(key) ? weightsOf(key, scale) : {}),
  }
}

/**
 * A key inside a cut section (`key` settled, its tangents the engine's own, its weights already
 * taken off where the engine zeroes them). The engine works the tangents of an auto or linear key
 * out again from the keys next to it, which a cut changes: so each goes as a cubic key with its
 * tangents given — a linear segment, tangents equal to its chord, is the same line —, a constant
 * one staying constant.
 */
function cutKey(key: SequenceKey, shift: Us, scale: number): CurveKey {
  return {
    time: usToSeconds(key.time + shift),
    value: key.value * scale,
    interpolation: key.interpolation === 'constant' ? 'constant' : 'cubic',
    tangentMode: key.tangentMode === 'break' ? 'break' : 'user',
    arriveTangent: key.arrive * scale,
    leaveTangent: key.leave * scale,
    ...weightsOf(key, scale),
  }
}

/** Most laps of a cycling channel laid inside a section: a longer section is cut short here. */
const MAX_LAPS = 500

/** The handle of the key as the engine takes it, its length scaled with the slope it follows. */
function scaledHandle(handle: Handle, scale: number): Handle {
  const across = handle.weight / Math.hypot(1, handle.slope)
  const rise = handle.slope * scale
  return { slope: rise, weight: across * Math.hypot(1, rise) }
}

/** A sent key given a handle on `side`: its tangent and weight, the mode counting the side. */
function withHandle(key: CurveKey, side: HandleSide, handle: Handle): void {
  const other: HandleSide = side === 'arrive' ? 'leave' : 'arrive'
  if (side === 'arrive') {
    key.arriveTangent = handle.slope
    key.arriveWeight = handle.weight
  } else {
    key.leaveTangent = handle.slope
    key.leaveWeight = handle.weight
  }
  key.weightMode = key.weightMode === 'both' || key.weightMode === other ? 'both' : side
}

/**
 * The keys of a channel inside a layer's section: its own keys and, where it cycles, the laps of
 * them from the one the section starts in to the one it ends in (`lapOf`), each with its tangents
 * given (`cutKey`); and the section's two edges, keys with the value and the slope the channel has
 * there (`readAt`) — constant inside a constant segment, and in a weighted one the exact piece of
 * the curve, handles and weights, split with the keys next to it —, so the curve through the
 * section is the channel's own, extrapolation included. A segment the engine plays linear is sent
 * with both ends' tangents the chord. Where the channel goes on from its end held or along its
 * line, the end key's tangent toward the edge is the edge's slope, which makes that stretch the
 * straight one it is. Where the channel gives no value (an extrapolation of `none`) no edge is
 * keyed. The engine writes nothing outside the section: the caller gives the curve no
 * extrapolation.
 */
function cutKeys(
  channel: SequenceChannel,
  settled: readonly SequenceKey[],
  window: Window,
  scale: number,
): CurveKey[] {
  // The weights the engine would zero are taken off first, so that a lap run backwards (which
  // gives its keys another kind) keeps what the original key's kind decided.
  const keys = settled.map(keptWeights)
  const first = keys[0]
  const last = keys[keys.length - 1]
  if (!first || !last) return []
  const pre = channel.preInfinity ?? 'constant'
  const post = channel.postInfinity ?? 'constant'
  const span = last.time - first.time
  const ownFrom = window.from - window.shift
  const ownTo = window.to - window.shift
  // The laps the section starts in and ends in, before the keys and after them.
  const startLap = span > 0 ? Math.floor((ownFrom - first.time) / span) : 0
  const endLap = span > 0 ? Math.floor((ownTo - first.time) / span) : 0
  const all: SequenceKey[] = []
  /** The laps `from` to `to` of a cycling extrapolation (`mode`), laid after the keys so far. */
  const addLaps = (mode: Extrapolation, from: number, to: number) => {
    if (isCycling(mode))
      for (let lap = from; lap <= to; lap += 1) all.push(...lapOf(keys, lap, mode))
  }
  addLaps(pre, Math.max(startLap, Math.min(endLap, -1) - MAX_LAPS + 1), Math.min(endLap, -1))
  all.push(...keys)
  const afterFrom = Math.max(startLap, 1)
  addLaps(post, afterFrom, Math.min(endLap, afterFrom + MAX_LAPS - 1))
  // A segment the engine plays linear has the chord at both its ends, whatever its next key holds.
  for (let at = 0; at + 1 < all.length; at += 1) {
    const from = all[at]
    const to = all[at + 1]
    if (!from || !to || to.time === from.time || segmentKind(from, to) !== 'linear') continue
    const chord = slope(from, to)
    all[at] = { ...from, leave: chord }
    all[at + 1] = { ...to, arrive: chord }
  }

  const inside = all.filter(key => key.time >= ownFrom && key.time <= ownTo)
  const placed = inside.map(key => cutKey(key, window.shift, scale))
  /** Where the last key placed so far stands on the key's own clock. */
  const latest = inside[inside.length - 1]?.time ?? ownFrom
  /** The authored segment around `time`: the key at or before it and the one after. */
  const around = (time: Us) => {
    const at = lastAtOrBefore(all.length, index => all[index]?.time ?? 0, time)
    const from = all[at]
    const to = all[at + 1]
    return from && to && from.time <= time && time < to.time ? { from, to } : null
  }
  /** The handles of the piece of a weighted segment that `start` to `end` cuts, none otherwise. */
  const pieceOf = (start: Us, end: Us) => {
    const segment = around(start)
    if (!segment || !isWeighted(segment.from, segment.to)) return null
    return weightedPiece(segment.from, segment.to, start, Math.min(end, segment.to.time))
  }
  /** The channel at the section's edge `time`: its value and slope, none where it gives none. */
  const edge = (time: Us): CurveKey | null => {
    const own = time - window.shift
    const read = readAt(keys, own, channel)
    if (!read) return null
    // The exact slope of the curve the engine plays there, scaled as the values are.
    const rise = read.slope * scale
    const segment = around(own)
    return {
      time: usToSeconds(time),
      value: read.value * scale,
      // Inside a constant segment the channel holds, and so does the edge.
      interpolation:
        segment && segmentKind(segment.from, segment.to) === 'constant' ? 'constant' : 'cubic',
      // One slope, the engine reading a user key's as both its own.
      tangentMode: 'user',
      arriveTangent: rise,
      leaveTangent: rise,
    }
  }
  /**
   * Keys the section's `head` or `tail` edge where the keys placed do not already stand on it. A
   * weighted piece gives the edge and the key next to it the handles that cut it; otherwise, where
   * the channel goes on held or in a line past its last (or before its first) key, that key's
   * tangent toward the edge is the edge's slope.
   */
  const addEdge = (end: 'head' | 'tail') => {
    const head = end === 'head'
    const time = head ? window.from : window.to
    const next = head ? placed[0] : placed[placed.length - 1]
    if (next && (head ? next.time <= usToSeconds(time) : next.time >= usToSeconds(time))) return
    const edged = edge(time)
    if (!edged) return
    const piece = head ? pieceOf(ownFrom, ownTo) : pieceOf(latest, ownTo)
    if (piece) {
      const onEdge: HandleSide = head ? 'leave' : 'arrive'
      const onKey: HandleSide = head ? 'arrive' : 'leave'
      withHandle(edged, onEdge, scaledHandle(piece[onEdge], scale))
      // The key the piece ends at, if the section holds it, takes the piece's other handle.
      if (next) withHandle(next, onKey, scaledHandle(piece[onKey], scale))
    } else if (
      next &&
      !isCycling(head ? pre : post) &&
      (head ? ownFrom < first.time : ownTo > last.time)
    ) {
      if (head) next.arriveTangent = edged.leaveTangent
      else next.leaveTangent = edged.arriveTangent
    }
    if (head) placed.unshift(edged)
    else placed.push(edged)
  }
  addEdge('head')
  addEdge('tail')
  return placed
}

/**
 * One channel as a curve; undefined for one with no key, which leaves the actor its own value.
 * Inside a layer it is cut to the section and writes nothing outside it (`cutKeys`).
 */
function curveOf(
  channel: SequenceChannel | undefined,
  window: Window,
  scale: number = 1,
): CurveSpec | undefined {
  // The same keys, one per instant, tangents settled: what the Curves panel draws. A cut section
  // sends them given, linear keys' too.
  if (!channel) return undefined
  const keys = settledKeys(channel.keys, window.cut)
  if (keys.length === 0) return undefined
  if (window.cut)
    return {
      keys: cutKeys(channel, keys, window, scale),
      preInfinity: 'none',
      postInfinity: 'none',
    }
  return {
    keys: keys.map(key => keyOf(key, scale)),
    ...defined({ preInfinity: channel.preInfinity, postInfinity: channel.postInfinity }),
  }
}

/** A held channel's keys as the engine's steps, each value read by `read`: a key it reads as
 *  nothing (an option past the track's list) is left out. */
function stepsOf<T>(
  channel: SequenceChannel | undefined,
  window: Window,
  read: (value: number) => T | undefined,
): StepSpec<T> | undefined {
  const curve = curveOf(channel, window)
  if (!curve) return undefined
  const { keys, preInfinity, postInfinity } = curve
  return {
    keys: keys.flatMap(key => {
      const value = read(key.value)
      return value === undefined ? [] : [{ time: key.time, value }]
    }),
    ...defined({ preInfinity, postInfinity }),
  }
}

/** A particle effect's `active` as the boolean field a bool track writes. */
function activeOf(object: Object3D): { active: boolean } | null {
  const effect = effectAt(object)
  if (!effect) return null
  return {
    get active() {
      return effect.active
    },
    set active(on: boolean) {
      if (on) effect.activate()
      else effect.deactivate()
    },
  }
}

/** The rgb curves of a colour field, as the document keys them. */
const colourChannels = (track: SequenceTrack, window: Window) => {
  const [r, g, b] = track.channels.map(channel => curveOf(channel, window))
  return defined({ r, g, b })
}

/**
 * The tracks a field track makes on the engine objects that hold its field (`fieldHolders`) — one
 * per material of a mesh that wears several, each on the material its slot holds as it plays. An
 * object whose field is gone, or holds another type (another kind of light or material, an actor
 * of another kind, a newer engine), takes none: the others play.
 */
function fieldTracks(
  track: FieldTrack,
  holders: readonly (() => object | null)[],
  window: Window,
  completion: Completion,
): EngineTrack[] {
  const { field, type } = track
  const holding = holders.flatMap(holder => {
    const owner = holder()
    return owner ? [{ holder, owner }] : []
  })
  if (type === 'color' || type === 'linearColor') {
    const channels = colourChannels(track, window)
    return holding.map(({ holder }) => ({
      kind: 'color',
      target: heldColour(() => {
        const owner = holder()
        // `as`: a holder gives an object only while its field holds a colour (`fieldHolders`).
        return owner ? (Reflect.get(owner, field) as Colour) : null
      }, type === 'color'),
      property: 'color',
      channels,
      completion,
    }))
  }
  if (type === 'bool') {
    const channel = stepsOf(track.channels[0], window, isOn)
    if (!channel) return []
    return holding.map(({ holder, owner }) => ({
      kind: 'bool',
      target: heldField<boolean>(holder, owner, field, value => value),
      property: 'value',
      channel,
      completion,
    }))
  }
  if (type === 'enum') {
    // The track's own list: a key holds a rank in it, whatever order the engine lists them in now.
    const values = track.options ?? []
    const channel = stepsOf(track.channels[0], window, rank => values[Math.round(rank)])
    if (!channel || channel.keys.length === 0) return []
    return holding.map(({ holder, owner }) => ({
      kind: 'enum',
      // An option the engine no longer lists (`droppedOptions`) is refused by its check at once,
      // whatever the object: refused once, the key holding it sets nothing, asked no more.
      target: heldField<string>(holder, owner, field, value => value, new Set()),
      property: 'value',
      values,
      channel,
      completion,
    }))
  }
  const channel = curveOf(track.channels[0], window)
  if (!channel) return []
  const hold = numberHold(track)
  return holding.map(({ holder, owner }) => ({
    kind: 'number',
    target: heldField(holder, owner, field, hold),
    property: 'value',
    channel,
    completion,
  }))
}

/**
 * The track a field of a camera's look makes on the record the camera takes (`lookOwner`): a number
 * track whatever the field holds — a flag's and an option's keys hold from one to the next, as its
 * curve's constant keys do —, so that a field the look leaves to the world reads as no value.
 */
function lookTracks(
  track: FieldTrack,
  camera: Camera | null,
  window: Window,
  completion: Completion,
): EngineTrack[] {
  const target = camera && lookOwner(camera, track)
  const channel = curveOf(track.channels[0], window)
  return target && channel
    ? [{ kind: 'number', target, property: 'value', channel, completion }]
    : []
}

/** The tracks one binding's track makes on its object. */
function tracksOf(
  track: SequenceTrack,
  bound: BoundActor,
  window: Window,
  camera: Camera | null,
  completion: Completion,
  host: SpecHost,
): EngineTrack[] {
  const { actor, object } = bound
  if (!hasKeys(track)) return []
  const c = track.channels
  switch (track.property) {
    case 'transform': {
      const axes = (at: number) => {
        const [x, y, z] = [0, 1, 2].map(index => curveOf(c[at + index], window))
        return defined({ x, y, z })
      }
      return [
        {
          kind: 'transform',
          target: object,
          position: axes(0),
          rotation: axes(3),
          scale: axes(6),
          completion,
        },
      ]
    }
    case 'visible': {
      const channel = stepsOf(c[0], window, isOn)
      return channel
        ? [{ kind: 'bool', target: object, property: 'visible', channel, completion }]
        : []
    }
    case 'field': {
      if (track.target === 'post') return lookTracks(track, camera, window, completion)
      const holders = fieldHolders(track, actor, object, camera)
      // A slot the engine cannot bind now takes no track; the file a mesh is to wear may hold it.
      if (track.target === 'material' && holders.some(holder => !holder()))
        host.awaitMaterial?.(object)
      return fieldTracks(track, holders, window, completion)
    }
    case 'active': {
      const target = activeOf(object)
      const channel = stepsOf(c[0], window, isOn)
      return target && channel
        ? [{ kind: 'bool', target, property: 'active', channel, completion }]
        : []
    }
    // Its spawnable's, with its sections and its other holders' (`spawnedSteps`).
    case 'spawned':
      return []
    // A rig's mount moves — along a rail, with a crane's arm —, carrying what hangs on it.
    case 'mountPosition':
    case 'armLength':
    case 'armPitch':
    case 'armYaw': {
      const target = rigTarget(object, track.property)
      const channel = curveOf(c[0], window)
      return target && channel
        ? [{ kind: 'number', target, property: 'value', channel, completion }]
        : []
    }
  }
}

/** How often a weight is sampled where an ease and a weight curve are baked together. */
const WEIGHT_STEP: Us = SECOND / 30

/**
 * A section's ease where the window cuts it. The engine eases a section from its (cut) start, from
 * weight 0, linearly, and its weight curve multiplies that: so what the cut leaves of an ease
 * would start over from 0 at the cut edge. The part of an ease already over is dropped; the part
 * still to come — the uncut section weighed this much at the edge — is baked into the weight
 * curve instead, the ease sent 0 on that side. Exact against a plain section (the ramp is a few
 * straight keys); against a weight curve of its own, the product is sampled thirty times a second.
 */
function easedWeight(section: SequenceAnimSection, window: Window, placed: { start: Us; end: Us }) {
  const start = section.start + window.shift
  const end = start + section.duration
  const cutStart = placed.start - start
  const cutEnd = end - placed.end
  const bakesIn = cutStart > 0 && cutStart < section.fadeIn
  const bakesOut = cutEnd > 0 && cutEnd < section.fadeOut
  const easeIn = bakesIn ? 0 : Math.max(0, section.fadeIn - cutStart)
  const easeOut = bakesOut ? 0 : Math.max(0, section.fadeOut - cutEnd)
  const base = section.weight && movedChannel(section.weight, window.shift)
  if (!bakesIn && !bakesOut) return { easeIn, easeOut, weight: curveOf(base, ROOT), cutStart }
  const own = base && settledKeys(base.keys)
  /** What the uncut section weighs at `time` of the ease(s) baked, times its own curve. */
  const weighed = (time: Us): number => {
    const rising = bakesIn ? clamp((time - start) / section.fadeIn, 0, 1) : 1
    const falling = bakesOut
      ? 1 - clamp((time - (end - section.fadeOut)) / section.fadeOut, 0, 1)
      : 1
    const curve = base && own ? (readAt(own, time, base)?.value ?? 1) : 1
    return rising * falling * curve
  }
  // The ramps' corners, and with a curve of its own every step between.
  const times = new Set<Us>([placed.start, placed.end])
  if (bakesIn) times.add(start + section.fadeIn)
  if (bakesOut) times.add(end - section.fadeOut)
  if (base) {
    // A long section is sampled more coarsely: two thousand keys at most.
    const step = Math.max(WEIGHT_STEP, (placed.end - placed.start) / 2000)
    for (let at = placed.start; at < placed.end; at += step) times.add(Math.round(at))
  }
  const keys: CurveKey[] = [...times]
    .filter(time => time >= placed.start && time <= placed.end)
    .sort((one, other) => one - other)
    .map(time => ({ time: usToSeconds(time), value: weighed(time), interpolation: 'linear' }))
  const weight: CurveSpec = { keys, preInfinity: 'constant', postInfinity: 'constant' }
  return { easeIn, easeOut, weight, cutStart }
}

/** One lane's sections cut to a window, as engine animation sections of the model's clips. */
async function laneSections(
  lane: SequenceAnimLane,
  clips: (name: string) => Promise<Clip | null>,
  window: Window,
): Promise<AnimationSection[]> {
  // Read side by side, laid in order.
  const read = await Promise.all(lane.sections.map(section => clips(section.clip)))
  const made: AnimationSection[] = []
  lane.sections.forEach((section, at) => {
    const clip = read[at]
    const placed = clip && place(window, section.start, section.start + section.duration)
    if (!clip || !placed) return
    const { easeIn, easeOut, weight, cutStart } = easedWeight(section, window, placed)
    // The part of the clip a cut-off start skips, at the section's speed, is the first lap's.
    const skipped = (cutStart / SECOND) * section.playRate
    made.push({
      clip,
      start: usToSeconds(placed.start),
      end: usToSeconds(placed.end),
      startOffset: usToSeconds(section.offset),
      endOffset: usToSeconds(section.endOffset ?? 0),
      firstLoopStartOffset: usToSeconds(section.firstLoopStartOffset ?? 0) + skipped,
      playRate: section.playRate,
      reverse: section.reverse === true,
      loop: section.loop,
      easeIn: usToSeconds(easeIn),
      easeOut: usToSeconds(easeOut),
      ...defined({ weight }),
    })
  })
  return made
}

/**
 * The sequence as the engine plays it. Async because a model's clips are read on demand; the
 * tracks a sequence cannot play (an actor not in the scene, a model not there or still loading)
 * are left out, and never keep the others from playing.
 */
export async function specOf(composed: ComposedSequence, host: SpecHost): Promise<SequenceSpec> {
  const tracks: EngineTrack[] = []
  const shots: EasedShot[] = []
  /** Each model's clip reads, by actor then clip: sections of one clip share its read. */
  const reads = new Map<string, Map<string, Promise<Clip | null>>>()
  const clipsOf = (actorId: string, model: ModelTracks) => {
    const held = reads.get(actorId) ?? new Map<string, Promise<Clip | null>>()
    reads.set(actorId, held)
    return (name: string) => {
      let known = held.get(name)
      if (!known) {
        known = model.clip(name).catch(() => null)
        held.set(name, known)
      }
      return known
    }
  }

  /** Where each camera cut to stands in the world (`spawnedSpans`), read once. */
  const spans = new Map<string, [Us, Us][] | null>()
  const spansOf = (actorId: string) => {
    if (!spans.has(actorId)) spans.set(actorId, spawnedSpans(composed, actorId))
    return spans.get(actorId) ?? null
  }
  /**
   * The tracks laid so far, in their order: those made at once, and those waiting for a model's
   * clips (all read side by side, then put in place).
   */
  const laid: (EngineTrack[] | Promise<EngineTrack[]>)[] = []
  /** Each sequence's tracks, in the order they write: the one that wins last. */
  for (const { sequence, shift, from, to, nested } of composed.passes) {
    const window: Window = { shift, from, to, cut: nested }
    for (const binding of sequence.bindings) {
      const bound = host.bound(binding.actorId)
      if (!bound) continue
      // Its lens and its look are keyed through the engine camera: made only for a field of them
      // that is keyed.
      const lens = binding.tracks.some(
        track =>
          track.property === 'field' && (track.target === 'camera' || track.target === 'post'),
      )
      const camera = lens ? host.camera(binding.actorId) : null
      for (const track of binding.tracks) {
        // Its own first, which its holders then find at its slot (`fieldHolders`).
        if (track.property === 'field' && track.target === 'material' && hasKeys(track))
          host.ownMaterial?.(bound.object, track.field)
        const completion = completionOf(host, track.completion, 'keep')
        laid.push(tracksOf(track, bound, window, camera, completion, host))
      }
      const animation = binding.animation
      const model = animation ? host.model(binding.actorId) : null
      if (animation && model) {
        const completion = completionOf(host, animation.completion, 'restore')
        const clips = clipsOf(binding.actorId, model)
        laid.push(
          Promise.all(animation.lanes.map(lane => laneSections(lane, clips, window))).then(lanes =>
            lanes
              .filter(sections => sections.length > 0)
              .map((sections): EngineTrack => ({
                kind: 'animation',
                mixer: model.mixer,
                sections,
                completion,
              })),
          ),
        )
      }
    }
    // Later in the list wins: the shots of the sequences in the order they write, and of two cuts
    // of one sequence the one that starts last (`cutAt`).
    for (const cut of [...sequence.cuts].sort((a, b) => a.start - b.start)) {
      const camera = host.camera(cut.cameraId)
      const placed = place(window, cut.start, cut.start + cut.duration)
      if (!camera || !placed) continue
      for (const piece of inWorld(placed, spansOf(cut.cameraId)))
        shots.push(easedShot(cut, window.shift, piece, camera))
    }
  }
  tracks.push(...(await Promise.all(laid)).flat())
  for (const actor of composed.spawns) {
    const target = host.bound(actor.id)?.presence
    const channel = target ? spawnedSteps(composed, actor.id) : null
    if (target && channel)
      tracks.push({
        kind: 'bool',
        target,
        property: 'spawned',
        channel,
        completion: completionOf(host, undefined, 'keep'),
      })
  }

  if (host.view && shots.length > 0) {
    const sections = outerShots(shots).sort((a, b) => a.start - b.start)
    tracks.push({ kind: 'cameraCut', view: host.view, sections })
    if (sections.some(shot => shot.easeIn > 0 || shot.easeOut > 0)) host.eased?.(sections)
  }

  // Events and sounds come composed already: moved onto the outer clock, cut to their sections.
  tracks.push(...eventTracks(composed.events))
  const sounds = composed.audio.flatMap(sound => {
    const voice = host.voice(sound)
    return voice ? [soundSection(sound, voice)] : []
  })
  if (sounds.length > 0) tracks.push({ kind: 'audio', sections: sounds })

  return rangeOf(composed.sequence, host.playback ?? ONCE, tracks)
}

/**
 * What a track leaves at the end: the preview gives everything back; the game does what the track
 * says, `fallback` when it says nothing.
 */
const completionOf = (
  host: SpecHost,
  own: Completion | undefined,
  fallback: Completion,
): Completion => (host.completion === 'restore' ? 'restore' : (own ?? fallback))

/**
 * The pieces of a shot `placed` on the outer clock while its camera stands in the world (`spans`;
 * null, always): out of it, as the reference's cut on a camera not spawned, the game's view shows
 * meanwhile, and the shot comes back on the camera as it returns.
 */
function inWorld(placed: { start: Us; end: Us }, spans: [Us, Us][] | null) {
  if (!spans) return [placed]
  return spans.flatMap(
    ([from, to]) => place({ shift: 0, from, to, cut: true }, placed.start, placed.end) ?? [],
  )
}

/**
 * A cut as the cut track plays it where `placed` puts it on the outer clock: an edge the window
 * cut off eases no more — the head never passes where its ease begins, nor where its camera comes
 * into the world or leaves it.
 */
function easedShot(
  cut: CameraCut,
  shift: Us,
  placed: { start: Us; end: Us },
  camera: Camera,
): EasedShot {
  const whole = (at: Us, own: Us) => at === own + shift
  return {
    start: usToSeconds(placed.start),
    end: usToSeconds(placed.end),
    camera,
    easeIn: whole(placed.start, cut.start) ? usToSeconds(cut.easeIn ?? 0) : 0,
    easeOut: whole(placed.end, cut.start + cut.duration) ? usToSeconds(cut.easeOut ?? 0) : 0,
    blend: cut.blend ?? DEFAULT_CUT_BLEND,
  }
}

/**
 * The shots with each one's time taken where a later one lies: the engine keeps the shot already
 * on air, so overlapping ones are cut here instead, the later in `shots` winning. A piece cut at
 * an edge eases no more there.
 */
function outerShots(shots: readonly EasedShot[]): EasedShot[] {
  const taken: [number, number][] = []
  const cut: EasedShot[] = []
  for (const shot of [...shots].reverse()) {
    let pieces: [number, number][] = [[shot.start, shot.end]]
    for (const [from, to] of taken) {
      const left: [number, number][] = []
      for (const [start, end] of pieces) {
        if (end <= from || start >= to) left.push([start, end])
        else {
          if (start < from) left.push([start, from])
          if (end > to) left.push([to, end])
        }
      }
      pieces = left
    }
    for (const [start, end] of pieces)
      cut.push({
        ...shot,
        start,
        end,
        easeIn: start === shot.start ? shot.easeIn : 0,
        easeOut: end === shot.end ? shot.easeOut : 0,
      })
    taken.push([shot.start, shot.end])
  }
  return cut
}

/** Each `then` an event key carries as its payload (`eventTracks`). */
const thenKeys = new WeakSet<object>()

/**
 * Whether an event key the engine tells is what its event does then: its payload a `then` that
 * `eventTracks` put there; else an event of the bus, its payload the scripts'.
 */
export const isThenKey = (payload: unknown): payload is EventThen =>
  typeof payload === 'object' && payload !== null && thenKeys.has(payload)

/**
 * The events as engine event tracks: one for each way of firing, a key told once as the head
 * passes it, an event with an `until` a repeater told at every frame of its span. What an event
 * does then (`then`) is a key of its own just after its message, at its time — a repeater's
 * start —, carrying the `then` itself as its payload: the game's player knows it by it
 * (`isThenKey`) and puts nothing of it on the bus; the preview hears no event.
 */
function eventTracks(events: readonly SequenceEvent[]): EngineTrack[] {
  type Way = { fwd: boolean; back: boolean; events: SequenceEvent[] }
  const ways: Way[] = []
  for (const event of events) {
    const fwd = event.fireForwards !== false
    const back = event.fireBackwards !== false
    const way = ways.find(one => one.fwd === fwd && one.back === back)
    if (way) way.events.push(event)
    else ways.push({ fwd, back, events: [event] })
  }
  return ways.map(({ fwd, back, events: group }): EngineTrack => ({
    kind: 'event',
    fireForwards: fwd,
    fireBackwards: back,
    keys: group.flatMap(event => {
      const time = usToSeconds(event.at)
      const told =
        event.until === undefined
          ? [{ time, name: event.name, payload: event.payload ?? null }]
          : []
      if (!event.then) return told
      thenKeys.add(event.then)
      return [...told, { time, name: event.name, payload: event.then }]
    }),
    repeaters: group.flatMap(event =>
      event.until === undefined
        ? []
        : [
            {
              start: usToSeconds(event.at),
              end: usToSeconds(event.until),
              name: event.name,
              payload: event.payload ?? null,
            },
          ],
    ),
  }))
}

/** The least time between a volume curve's last key and the one that gives its volume back. */
const AFTER: Us = 1

/**
 * A sound's volume curve over the sound's own volume. The engine plays a sound at 1 where its
 * volume curve gives no value (an extrapolation of `none`), which would lose the volume: a key of
 * 1 holds the stretch before the first key, and another one, just after the last, gives the
 * volume back. Keys added around the curve must not change it, so its keys go as the Curves panel
 * draws them — the tangents of an auto key settled, given as a manual key's — and keep their
 * kind, the last key's too, which decides the kind of the segment before it.
 */
function volumeOf(sound: SequenceAudio): CurveSpec | undefined {
  const curve = sound.volumeCurve
  const keys = settledKeys(curve?.keys ?? [])
  const first = keys[0]
  const last = keys[keys.length - 1]
  if (!curve || !first || !last) return undefined
  const before = curve.preInfinity === 'none' && first.time > sound.start
  const after = curve.postInfinity === 'none' && last.time < sound.start + sound.duration
  const outside = (time: Us) => keyOf(newKey(time, 1, 'constant'), sound.volume)
  const preInfinity = before ? 'constant' : curve.preInfinity
  const postInfinity = after ? 'constant' : curve.postInfinity
  return {
    keys: [
      ...(before ? [outside(sound.start)] : []),
      ...keys.map(key => keyOf(key, sound.volume, before || after)),
      ...(after ? [outside(last.time + AFTER)] : []),
    ],
    ...defined({ preInfinity, postInfinity }),
  }
}

/** One sound of an audio track: its constant volume over its curve, its eases and its pitch. */
function soundSection(sound: SequenceAudio, voice: SequenceSoundVoice): AudioSection {
  const own = volumeOf(sound)
  const pitch = curveOf(sound.pitch, ROOT)
  return {
    start: usToSeconds(sound.start),
    end: usToSeconds(sound.start + sound.duration),
    voice,
    offset: usToSeconds(sound.offset),
    loop: sound.loop === true,
    easeIn: usToSeconds(sound.easeIn ?? 0),
    easeOut: usToSeconds(sound.easeOut ?? 0),
    volume: own ?? { keys: [], defaultValue: sound.volume },
    ...defined({ pitch }),
  }
}

/** A looping sequence goes round forever, else it plays once (the engine's `loopCount`). */
export const loopCountOf = (loop: boolean): number => (loop ? -1 : 0)

/** The document's playback range and how this play goes, over the tracks. */
function rangeOf(
  sequence: Sequence,
  playback: SequencePlayback,
  tracks: readonly EngineTrack[],
): SequenceSpec {
  return {
    start: usToSeconds(sequence.start),
    end: usToSeconds(sequence.end),
    playRate: playback.playRate,
    loopCount: loopCountOf(playback.loop),
    pauseAtEnd: playback.pauseAtEnd,
    tracks,
  }
}
