import { SECOND, type Us } from '@shared/domain/time'
import { sameOrder } from '@shared/collections'
import { clamp, lerp } from '@shared/numeric'
import { isAutoMode } from '@/model/sequence'
import type {
  Extrapolation,
  HandleSide,
  Interpolation,
  SequenceChannel,
  SequenceKey,
} from '@/model/sequence'
import { hermite, lastAtOrBefore } from './animation/curveMath'

/**
 * One channel of a sequence as a curve, read synchronously for what the editor draws and keys: the
 * Curves panel, « Add key », `levelSequence.evaluate`. The engine's own curve (`animation.curve`)
 * answers in a promise, which a canvas painting every frame and an edit that settles its keys at
 * once cannot wait for. Playback never reads it: the engine's sequence evaluates the keys
 * (`sequenceSpec.ts`), its auto tangents computed there.
 */

/** What a channel gives outside its keys: its extrapolations (the engine's names). */
type Edges = Pick<SequenceChannel, 'preInfinity' | 'postInfinity'>

/** A channel read at one time: its value, and its slope in value per second. */
type Reading = { value: number; slope: number }

/**
 * The value at `time`, or `undefined` where the channel gives none: no key, or an extrapolation of
 * `none` — which leaves the actor its own value. Read as the engine reads a channel
 * (`curveChannel.ts` of its sequences, rule for rule): a linear key before a cubic one is a cubic
 * segment, weights on the keys that carry them, a held end or the line of its slope past the keys,
 * or the keys again a lap away (`edges`, the channel itself; absent, it holds its end values).
 */
export function valueAt(
  keys: readonly SequenceKey[],
  time: Us,
  edges: Edges = {},
): number | undefined {
  return readAt(keys, time, edges)?.value
}

/**
 * The channel at `time`: its value, and its slope in value per second, exact (the derivative of
 * the segment the engine plays there, zero on a held stretch, the line's past the keys; on a key,
 * the slope leaving it). Undefined where the channel gives no value.
 */
export function readAt(
  keys: readonly SequenceKey[],
  time: Us,
  edges: Edges = {},
): Reading | undefined {
  const first = keys[0]
  const last = keys[keys.length - 1]
  if (!first || !last) return undefined
  if (first === last) return { value: first.value, slope: 0 }
  if (time >= first.time && time <= last.time) return within(keys, time, false)
  const before = time < first.time
  const mode = (before ? edges.preInfinity : edges.postInfinity) ?? 'constant'
  if (mode === 'none') return undefined
  if (mode === 'linear' || mode === 'constant')
    return extended(
      before ? first : last,
      before ? keys[1] : keys[keys.length - 2],
      mode,
      before,
      time,
    )
  // The keys again a lap away: whole laps of their span taken off (added before the first key).
  const span = last.time - first.time
  let at = time
  let lap = 0
  if (span === 0) at = last.time
  else if (before) {
    const laps = Math.floor((last.time - time) / span)
    lap = -laps
    at = time + span * laps
  } else {
    lap = Math.floor((time - first.time) / span)
    at = time - span * lap
  }
  const mirror = mode === 'oscillate' && Math.abs(lap) % 2 === 1
  if (mirror) at = first.time + (last.time - at)
  at = clamp(at, first.time, last.time)
  const offset = mode === 'cycleWithOffset' ? (last.value - first.value) * lap : 0
  const read = within(keys, at, mirror)
  // Run backwards, a curve's slope turns about.
  return { value: read.value + offset, slope: mirror ? -read.slope : read.slope }
}

/** Inside the keys' span: the segment holding `time`; `mirror` on an oscillation's way back. */
function within(keys: readonly SequenceKey[], time: Us, mirror: boolean): Reading {
  const low = lastAtOrBefore(keys.length, at => keys[at]?.time ?? 0, time)
  const from = keys[low]
  const to = keys[low + 1]
  // `time` lies inside the keys, which `readAt` checked are there; the guard serves the types.
  if (!from) return { value: 0, slope: 0 }
  return to ? segmentAt(from, to, time, mirror) : { value: from.value, slope: from.leave }
}

/** Past the first or last key (`end`, `toward` its neighbour): the held end, or its line. */
function extended(
  end: SequenceKey,
  toward: SequenceKey | undefined,
  mode: 'linear' | 'constant',
  before: boolean,
  time: Us,
): Reading {
  let rise = 0
  if (mode === 'linear' && end.interpolation === 'cubic') rise = before ? end.arrive : end.leave
  else if (mode === 'linear' && end.interpolation === 'linear' && toward) {
    // Toward the neighbour, which lies behind the last key: the length is signed, as the engine's.
    const length = (toward.time - end.time) / SECOND
    rise = length === 0 ? 0 : (toward.value - end.value) / length
  }
  return {
    value: rise === 0 ? end.value : (rise * (time - end.time)) / SECOND + end.value,
    slope: rise,
  }
}

/** Whether the engine works a key's tangents out: a cubic key in auto or smart auto mode. */
export const computes = (key: SequenceKey): boolean =>
  key.interpolation === 'cubic' && isAutoMode(key.tangentMode)

/**
 * How the engine plays the segment from `from` to `to`: the key's own interpolation, except that a
 * linear key before a cubic one is a cubic segment.
 */
export const segmentKind = (from: SequenceKey, to: SequenceKey | undefined): Interpolation =>
  from.interpolation === 'linear' && to?.interpolation === 'cubic' ? 'cubic' : from.interpolation

/**
 * Whether a key keeps the weights it was given: the engine zeroes those of a linear key and of a
 * key that computes its tangents, and keeps the rest — a constant key's among them, its arriving
 * weight shaping the cubic segment into it.
 */
export const keepsWeights = (key: SequenceKey): boolean =>
  key.interpolation !== 'linear' && !computes(key)

/** The key with the weights the engine would zero taken off it, the rest as it is. */
export const keptWeights = (key: SequenceKey): SequenceKey =>
  keepsWeights(key)
    ? key
    : { ...key, weightMode: undefined, arriveWeight: undefined, leaveWeight: undefined }

const weighs = (key: SequenceKey, side: HandleSide) =>
  keepsWeights(key) && (key.weightMode === 'both' || key.weightMode === side)

/** Whether a cubic segment (`kind`, as `segmentKind` says) has a handle that carries a weight. */
export const isWeighted = (
  from: SequenceKey,
  to: SequenceKey,
  kind: Interpolation = segmentKind(from, to),
): boolean => kind === 'cubic' && (weighs(from, 'leave') || weighs(to, 'arrive'))

/**
 * The length of the handle a tangent of slope `tangent` has by default across the segment from
 * `from` to `to`: a third of its line across it, in seconds and values.
 */
export function defaultHandle(from: SequenceKey, to: SequenceKey, tangent: number): number {
  const span = (to.time - from.time) / SECOND
  return Math.hypot(span, tangent * span) / 3
}

/** The default length of the handle on `side` of the key at `at` (`key`, or the one shown in its
 *  place), at that side's slope `tangent`, across its segment; none at an end of the curve. */
export function sideHandle(
  keys: readonly SequenceKey[],
  at: number,
  side: HandleSide,
  tangent: number,
  key: SequenceKey | undefined = keys[at],
): number | undefined {
  const [from, to] = side === 'arrive' ? [keys[at - 1], key] : [key, keys[at + 1]]
  return from && to ? defaultHandle(from, to, tangent) : undefined
}

/** The tangents the engine reads at the two ends of a segment: a linear key's is its chord. */
function tangentsOf(from: SequenceKey, to: SequenceKey) {
  const chord = slope(from, to)
  return {
    leave: from.interpolation === 'linear' ? chord : from.leave,
    arrive: to.interpolation === 'linear' ? chord : to.arrive,
  }
}

function segmentAt(from: SequenceKey, to: SequenceKey, time: Us, mirror: boolean): Reading {
  if (to.time === from.time) return { value: from.value, slope: 0 }
  const kind = segmentKind(from, to)
  if (kind === 'constant') return { value: mirror ? to.value : from.value, slope: 0 }
  const share = (time - from.time) / (to.time - from.time)
  const span = (to.time - from.time) / SECOND
  if (kind === 'linear')
    return {
      value: from.value + (to.value - from.value) * share,
      slope: (to.value - from.value) / span,
    }
  if (isWeighted(from, to, kind)) return weightedAt(from, to, time)
  const { leave, arrive } = tangentsOf(from, to)
  // The Hermite curve, and its derivative with respect to the share, over the segment's length.
  const s2 = share * share
  const derivative =
    ((6 * s2 - 6 * share) * from.value +
      (3 * s2 - 4 * share + 1) * span * leave +
      (6 * share - 6 * s2) * to.value +
      (3 * s2 - 2 * share) * span * arrive) /
    span
  return { value: hermite(share, from.value, leave, to.value, arrive, span), slope: derivative }
}

/** The four coordinates of a cubic bezier's control points along one axis. */
type Quad = [number, number, number, number]

/** One bezier coordinate at parameter `at`. */
const bezier = (at: number, [a, b, c, d]: Quad): number => {
  const one = 1 - at
  return one ** 3 * a + 3 * one * one * at * b + 3 * one * at * at * c + at ** 3 * d
}

/** The derivative of one bezier coordinate with respect to its parameter. */
const bezierSlope = (at: number, [a, b, c, d]: Quad): number => {
  const one = 1 - at
  return 3 * (one * one * (b - a) + 2 * one * at * (c - b) + at * at * (d - c))
}

/**
 * The control points of a weighted segment in the plane of seconds (from its start) and values, as
 * the engine places them: each handle at its tangent's angle, a weighted one as long as its weight
 * (0 when none is given), the other the default length (`defaultHandle`); two handles that cross
 * in time are drawn back along their lines in proportion.
 */
function buildControlPoints(from: SequenceKey, to: SequenceKey) {
  const { leave, arrive } = tangentsOf(from, to)
  const span = (to.time - from.time) / SECOND
  const lengthOf = (weight: number | undefined, weighed: boolean, tangent: number) =>
    weighed ? (weight ?? 0) : defaultHandle(from, to, tangent)
  let x1 = lengthOf(from.leaveWeight, weighs(from, 'leave'), leave) / Math.hypot(1, leave)
  let x2 = span - lengthOf(to.arriveWeight, weighs(to, 'arrive'), arrive) / Math.hypot(1, arrive)
  if (x2 < x1) {
    const overlap = x1 - x2
    const first = x1
    const second = span - x2
    x1 -= overlap * (first / (first + second))
    x2 += overlap * (second / (first + second))
  }
  const x: Quad = [0, x1, x2, span]
  const y: Quad = [from.value, from.value + x1 * leave, to.value - (span - x2) * arrive, to.value]
  return { span, x, y }
}

/** The control points of the segments read lately, by the key each starts at and ends at. */
const lately = new WeakMap<SequenceKey, { to: SequenceKey; points: ControlPoints }>()
type ControlPoints = ReturnType<typeof buildControlPoints>

/**
 * `buildControlPoints`, kept: keys are never changed in place, so a segment between the same two
 * key objects has the same points, and a curve drawn at every pixel builds them once.
 */
function controlPoints(from: SequenceKey, to: SequenceKey): ControlPoints {
  const known = lately.get(from)
  if (known?.to === to) return known.points
  const points = buildControlPoints(from, to)
  lately.set(from, { to, points })
  return points
}

/** The parameter at which a weighted segment's time is `target` seconds from its start. */
function parameterAt(x: Quad, target: number): number {
  let low = 0
  let high = 1
  for (let pass = 0; pass < 40; pass += 1) {
    const middle = (low + high) / 2
    if (bezier(middle, x) < target) low = middle
    else high = middle
  }
  return (low + high) / 2
}

/** A weighted segment read where its time is `time`: its value, and its slope there. */
function weightedAt(from: SequenceKey, to: SequenceKey, time: Us): Reading {
  const { leave, arrive } = tangentsOf(from, to)
  // On a key itself the curve is the key's value, as the engine's root at share 0 and 1 gives.
  if (time <= from.time) return { value: from.value, slope: leave }
  if (time >= to.time) return { value: to.value, slope: arrive }
  const { x, y } = controlPoints(from, to)
  const at = parameterAt(x, (time - from.time) / SECOND)
  const across = bezierSlope(at, x)
  const up = bezierSlope(at, y)
  return { value: bezier(at, y), slope: across === 0 ? 0 : up / across }
}

/** A handle as the engine takes it: its tangent's slope, and its length in seconds and values. */
export type Handle = { slope: number; weight: number }

/** A point of the plane of seconds and values, and a cubic bezier's four of them. */
type Point = [number, number]
type Curve = [Point, Point, Point, Point]

const mix = (one: Point, other: Point, by: number): Point => [
  lerp(one[0], other[0], by),
  lerp(one[1], other[1], by),
]

/** `curve` split at parameter `by` (de Casteljau): the piece before it, and the piece after. */
function split([p0, p1, p2, p3]: Curve, by: number): [Curve, Curve] {
  const a = mix(p0, p1, by)
  const b = mix(p1, p2, by)
  const c = mix(p2, p3, by)
  const d = mix(a, b, by)
  const e = mix(b, c, by)
  const middle = mix(d, e, by)
  return [
    [p0, a, d, middle],
    [middle, e, c, p3],
  ]
}

/**
 * The part of a weighted segment between `start` and `end` (inside it) as a segment of its own,
 * split exactly (de Casteljau in the plane of seconds and values): the handle it leaves `start`
 * on and the one it arrives at `end` on. A cut section's edges, and the keys next to them, take
 * these, so the piece is the segment's own curve.
 */
export function weightedPiece(
  from: SequenceKey,
  to: SequenceKey,
  start: Us,
  end: Us,
): { leave: Handle; arrive: Handle } {
  const { x, y, span } = controlPoints(from, to)
  const at = (time: Us) => parameterAt(x, clamp((time - from.time) / SECOND, 0, span))
  const first = at(start)
  const last = at(end)
  const curve: Curve = [
    [x[0], y[0]],
    [x[1], y[1]],
    [x[2], y[2]],
    [x[3], y[3]],
  ]
  const [, rest] = split(curve, first)
  // The end parameter, seen from the piece that starts at `first`.
  const [piece] = split(rest, first >= 1 ? 1 : (last - first) / (1 - first))
  const handle = (one: Point, other: Point): Handle => {
    const across = other[0] - one[0]
    const up = other[1] - one[1]
    return { slope: across === 0 ? 0 : up / across, weight: Math.hypot(across, up) }
  }
  return { leave: handle(piece[0], piece[1]), arrive: handle(piece[2], piece[3]) }
}

/** A channel's keys moved by `by` microseconds: a curve travelling with its block. */
export const movedChannel = (channel: SequenceChannel, by: Us): SequenceChannel =>
  by === 0
    ? channel
    : { ...channel, keys: channel.keys.map(key => ({ ...key, time: key.time + by })) }

/** Seconds of a segment's length, held above zero as the engine holds it. */
const LEAST_STEP = 1e-4 / 24_000
/** How near zero a smart auto tangent counts as unmoved, and how near equal two values are. */
const SMART_TOLERANCE = 1e-3
const NEARLY = 1e-8
/** How many times a smart auto key may send the walk back to its neighbour. */
const SMART_PASSES = 10

export const slope = (from: SequenceKey, to: SequenceKey): number =>
  (to.value - from.value) / Math.max(LEAST_STEP, (to.time - from.time) / SECOND)

/** The engine's `signNoZero`: −1 above zero, 1 at or below. */
const signNoZero = (x: number) => (0 < x ? -1 : 1)

/** The engine's `clampTangent`: flat where the slopes either side disagree in sign, else held. */
function clampTangent(tangent: number, previous: number, next: number) {
  if (signNoZero(previous) !== signNoZero(next) || signNoZero(tangent) !== signNoZero(next))
    return 0
  return next >= 0
    ? Math.min(Math.min(tangent, next), previous)
    : Math.max(Math.max(tangent, next), previous)
}

/**
 * Every computed tangent set as the engine sets them (`autoTangents.ts` of its sequences, line for
 * line): the ends flat or a linear key's segment, an auto key's slope through its neighbours held
 * between the slopes on either side, a smart auto key's from its neighbours' handles, a linear
 * key's its two segments. Only an auto or smart auto key's tangents are returned changed — a
 * linear key's too where `linear` asks for them, as a cut section must send them.
 */
function settleTangents(keys: readonly SequenceKey[], linear: boolean): SequenceKey[] {
  const n = keys.length
  const times = keys.map(key => key.time / SECOND)
  const values = keys.map(key => key.value)
  // A key that computes its tangents starts from none: the engine is sent none, so it settles the
  // same from either side, and settling twice gives what settling once did.
  const given = (side: HandleSide) => keys.map(key => (computes(key) ? 0 : key[side]))
  const arrive = given('arrive')
  const leave = given('leave')
  const at = (list: number[], i: number) => list[i] ?? 0
  const step = (from: number, to: number) => Math.max(LEAST_STEP, at(times, to) - at(times, from))
  const isAuto = (i: number) => {
    const key = keys[i]
    return key !== undefined && computes(key)
  }
  /** The slope of the line from key `from` to key `to`. */
  const chord = (from: number, to: number) => (at(values, to) - at(values, from)) / step(from, to)

  /** An auto key's slope: flat unless its value lies between its neighbours', else held. */
  const autoTangent = (i: number) => {
    const value = at(values, i)
    const before = at(values, i - 1)
    const after = at(values, i + 1)
    if (!((value > before && value < after) || (value < before && value > after))) return 0
    const through = (value - before + (after - value)) / step(i - 1, i + 1)
    return clampTangent(
      through,
      (value - before) / ((2 / 3) * step(i - 1, i)),
      (after - value) / ((2 / 3) * step(i, i + 1)),
    )
  }

  /** A smart auto key's slope, from the ends of its neighbours' handles. */
  const smartTangent = (i: number) => {
    const value = at(values, i)
    const toPrevious = step(i - 1, i)
    const toNext = step(i, i + 1)
    const previousY = at(values, i - 1) + at(leave, i - 1) * (toPrevious / 3)
    const nextY = at(values, i + 1) - at(arrive, i + 1) * (toNext / 3)
    if (Math.abs(value - at(values, i + 1)) <= NEARLY && isAuto(i + 1)) return 0
    return clampTangent(
      (value - previousY + (nextY - value)) / ((2 / 3) * toPrevious + (2 / 3) * toNext),
      (value - previousY) / ((2 / 3) * toPrevious),
      (nextY - value) / ((2 / 3) * toNext),
    )
  }

  if (n >= 2) {
    const last = n - 1
    // The ends: a linear key's segment, an auto key's flat.
    if (keys[0]?.interpolation === 'linear') leave[0] = chord(0, 1)
    else if (isAuto(0)) arrive[0] = leave[0] = 0
    if (keys[last]?.interpolation === 'linear') arrive[last] = chord(last - 1, last)
    else if (isAuto(last)) arrive[last] = leave[last] = 0
    // Each inner key in order; a smart auto key whose slope moved sends the walk back to the key
    // before it, at most `SMART_PASSES` times in a row, that neighbour's handle having changed.
    let passes = 0
    for (let i = 1; i < last; i++) {
      if (isAuto(i)) {
        const smart = keys[i]?.tangentMode === 'smartAuto'
        const tangent = smart ? smartTangent(i) : autoTangent(i)
        const held = at(arrive, i)
        arrive[i] = leave[i] = tangent
        if (smart) {
          const moved =
            Math.abs(held) > SMART_TOLERANCE && Math.abs(held - tangent) > SMART_TOLERANCE
          if (moved && passes < SMART_PASSES && i >= 2) {
            passes++
            i -= 2
          } else passes = 0
        }
      } else if (keys[i]?.interpolation === 'linear') {
        arrive[i] = chord(i - 1, i)
        leave[i] = chord(i, i + 1)
      }
    }
  }
  return keys.map((key, i) =>
    !(isAuto(i) || (linear && key.interpolation === 'linear')) ||
    (key.arrive === arrive[i] && key.leave === leave[i])
      ? key
      : { ...key, arrive: at(arrive, i), leave: at(leave, i) },
  )
}

/** The keys sorted, one per instant (the later one wins), and every auto key's slopes set again. */
export function settledKeys(keys: readonly SequenceKey[], linear = false): SequenceKey[] {
  const byTime = new Map<Us, SequenceKey>()
  for (const key of keys) byTime.set(key.time, key)
  return settleTangents(
    [...byTime.values()].sort((one, other) => one.time - other.time),
    linear,
  )
}

/** Whether an extrapolation repeats the keys. */
export const isCycling = (mode: Extrapolation): boolean =>
  mode === 'cycle' || mode === 'cycleWithOffset' || mode === 'oscillate'

/**
 * The keys of lap `lap` of a cycling channel (`keys` settled): a lap's span later each, a lap's
 * rise higher where it cycles with offset, run backwards on the odd laps of an oscillation — slopes
 * and weights turned about, each key taking the kind its segment had. `keys` have the weights the
 * engine would zero taken off already (`keptWeights`): the original key's kind decides them.
 */
export function lapOf(
  keys: readonly SequenceKey[],
  lap: number,
  mode: Extrapolation,
): SequenceKey[] {
  const first = keys[0]
  const last = keys[keys.length - 1]
  if (!first || !last) return []
  const span = last.time - first.time
  const rise = mode === 'cycleWithOffset' ? lap * (last.value - first.value) : 0
  if (mode !== 'oscillate' || Math.abs(lap) % 2 === 0)
    return keys.map(key => ({ ...key, time: key.time + lap * span, value: key.value + rise }))
  const turned = (weights: SequenceKey['weightMode']): SequenceKey['weightMode'] =>
    weights === 'arrive' ? 'leave' : weights === 'leave' ? 'arrive' : weights
  return keys
    .map((key, at) => {
      const before = keys[at - 1]
      return {
        ...key,
        time: first.time + last.time - key.time + lap * span,
        // Run backwards, a segment starts at the key that ended it, and is the kind it was.
        interpolation: before ? segmentKind(before, key) : key.interpolation,
        arrive: -key.leave,
        leave: -key.arrive,
        weightMode: turned(key.weightMode),
        arriveWeight: key.leaveWeight,
        leaveWeight: key.arriveWeight,
      }
    })
    .reverse()
}

/** A channel with its keys settled (`settledKeys`), its extrapolations kept. */
export function settledChannel(channel: SequenceChannel): SequenceChannel {
  const keys = settledKeys(channel.keys)
  // The same channel when its keys were settled already: nothing is copied for nothing.
  return sameOrder(keys, channel.keys) ? channel : { ...channel, keys }
}

/** A key as « Add key » sets it: auto slopes, which `settledKeys` computes once it is placed. */
export function newKey(time: Us, value: number, interpolation: Interpolation): SequenceKey {
  return { time, value, interpolation, tangentMode: 'auto', arrive: 0, leave: 0 }
}
