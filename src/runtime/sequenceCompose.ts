import type { Us } from '@shared/domain/time'
import type { Actor } from '@/model/level'
import {
  TRACK_PROPERTIES,
  type Sequence,
  type SequenceAudio,
  type SequenceEvent,
  type SequenceSub,
} from '@/model/sequence'
import { movedChannel } from './sequenceCurve'
import { frameAt, type BindingFrame, type SequenceFrame } from './sequenceEval'

/**
 * A sequence with the sub-sequences it plays — the Subsequences and Shots tracks: each one
 * runs on its own clock inside its section, its tracks, camera cuts, events and sounds with the
 * outer sequence's. Where both speak, the outer one wins, channel by channel: a shot keys the
 * hero's walk, the master sequence keys only its height, and both play. Pure, as the evaluation
 * it builds on, so the preview, play mode and the exported game compose it the same way.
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

export type ComposedSequence = {
  sequence: Sequence
  layers: readonly Layer[]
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
      binding.tracks.some(
        track =>
          track.property === 'transform' && track.channels.some(channel => channel.keys.length),
      )
        ? [binding.actorId]
        : [],
    ),
  )
  let writes = actorIds.size > 0 || sequence.cuts.length > 0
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
  return { sequence, layers, events, audio, spawns, actorIds, animatedIds, movedIds, writes }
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
    const values: BindingFrame['values'] = { ...below.values }
    for (const property of TRACK_PROPERTIES) {
      const top = above.values[property]
      const bottom = below.values[property]
      if (top) values[property] = bottom ? top.map((value, at) => value ?? bottom[at]) : top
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

/**
 * The composed sequence read at one instant. Of two sub-sequences on air together, the one that
 * started last speaks over the other, as the later cut does (`cutAt`).
 */
export function composedFrameAt(composed: ComposedSequence, time: Us): SequenceFrame {
  let frame = frameAt(composed.sequence, time)
  const live = composed.layers
    .filter(layer => time >= layer.from && time < layer.to)
    .sort((one, other) => other.from - one.from)
  for (const layer of live)
    frame = merged(frame, composedFrameAt(layer.composed, time - layer.shift))
  return frame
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
