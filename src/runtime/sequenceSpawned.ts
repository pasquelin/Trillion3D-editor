import type { StepSpec } from 'trillion3d'
import { secondsToUs, usToSeconds, type Us } from '@shared/domain/time'
import { isSpawnable, type Extrapolation, type SequenceChannel } from '@/model/sequence'
import { playsAt, type ComposedSequence, type SequencePass } from './sequenceCompose'
import { isCycling, lapOf, valueAt } from './sequenceCurve'

/**
 * When a spawnable stands in the world, as the reference's Spawned track says: while its track is
 * 1, from play to stop without one — and, carried by a sub-sequence, during that section alone.
 * Carried by several (a shot nested twice), it stands while any of them holds it. Pure: the
 * engine's own bool track plays it (`sequenceSpec.ts`), `levelSequence.evaluate` reads it here.
 */

/** A pass binding the spawnable, with its Spawned channel where it keys one. */
type Holding = { pass: SequencePass; channel: SequenceChannel | null }

/** A key at 0.5 or more holds it in the world, as a bool track reads it (`sequenceSpec.ts`). */
const ON = 0.5

/** Most laps of a cycling channel read: a longer range is cut short there, as a section's is. */
const MAX_LAPS = 500

/** A channel as the engine's steps read it: each key held to the next, whatever it says. */
const held = (channel: SequenceChannel): SequenceChannel => ({
  ...channel,
  keys: channel.keys.map(key =>
    key.interpolation === 'constant' ? key : { ...key, interpolation: 'constant' },
  ),
})

/** The passes binding `actorId` as a spawnable, each with the Spawned channel it keys. */
function holdingsOf(composed: ComposedSequence, actorId: string): Holding[] {
  const found: Holding[] = []
  for (const pass of composed.passes)
    for (const binding of pass.sequence.bindings) {
      if (binding.actorId !== actorId || !isSpawnable(binding)) continue
      const channel = binding.tracks.find(track => track.property === 'spawned')?.channels[0]
      found.push({ pass, channel: channel?.keys.length ? held(channel) : null })
    }
  return found
}

/**
 * How a held channel goes on past its keys as the engine's steps read it: a cycle with offset
 * cycles, a line holds its end.
 */
const stepMode = (mode: Extrapolation | undefined): Extrapolation | undefined =>
  mode === 'cycleWithOffset' ? 'cycle' : mode === 'linear' ? 'constant' : mode

/** Whether `holding` holds the spawnable in the world at `time` of the outer clock. */
function holdsAt({ pass, channel }: Holding, time: Us): boolean {
  if (!playsAt(pass, time)) return false
  if (!channel) return true
  const edges = {
    preInfinity: stepMode(channel.preInfinity),
    postInfinity: stepMode(channel.postInfinity),
  }
  return (valueAt(channel.keys, time - pass.shift, edges) ?? 0) >= ON
}

/**
 * Whether the spawnable `actorId` stands in the world at `time`; one nothing limits always does —
 * while the one it hangs under does too, whose node takes it out with it.
 */
export function spawnedAt(composed: ComposedSequence, actorId: string, time: Us): boolean {
  // Up to the first it hangs under; a loop, which no file keeps (`hangingRefused`), read once.
  const seen = new Set<string>()
  for (
    let id: string | null | undefined = actorId;
    id && !seen.has(id);
    id = composed.spawns.find(actor => actor.id === id)?.parentId
  ) {
    seen.add(id)
    const holdings = holdingsOf(composed, id)
    if (holdings.length > 0 && !holdings.some(holding => holdsAt(holding, time))) return false
  }
  return true
}

/**
 * Where the spawnable `actorId` stands in the world over the playback range, on the outer clock:
 * the spans its own steps and those of the ones it hangs under leave it in, joined. Null where
 * nothing limits it, nor any of them: it stands from play to stop.
 */
export function spawnedSpans(composed: ComposedSequence, actorId: string): [Us, Us][] | null {
  const times = new Set<Us>()
  const seen = new Set<string>()
  for (
    let id: string | null | undefined = actorId;
    id && !seen.has(id);
    id = composed.spawns.find(actor => actor.id === id)?.parentId
  ) {
    seen.add(id)
    for (const key of spawnedSteps(composed, id)?.keys ?? []) times.add(secondsToUs(key.time))
  }
  if (times.size === 0) return null
  const { start, end } = composed.sequence
  const edges = [...new Set([start, ...times, end])]
    .filter(time => time >= start && time <= end)
    .sort((a, b) => a - b)
  const spans: [Us, Us][] = []
  for (let at = 0; at + 1 < edges.length; at++) {
    const from = edges[at] ?? start
    const to = edges[at + 1] ?? end
    // Each step holds from its edge to the next: read inside it.
    if (!spawnedAt(composed, actorId, (from + to) / 2)) continue
    const last = spans.at(-1)
    if (last && last[1] === from) last[1] = to
    else spans.push([from, to])
  }
  return spans
}

/** Where a held channel may change, on its own clock from `from` to `to`: its keys and laps. */
function keyTimes(channel: SequenceChannel, from: Us, to: Us): Us[] {
  const { keys } = channel
  const first = keys[0]
  const last = keys[keys.length - 1]
  if (!first || !last) return []
  const times = keys.map(key => key.time)
  const span = last.time - first.time
  if (span <= 0) return times
  const laps = (mode: Extrapolation | undefined, start: number, end: number) => {
    const cycling = stepMode(mode)
    if (!cycling || !isCycling(cycling)) return
    for (let lap = start; lap <= end; lap += 1)
      for (const key of lapOf(keys, lap, cycling)) times.push(key.time)
  }
  laps(channel.preInfinity, Math.max(Math.floor((from - first.time) / span), -MAX_LAPS), -1)
  laps(channel.postInfinity, 1, Math.min(Math.floor((to - first.time) / span), MAX_LAPS))
  return times
}

/**
 * The spawnable `actorId`'s steps over the playback range, on the outer clock, for the engine's
 * bool track: on where it stands in the world, off elsewhere, each change keyed. Null where
 * nothing limits it — no section nor Spawned track does —: it stands from play to stop.
 */
export function spawnedSteps(
  composed: ComposedSequence,
  actorId: string,
): StepSpec<boolean> | null {
  const holdings = holdingsOf(composed, actorId)
  if (holdings.length === 0 || holdings.some(({ pass, channel }) => !pass.nested && !channel))
    return null
  const { start, end } = composed.sequence
  const times = new Set<Us>([start])
  for (const { pass, channel } of holdings) {
    const from = Math.max(pass.from, start)
    const to = Math.min(pass.to, end)
    if (to < from) continue
    times.add(from)
    times.add(to)
    if (channel)
      for (const time of keyTimes(channel, from - pass.shift, to - pass.shift))
        times.add(time + pass.shift)
  }
  const sorted = [...times].filter(time => time >= start && time <= end).sort((a, b) => a - b)
  const keys: { time: number; value: boolean }[] = []
  let was: boolean | null = null
  sorted.forEach((time, at) => {
    const next = sorted[at + 1]
    // A step holds from its time to the next one: read inside it, past an instant a lap's join
    // stands on; the last, at the end of the range, where the head stops.
    const read = next === undefined ? time : (time + next) / 2
    const on = holdings.some(holding => holdsAt(holding, read))
    if (on !== was) keys.push({ time: usToSeconds(time), value: on })
    was = on
  })
  return { keys, preInfinity: 'constant', postInfinity: 'constant' }
}
