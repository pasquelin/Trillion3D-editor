import type { Us } from '@shared/domain/time'
import type { Actor } from '@/model/level'
import type {
  Sequence,
  SequenceAudio,
  SequenceEvent,
  SequenceSub,
  SequenceTrack,
} from '@/model/sequence'
import { movedChannel } from './sequenceCurve'
import {
  frameAt,
  type BindingFrame,
  type ChannelValues,
  type SequenceFrame,
  type TrackPick,
} from './sequenceEval'

/** Whether `track` keys anything: one with no key plays nothing. */
export const hasKeys = (track: SequenceTrack): boolean =>
  track.channels.some(channel => channel.keys.length > 0)

/**
 * A sequence with the sub-sequences it plays — the Subsequences and Shots tracks: each one
 * runs on its own clock inside its section, its tracks, camera cuts, events and sounds with the
 * outer sequence's. Where both speak, the higher bias wins (the reference's Hierarchical Bias),
 * channel by channel — at a tie the outer one: a shot keys the hero's walk, the master sequence
 * keys only its height, and both play. Pure, as the evaluation it builds on, so the preview, play
 * mode and the exported game compose it the same way.
 */

/** Another Level Sequence of the project, by path; null when there is none to play. */
export type SequenceLookup = (path: string) => Sequence | null

/** How deep sub-sequences nest before the rest is left out. */
const DEPTH = 8

type Layer = {
  sub: SequenceSub
  /** Where it plays on the outer clock: from `from`, up to `to` (not included). */
  from: Us
  to: Us
  /** Outer time minus this is the sub-sequence's own time. */
  shift: Us
  composed: ComposedSequence
}

/**
 * One sequence a composed one plays — itself, or a sub-sequence at any depth — where it plays on
 * the outer clock.
 */
export type SequencePass = {
  sequence: Sequence
  /** Outer time minus this is its own time. */
  shift: Us
  /** From `from` up to `to` (not included): its section, cut to the sections it nests in. */
  from: Us
  to: Us
  /** Its sections' biases summed down from the outer sequence, whose own is 0, as the reference's. */
  bias: number
  /** A sub-sequence's, its tracks cut to its section; the outer sequence's own plays everywhere. */
  nested: boolean
}

export type ComposedSequence = {
  sequence: Sequence
  layers: readonly Layer[]
  /**
   * Every sequence it plays in the order they write, the last speaking over the others where they
   * key one channel or both have a cut on air: the lowest bias first and, at a tie, each
   * sub-sequence before the sequence holding it and the section that starts later after.
   */
  passes: readonly SequencePass[]
  /** Its events and its sub-sequences', on its clock, in order of time. */
  events: readonly SequenceEvent[]
  /** Its sounds and its sub-sequences', on its clock, each cut to its section. */
  audio: readonly SequenceAudio[]
  /** The actors its bindings spawn and its sub-sequences' do (the spawnables). */
  spawns: readonly Actor[]
  /** Every actor some track of it plays on, its sub-sequences' included. */
  actorIds: ReadonlySet<string>
  /** The actors a Skeletal Animation track plays on, its sub-sequences' included. */
  animatedIds: ReadonlySet<string>
  /** The actors a keyed transform track moves, its sub-sequences' included. */
  movedIds: ReadonlySet<string>
  /** Whether it writes anything of the scene: an actor's tracks or a camera cut. */
  writes: boolean
}

/** A sound of a sub-sequence on the outer clock: moved by `shift`, cut to the section. */
function soundWithin(sound: SequenceAudio, layer: Omit<Layer, 'composed'>): SequenceAudio[] {
  const placed = sound.start + layer.shift
  const start = Math.max(placed, layer.from)
  const end = Math.min(placed + sound.duration, layer.to)
  if (end <= start) return []
  return [
    {
      ...sound,
      id: `${layer.sub.id}/${sound.id}`,
      start,
      duration: end - start,
      offset: sound.offset + start - placed,
      ...(sound.volumeCurve ? { volumeCurve: movedChannel(sound.volumeCurve, layer.shift) } : {}),
      ...(sound.pitch ? { pitch: movedChannel(sound.pitch, layer.shift) } : {}),
    },
  ]
}

/**
 * `sequence` with its sub-sequences read through `lookup`, nested as deep as they go. `chain` is
 * the paths already playing above it: a sequence that holds itself, at any depth, is left out
 * rather than played forever.
 */
export function composeSequence(
  sequence: Sequence,
  lookup: SequenceLookup,
  chain: readonly string[] = [],
): ComposedSequence {
  const layers: Layer[] = []
  for (const sub of sequence.subs) {
    if (chain.includes(sub.path) || chain.length >= DEPTH) continue
    const inner = lookup(sub.path)
    if (!inner) continue
    const placed = {
      sub,
      from: sub.start,
      to: sub.start + sub.duration,
      shift: sub.start - sub.offset - inner.start,
    }
    layers.push({ ...placed, composed: composeSequence(inner, lookup, [...chain, sub.path]) })
  }
  const events = [...sequence.events]
  const audio = [...sequence.audio]
  const spawns = sequence.bindings.flatMap(binding => (binding.spawn ? [binding.spawn] : []))
  const actorIds = new Set(sequence.bindings.map(binding => binding.actorId))
  const animatedIds = new Set(
    sequence.bindings.flatMap(binding => (binding.animation ? [binding.actorId] : [])),
  )
  const movedIds = new Set(
    sequence.bindings.flatMap(binding =>
      binding.tracks.some(track => track.property === 'transform' && hasKeys(track))
        ? [binding.actorId]
        : [],
    ),
  )
  let writes = actorIds.size > 0 || sequence.cuts.length > 0
  const passes: SequencePass[] = []
  for (const layer of [...layers].sort((one, other) => one.from - other.from))
    for (const pass of layer.composed.passes) {
      const from = Math.max(pass.from + layer.shift, layer.from)
      const to = Math.min(pass.to + layer.shift, layer.to)
      // A section the one holding it leaves nothing of plays nothing.
      if (to > from)
        passes.push({
          ...pass,
          shift: pass.shift + layer.shift,
          from,
          to,
          bias: pass.bias + (layer.sub.bias ?? 0),
          nested: true,
        })
    }
  passes.push({ sequence, shift: 0, from: -Infinity, to: Infinity, bias: 0, nested: false })
  // Stable: at one bias, the order above stands.
  passes.sort((one, other) => one.bias - other.bias)
  for (const layer of layers) {
    for (const event of layer.composed.events) {
      const at = event.at + layer.shift
      const until = event.until === undefined ? undefined : event.until + layer.shift
      // Where a repeater ends, or an event stands: a span that starts before the section and runs
      // into it is cut to it.
      const last = until ?? at
      if (last >= layer.from && at < layer.to)
        events.push({
          ...event,
          id: `${layer.sub.id}/${event.id}`,
          at: Math.max(at, layer.from),
          // The engine tells a repeater up to its end, inclusive; the section ends before `to`.
          ...(until === undefined ? {} : { until: Math.min(until, layer.to - 1) }),
        })
    }
    audio.push(...layer.composed.audio.flatMap(sound => soundWithin(sound, layer)))
    for (const actor of layer.composed.spawns)
      if (!spawns.some(one => one.id === actor.id)) spawns.push(actor)
    for (const id of layer.composed.actorIds) actorIds.add(id)
    for (const id of layer.composed.animatedIds) animatedIds.add(id)
    for (const id of layer.composed.movedIds) movedIds.add(id)
    writes ||= layer.composed.writes
  }
  // In order of time, as the engine's event track reads them.
  events.sort((one, other) => one.at - other.at)
  return {
    sequence,
    layers,
    passes,
    events,
    audio,
    spawns,
    actorIds,
    animatedIds,
    movedIds,
    writes,
  }
}

/** `over`, with what `under` says wherever `over` is silent — a channel with no key, an actor. */
function merged(over: SequenceFrame, under: SequenceFrame): SequenceFrame {
  const bindings = new Map<string, BindingFrame>(over.bindings.map(one => [one.actorId, one]))
  for (const below of under.bindings) {
    const above = bindings.get(below.actorId)
    if (!above) {
      bindings.set(below.actorId, below)
      continue
    }
    const values: Record<string, ChannelValues> = { ...below.values }
    for (const [key, top] of Object.entries(above.values)) {
      const bottom = below.values[key]
      values[key] = bottom ? top.map((value, at) => value ?? bottom[at]) : top
    }
    // A model's animation is one track, not channels: the outer one's, else the shot's.
    const animation = above.animation ?? below.animation
    bindings.set(below.actorId, {
      actorId: below.actorId,
      values,
      ...(animation ? { animation } : {}),
    })
  }
  return { bindings: [...bindings.values()], cut: over.cut ?? under.cut }
}

/** Whether `pass` plays at `time` of the outer clock. */
export const playsAt = (pass: SequencePass, time: Us): boolean =>
  time >= pass.from && time < pass.to

/**
 * The composed sequence read at one instant, each pass on air there over those it writes after
 * (`passes`): of two sub-sequences of one bias on air together, the one that started last speaks
 * over the other, as the later cut does (`cutAt`). With `pick`, only the tracks it picks
 * (`frameAt`).
 */
export function composedFrameAt(
  composed: ComposedSequence,
  time: Us,
  pick?: TrackPick,
): SequenceFrame {
  let frame: SequenceFrame | null = null
  for (let at = composed.passes.length - 1; at >= 0; at--) {
    const pass = composed.passes[at]
    if (!pass || !playsAt(pass, time)) continue
    const own = frameAt(pass.sequence, time - pass.shift, pick)
    frame = frame ? merged(frame, own) : own
  }
  // The outer sequence's own pass plays everywhere: a frame is always found.
  return frame ?? frameAt(composed.sequence, time, pick)
}

/** The sub-sequences `sequence` names that `lookup` cannot give yet: what the editor reads. */
export function unreadSubs(sequence: Sequence, lookup: SequenceLookup): string[] {
  const unread = new Set<string>()
  const seen = new Set<string>()
  const walk = (one: Sequence) => {
    for (const sub of one.subs) {
      if (seen.has(sub.path)) continue
      seen.add(sub.path)
      const inner = lookup(sub.path)
      if (inner) walk(inner)
      else unread.add(sub.path)
    }
  }
  walk(sequence)
  return [...unread]
}
