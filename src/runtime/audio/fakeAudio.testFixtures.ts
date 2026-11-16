import { vi } from 'vitest'
import type { Hearing } from './soundWorld'

/**
 * Web Audio as the sound world drives it, without a browser: every node remembers what it is
 * connected to, every parameter jumps at once to where it is asked to go, every source records
 * how it was started. jsdom has no `AudioContext`; the arithmetic worth testing is on this side.
 */

export type FakeParam = {
  value: number
  setValueAtTime(value: number, time?: number): FakeParam
  linearRampToValueAtTime(value: number, time?: number): FakeParam
  setTargetAtTime(value: number): FakeParam
  setValueCurveAtTime(curve: Float32Array, time?: number, duration?: number): FakeParam
  cancelScheduledValues(time?: number): FakeParam
  /** A strict parameter's value as the speakers get it now, ramps included. */
  rendered?(): number
}

export type FakeNode = {
  kind: string
  outputs: FakeNode[]
  connect(next: FakeNode): FakeNode
  disconnect(): void
  [field: string]: unknown
}

function param(value = 1): FakeParam {
  const self: FakeParam = {
    value,
    setValueAtTime: next => ((self.value = next), self),
    linearRampToValueAtTime: next => ((self.value = next), self),
    setTargetAtTime: next => ((self.value = next), self),
    setValueCurveAtTime: curve => ((self.value = curve[curve.length - 1] ?? self.value), self),
    cancelScheduledValues: () => self,
  }
  return self
}

/** A curve handed to a strict parameter: its samples, where it starts and how long it runs. */
type CurveCall = { values: Float32Array; at: number; duration: number }
const curveLog = new WeakMap<object, CurveCall[]>()

/** The curves a strict parameter was handed, in order; none for any other. */
export const curvesOf = (param: unknown): CurveCall[] =>
  param && typeof param === 'object' ? (curveLog.get(param) ?? []) : []

/**
 * A parameter that keeps its scheduled events, as a browser does: one set or ramped is a pending
 * event, and takes effect only once the audio clock has gone past its time — one asked at this
 * very time is not yet rendered, and a `cancelScheduledValues` of that time takes it off with the
 * rest. A ramp runs from where the last event left the value. `rendered()` reads what the speakers
 * get now; `value` is the pessimistic reading, the last event's value with no ramp in it, which
 * not every browser improves on: code that reads `value` mid-ramp is wrong here. What eases toward
 * a target (`setTargetAtTime`) jumps there, as in the plain fake.
 */
function strictParam(value: number, clock: () => number): FakeParam & { rendered(): number } {
  type Event = { kind: 'set' | 'ramp'; value: number; time: number }
  let settled = value
  let since = 0
  const events: Event[] = []
  const calls: CurveCall[] = []
  const settle = () => {
    const now = clock()
    for (let next = events[0]; next && next.time < now; next = events[0]) {
      events.shift()
      settled = next.value
      since = next.time
    }
  }
  const rendered = () => {
    settle()
    const ramp = events[0]
    const now = clock()
    if (ramp?.kind === 'ramp' && now > since)
      return settled + ((ramp.value - settled) * (now - since)) / (ramp.time - since)
    return settled
  }
  const self: FakeParam & { rendered(): number } = {
    get value() {
      settle()
      return settled
    },
    set value(next: number) {
      settled = next
      since = clock()
      events.length = 0
    },
    rendered,
    setValueAtTime(next: number, time = clock()) {
      events.push({ kind: 'set', value: next, time })
      return self
    },
    linearRampToValueAtTime(next: number, time = clock()) {
      events.push({ kind: 'ramp', value: next, time })
      return self
    },
    setTargetAtTime(next: number) {
      self.value = next
      return self
    },
    setValueCurveAtTime(curve: Float32Array, time = clock(), duration = 0) {
      calls.push({ values: curve, at: time, duration })
      const end = curve[curve.length - 1] ?? settled
      events.push({ kind: 'ramp', value: end, time: time + duration })
      return self
    },
    cancelScheduledValues(time = clock()) {
      settle()
      since = clock()
      const kept = events.filter(event => event.time < time)
      events.splice(0, events.length, ...kept)
      return self
    },
  }
  curveLog.set(self, calls)
  return self
}

function node(kind: string, fields: Record<string, unknown> = {}): FakeNode {
  const self: FakeNode = {
    kind,
    outputs: [],
    connect(next) {
      self.outputs.push(next)
      return next
    },
    disconnect() {
      self.outputs = []
    },
    ...fields,
  }
  return self
}

export type FakeSource = FakeNode & {
  started: { at: number; offset: number } | null
  stopped: boolean
  loop: boolean
  playbackRate: FakeParam
  onended: (() => void) | null
  /** The buffer playing to its end, as the browser would say. */
  end(): void
}

/** `strict`: the gains keep their scheduled events (`strictParam`) instead of jumping. */
export function fakeContext(options: { strict?: boolean } = {}) {
  const sources: FakeSource[] = []
  const gains: FakeNode[] = []
  const panners: FakeNode[] = []
  const convolvers: FakeNode[] = []
  const destination = node('destination')
  const context = {
    currentTime: 0,
    sampleRate: 48000,
    state: 'running',
    destination,
    listener: {
      positionX: param(0),
      positionY: param(0),
      positionZ: param(0),
      forwardX: param(0),
      forwardY: param(0),
      forwardZ: param(-1),
      upX: param(0),
      upY: param(1),
      upZ: param(0),
    },
    createGain() {
      const gain = node('gain', {
        gain: options.strict ? strictParam(1, () => context.currentTime) : param(1),
      })
      gains.push(gain)
      return gain
    },
    createBiquadFilter: () => node('filter', { type: 'lowpass', frequency: param(350) }),
    createPanner() {
      const panner = node('panner', {
        positionX: param(0),
        positionY: param(0),
        positionZ: param(0),
      })
      panners.push(panner)
      return panner
    },
    createConvolver() {
      const convolver = node('convolver', { buffer: null, normalize: true })
      convolvers.push(convolver)
      return convolver
    },
    createBuffer: (channels: number, length: number, sampleRate: number) => ({
      numberOfChannels: channels,
      length,
      sampleRate,
      duration: length / sampleRate,
      copyToChannel: () => undefined,
    }),
    createBufferSource() {
      const source: FakeSource = Object.assign(node('source'), {
        buffer: null,
        started: null,
        stopped: false,
        loop: false,
        playbackRate: param(1),
        onended: null,
        start(at: number, offset: number) {
          source.started = { at, offset }
        },
        stop() {
          source.stopped = true
          source.onended?.()
        },
        end() {
          source.onended?.()
        },
      })
      sources.push(source)
      return source
    },
  }
  return { context, sources, gains, panners, convolvers, destination }
}

/** A context of `fakeContext`'s, suspended and resumed as the page holds Web Audio's. */
export type CountedContext = ReturnType<typeof fakeContext>['context'] & {
  suspend: ReturnType<typeof vi.fn>
  resume: ReturnType<typeof vi.fn>
}

/**
 * Web Audio's context, counted: `Context` is a class to stub `AudioContext` with, each made one
 * the fake the sound worlds drive (`fakeContext`), suspended and resumed, and kept in `made`, in
 * order — the page holding one for all its worlds.
 */
export function countedContexts(): { made: CountedContext[]; Context: new () => object } {
  const made: CountedContext[] = []
  class Context {
    constructor() {
      const counted: CountedContext = Object.assign(fakeContext().context, {
        suspend: vi.fn(async () => void (counted.state = 'suspended')),
        resume: vi.fn(async () => void (counted.state = 'running')),
      })
      made.push(counted)
      // The object a constructor returns is the instance: the fake is what the page holds.
      return counted
    }
  }
  return { made, Context }
}

/** A parameter's value now: what the speakers get from a strict one, else what it holds. */
export function paramValue(param: unknown): number {
  const read = param as Partial<FakeParam> | null | undefined // as: a fake gain, read by shape
  if (!read) return NaN
  return read.rendered ? read.rendered() : (read.value ?? NaN)
}

/** What a world's listener asks of its sounds when nothing is asked: they play as they are. */
export const asTheyAre: Hearing = { pace: 1, volume: 1, traces: 8 }

/** A buffer of `seconds`, as decoded: the voices read its duration only. */
export const fakeBuffer = (seconds: number) => ({ duration: seconds, sampleRate: 48000 })

/** What reaches `target` from `from`, following the connections: whether the sound is heard there. */
export function reaches(from: FakeNode, target: FakeNode, seen = new Set<FakeNode>()): boolean {
  if (from === target) return true
  if (seen.has(from)) return false
  seen.add(from)
  return from.outputs.some(next => reaches(next, target, seen))
}

/** The gain a signal picks up from `from` to `target`, multiplying every gain node on the way. */
export function gainAlong(from: FakeNode, target: FakeNode): number | null {
  if (from === target) return 1
  for (const next of from.outputs) {
    const rest = gainAlong(next, target)
    if (rest === null) continue
    const own = from.gain
    const factor = own && typeof own === 'object' && 'value' in own ? Number(own.value) : 1
    return factor * rest
  }
  return null
}
