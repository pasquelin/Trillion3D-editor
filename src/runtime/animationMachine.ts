import type {
  AnimationBlend1D,
  AnimationCondition,
  AnimationLayer,
  AnimationState,
  AnimationTransition,
} from '@shared/domain/animationGraph'
import { CLIP_SPEED, type ClipSource } from '@shared/domain/sceneModel'
import { clamp } from '@shared/numeric'
import { wrapClipTime, type ClipLengths, type ClipPose } from './animation/clipPlayer'

/**
 * The state machine that walks an animation graph (`*.anim.json`, AI Desktop Studio's format):
 * which state plays, which one fades out, at what clip time and weight, the markers it crosses
 * and the state a script forces. Ported from ADS (`src/game/runtime/animationMachine.ts`, MIT) so
 * a graph plays the same in both; pure, so the rules are tested without an engine. The engine has
 * no state machine and no cross-fade of its own (docs/fr/ecarts-moteur.md): this decides, the
 * mixer's weights show it.
 *
 * The editor adds a Blend Space 1D (`AnimationState.blend`): a blended state's clock counts
 * CYCLES, one per lap of its clips, so its markers and exit times — fractions in ADS's format —
 * read the same, and its clips stay in step whatever their lengths.
 */

/** What a body is doing, as the conditions of a graph read it. */
export type ParameterReading = Readonly<Record<string, number | boolean>>

/**
 * Where one layer stands. Pure data, so a step replays: the same reading on the same state gives
 * the same next one.
 */
export type AnimatorState = {
  state: string
  /** Seconds played inside the state's own clip at its rate; cycles for a blended state. */
  time: number
  /** The state being left and its clock, for as long as the fade lasts. */
  from: { state: string; time: number } | null
  fade: number
  faded: number
  /** The markers already put on the bus for this pass through the clip. */
  fired: readonly string[]
  /** Whether a script forced this state, so the machine leaves it alone until it is let go. */
  forced: boolean
  /** The any-state way in that is still true: a second one of equal or lower priority waits. */
  via: HeldVia | null
}

type HeldVia = { to: string; priority: number; when: readonly AnimationCondition[] }

/** What crossing a step made happen, put on the bus by whoever ran the machine. */
type AnimationHappening =
  { kind: 'marker'; state: string; name: string } | { kind: 'finished'; state: string }

type AnimationStep = { next: AnimatorState; happened: readonly AnimationHappening[] }

/** ADS's `clipKeyOf`: what a clip is filed under, its kind part of it. */
export function clipKeyOf(source: ClipSource): string {
  if (source.kind === 'embedded') return source.name
  const key = source.kind === 'asset' ? `asset:${source.assetId}` : `bundled:${source.name}`
  return source.clipIndex ? `${key}:clip:${source.clipIndex}` : key
}

/** Every clip a state may show: its own, or each one its blend lays out. */
export function sourcesOf(state: AnimationState): readonly ClipSource[] {
  return state.blend ? state.blend.samples.map(sample => sample.source) : [state.source]
}

export function freshAnimator(layer: AnimationLayer): AnimatorState {
  return {
    state: layer.initial,
    time: 0,
    from: null,
    fade: 0,
    faded: 0,
    fired: [],
    forced: false,
    via: null,
  }
}

/**
 * One step of one layer: the clock moves, then the ways out are weighed. `asked.forced` names a
 * state a script asked for on this very step, which wins over every transition; `letGo` hands a
 * forced state back to the machine.
 */
export function advanceAnimator(
  layer: AnimationLayer,
  held: AnimatorState,
  reading: ParameterReading,
  lengths: ClipLengths,
  dt: number,
  asked?: { forced?: string; letGo?: boolean },
): AnimationStep {
  const happened: AnimationHappening[] = []
  const moved = played(layer, held, reading, lengths, dt, happened)

  const forced = asked?.forced
  if (forced !== undefined && stateOf(layer, forced))
    return { next: entered(moved, forced, 0, true), happened }

  const free = moved.forced && asked?.letGo === true ? { ...moved, forced: false } : moved
  // A forced state holds until it is let go, or until it plays out.
  if (free.forced && !finishedIn(happened, free.state)) return { next: free, happened }

  const taken = wayOut(layer, free, reading, lengths)
  if (!taken) return { next: free.forced ? { ...free, forced: false } : free, happened }

  return {
    next: entered(free, taken.to, taken.fade, false, nextVia(free, reading, taken)),
    happened,
  }
}

/** Every clip showing right now, the state being entered over the one being left. */
export function posedClipsOf(
  layer: AnimationLayer,
  held: AnimatorState,
  lengths: ClipLengths,
  reading: ParameterReading = {},
): ClipPose[] {
  const into = held.from === null || held.fade <= 0 ? 1 : clamp(held.faded / held.fade, 0, 1)
  const clips: ClipPose[] = []
  const leaving = held.from ? stateOf(layer, held.from.state) : null
  if (leaving && held.from) posedInto(clips, leaving, held.from.time, 1 - into, lengths, reading)
  const before = clips.length
  const playing = stateOf(layer, held.state)
  // The whole weight when nothing is being left: a lone clip must never show at a fraction.
  if (playing) posedInto(clips, playing, held.time, before > 0 ? into : 1, lengths, reading)
  return clips
}

/** The clips a state shows at `time`, each weighed within the state's own `weight`. */
function posedInto(
  clips: ClipPose[],
  state: AnimationState,
  time: number,
  weight: number,
  lengths: ClipLengths,
  reading: ParameterReading,
): void {
  if (state.blend) {
    // Not every clip read yet: the state holds and shows nothing, as a lone clip does.
    if (lengthOfState(state, lengths) === undefined) return
    const cycle = wrapClipTime(time, 1, state.loop)
    for (const { source, share } of blendShares(state.blend, reading)) {
      const key = clipKeyOf(source)
      const length = lengths[key] ?? 0
      if (share > 0) clips.push({ key, time: cycle * length, weight: weight * share })
    }
    return
  }
  const key = clipKeyOf(state.source)
  const length = lengths[key]
  if (length === undefined || length <= 0) return
  clips.push({ key, time: wrapClipTime(time, length, state.loop), weight })
}

/**
 * Where the parameter stands along the blend: the two clips around it and how much each counts,
 * by how near it stands to each — held at the first and the last clip beyond them.
 */
export function blendShares(
  blend: AnimationBlend1D,
  reading: ParameterReading,
): { source: ClipSource; share: number }[] {
  const value = numberOf(reading[blend.param])
  if (blend.paramY !== undefined)
    return blendShares2D(blend, value, numberOf(reading[blend.paramY]))
  const { samples } = blend
  const first = samples[0]
  const last = samples[samples.length - 1]
  if (!first || !last) return []
  if (value <= first.at) return [{ source: first.source, share: 1 }]
  if (value >= last.at) return [{ source: last.source, share: 1 }]
  for (let at = 1; at < samples.length; at++) {
    const low = samples[at - 1]
    const high = samples[at]
    if (!low || !high || value > high.at) continue
    const t = (value - low.at) / (high.at - low.at)
    return [
      { source: low.source, share: 1 - t },
      { source: high.source, share: t },
    ]
  }
  return [{ source: last.source, share: 1 }]
}

const numberOf = (read: number | boolean | undefined) =>
  typeof read === 'number' ? read : read === true ? 1 : 0

/**
 * A Blend Space 2D, by gradient bands (Johansen's freeform interpolation, what Unity's
 * Freeform Cartesian blend uses): each clip counts by how far the reading stands from it toward
 * every other clip, so a clip plays alone on its own point and the shares change smoothly between
 * — without a baked triangulation, which a graph edited by hand would have to
 * redo at every move.
 */
function blendShares2D(
  blend: AnimationBlend1D,
  x: number,
  y: number,
): { source: ClipSource; share: number }[] {
  const points = blend.samples.map(sample => ({ ...sample, y: sample.atY ?? 0 }))
  const raw = points.map((own, at) => {
    let weight = 1
    points.forEach((other, k) => {
      if (k === at) return
      const dx = other.at - own.at
      const dy = other.y - own.y
      const span = dx * dx + dy * dy
      if (span <= 0) return
      weight = Math.min(weight, 1 - ((x - own.at) * dx + (y - own.y) * dy) / span)
    })
    return Math.max(0, weight)
  })
  const total = raw.reduce((sum, one) => sum + one, 0)
  if (total <= 0) return []
  return points.flatMap((point, at) => {
    const share = (raw[at] ?? 0) / total
    return share > 0 ? [{ source: point.source, share }] : []
  })
}

/**
 * A state's length on its own clock: its clip's seconds, or one cycle for a blend once every clip
 * of it has been read.
 */
function lengthOfState(state: AnimationState, lengths: ClipLengths): number | undefined {
  if (!state.blend) {
    const length = lengths[clipKeyOf(state.source)]
    return length !== undefined && length > 0 ? length : undefined
  }
  const known = state.blend.samples.every(sample => (lengths[clipKeyOf(sample.source)] ?? 0) > 0)
  return known ? 1 : undefined
}

/** How long a blended state's cycle lasts now: its clips' lengths, weighed as they show. */
function cycleSeconds(state: AnimationState, lengths: ClipLengths, reading: ParameterReading) {
  if (!state.blend) return 1
  let seconds = 0
  for (const { source, share } of blendShares(state.blend, reading))
    seconds += share * (lengths[clipKeyOf(source)] ?? 0)
  return seconds > 0 ? seconds : 1
}

/** The clock of both halves moved on, and what that crossed put in `happened`. */
function played(
  layer: AnimationLayer,
  held: AnimatorState,
  reading: ParameterReading,
  lengths: ClipLengths,
  dt: number,
  happened: AnimationHappening[],
): AnimatorState {
  const state = stateOf(layer, held.state)
  const rate = state ? rateOf(state, reading, lengths) : 1
  const time = held.time + dt * rate
  const fired = state ? crossed(state, held, time, lengths, happened) : held.fired

  const faded = held.faded + dt
  // The fade is over: what was being left stops being drawn at all.
  const from = held.from === null || faded >= held.fade ? null : { ...held.from }
  if (from) {
    const leaving = stateOf(layer, from.state)
    from.time += dt * (leaving ? rateOf(leaving, reading, lengths) : 1)
  }
  return { ...held, time, fired, faded, from }
}

/** The markers this step went past, and the end of a clip that does not loop. */
function crossed(
  state: AnimationState,
  held: AnimatorState,
  time: number,
  lengths: ClipLengths,
  happened: AnimationHappening[],
): readonly string[] {
  const length = lengthOfState(state, lengths)
  if (length === undefined) return held.fired

  // A loop that came round starts firing again: its footfalls are next lap's.
  const looped = state.loop && Math.floor(time / length) > Math.floor(held.time / length)
  const fired = looped ? NOTHING_FIRED : held.fired

  if (!state.loop && time >= length && held.time < length)
    happened.push({ kind: 'finished', state: state.id })

  const passed = wrapClipTime(time, length, state.loop) / length
  return marked(state, fired, passed, happened) ?? (looped ? [] : fired)
}

/** The markers of this pass, or nothing when none was crossed. */
function marked(
  state: AnimationState,
  fired: readonly string[],
  passed: number,
  happened: AnimationHappening[],
): string[] | null {
  let held: string[] | null = null
  for (const marker of state.events ?? []) {
    if ((held ?? fired).includes(marker.id) || passed < marker.at) continue
    held ??= [...fired]
    held.push(marker.id)
    happened.push({ kind: 'marker', state: state.id, name: marker.name })
  }
  return held
}

const NOTHING_FIRED: readonly string[] = Object.freeze([])

function rateOf(state: AnimationState, reading: ParameterReading, lengths: ClipLengths): number {
  let rate = state.speed
  if (state.speedFrom !== undefined) {
    const scale = numberOf(reading[state.speedFrom])
    // Never backwards and never wild: a negative rate would walk a clock into the negatives.
    rate = clamp(state.speed * scale, 0, CLIP_SPEED.max)
  }
  // A blend's clock counts cycles: one lap of the clips it shows.
  return state.blend ? rate / cycleSeconds(state, lengths, reading) : rate
}

/** The way out this step takes, or nothing: highest priority first, file order between equals. */
function wayOut(
  layer: AnimationLayer,
  held: AnimatorState,
  reading: ParameterReading,
  lengths: ClipLengths,
): AnimationTransition | null {
  const locked = viaHolds(held, reading)
  let taken: AnimationTransition | null = null
  for (const transition of layer.transitions) {
    if (!opens(layer, transition, held, reading, lengths)) continue
    if (locked && held.via && transition.from === '' && transition.priority <= held.via.priority)
      continue
    if (taken === null || transition.priority > taken.priority) taken = transition
  }
  return taken
}

function viaHolds(held: AnimatorState, reading: ParameterReading): boolean {
  const via = held.via
  if (!via || via.to !== held.state) return false
  for (const condition of via.when)
    if (!conditionHolds(condition, reading[condition.param])) return false
  return true
}

/** A fallback any-state taken because the previous lock lapsed is not itself a lock. */
function nextVia(
  held: AnimatorState,
  reading: ParameterReading,
  taken: AnimationTransition,
): HeldVia | null {
  if (taken.from !== '') return null
  if (held.via === null || viaHolds(held, reading))
    return { to: taken.to, priority: taken.priority, when: taken.when }
  return null
}

function opens(
  layer: AnimationLayer,
  transition: AnimationTransition,
  held: AnimatorState,
  reading: ParameterReading,
  lengths: ClipLengths,
): boolean {
  // An any-state way never re-enters the state it leads to; a named one leaves only its own.
  if (transition.from === '' ? transition.to === held.state : transition.from !== held.state)
    return false
  if (transition.exitTime !== undefined && fractionOf(layer, held, lengths) < transition.exitTime)
    return false
  for (const condition of transition.when)
    if (!conditionHolds(condition, reading[condition.param])) return false
  return true
}

/** How far through its clip the playing state stands. Zero while the clip has not been read. */
function fractionOf(layer: AnimationLayer, held: AnimatorState, lengths: ClipLengths): number {
  const state = stateOf(layer, held.state)
  const length = state ? lengthOfState(state, lengths) : undefined
  if (!state || length === undefined) return 0
  return wrapClipTime(held.time, length, state.loop) / length
}

function entered(
  held: AnimatorState,
  to: string,
  fade: number,
  forced: boolean,
  via: HeldVia | null = null,
): AnimatorState {
  // Onto ITSELF is a restart, and it fades from nothing.
  const from = to === held.state ? null : { state: held.state, time: held.time }
  return { state: to, time: 0, from, fade: from ? fade : 0, faded: 0, fired: [], forced, via }
}

const stateOf = (layer: AnimationLayer, id: string): AnimationState | undefined =>
  layer.states.find(state => state.id === id)

const finishedIn = (happened: readonly AnimationHappening[], state: string): boolean =>
  happened.some(one => one.kind === 'finished' && one.state === state)

/**
 * Whether a condition holds against a reading. A parameter nobody wrote reads as nothing rather
 * than refusing: a graph may name one the scene has no controller to publish.
 */
function conditionHolds(
  condition: AnimationCondition,
  read: number | boolean | undefined,
): boolean {
  const held = read ?? (typeof condition.value === 'boolean' ? false : 0)
  if (typeof condition.value === 'boolean') {
    const on = held === true
    return condition.op === '!=' ? on !== condition.value : on === condition.value
  }
  const value = numberOf(held)
  if (condition.op === '>') return value > condition.value
  if (condition.op === '>=') return value >= condition.value
  if (condition.op === '<') return value < condition.value
  if (condition.op === '<=') return value <= condition.value
  return condition.op === '==' ? value === condition.value : value !== condition.value
}
