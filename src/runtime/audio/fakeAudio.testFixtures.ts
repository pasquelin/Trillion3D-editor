/**
 * Web Audio as the sound world drives it, without a browser: every node remembers what it is
 * connected to, every parameter jumps at once to where it is asked to go, every source records
 * how it was started. jsdom has no `AudioContext`; the arithmetic worth testing is on this side.
 */

export type FakeParam = {
  value: number
  setValueAtTime(value: number): FakeParam
  linearRampToValueAtTime(value: number): FakeParam
  setTargetAtTime(value: number): FakeParam
  setValueCurveAtTime(curve: Float32Array): FakeParam
  cancelScheduledValues(): FakeParam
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

export function fakeContext() {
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
      const gain = node('gain', { gain: param(1) })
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
