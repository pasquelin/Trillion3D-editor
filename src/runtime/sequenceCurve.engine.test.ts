import { beforeAll, describe, expect, it } from 'vitest'
import { SECOND } from '@shared/domain/time'
import type { Extrapolation, SequenceChannel, SequenceKey } from '@/model/sequence'
import { newKey, settledKeys, valueAt } from './sequenceCurve'

/**
 * The editor reads a curve (`sequenceCurve.ts`) as the engine plays it. This holds the two side by
 * side on the engine's own curve module, which is plain maths and runs without a GPU: it is read
 * from the engine checkout, and the tests skip where that checkout is not there.
 */

type EngineCurve = { evaluate(time: number): number | null }
type CreateCurve = (spec: object) => EngineCurve

let createCurve: CreateCurve | null = null

// The engine's own modules, transformed from source: a few seconds alone, past the default 10 s
// of a hook when the whole suite loads the machine: given their own time, never a timeout.
beforeAll(async () => {
  const path = '../../.engine/packages/sdk-core/src/world/sequence/curve.ts'
  const loaded: unknown = await import(/* @vite-ignore */ path).catch(() => null)
  const made = loaded && typeof loaded === 'object' && 'createCurve' in loaded && loaded.createCurve
  // `as`: the engine's `createCurve` takes its `CurveSpec`, which this test builds as plain data.
  createCurve = typeof made === 'function' ? (made as CreateCurve) : null
}, 60_000)

const key = (seconds: number, value: number, change: Partial<SequenceKey> = {}): SequenceKey => ({
  ...newKey(seconds * SECOND, value, 'cubic'),
  ...change,
})

/** The channel as the engine takes it, authored as the document holds it. */
const specOf = (keys: readonly SequenceKey[], edges: Partial<SequenceChannel>) => ({
  keys: keys.map(one => ({
    time: one.time / SECOND,
    value: one.value,
    interpolation: one.interpolation,
    tangentMode: one.tangentMode,
    arriveTangent: one.arrive,
    leaveTangent: one.leave,
    ...(one.weightMode ? { weightMode: one.weightMode } : {}),
    ...(one.arriveWeight === undefined ? {} : { arriveWeight: one.arriveWeight }),
    ...(one.leaveWeight === undefined ? {} : { leaveWeight: one.leaveWeight }),
  })),
  ...(edges.preInfinity ? { preInfinity: edges.preInfinity } : {}),
  ...(edges.postInfinity ? { postInfinity: edges.postInfinity } : {}),
})

/** Every sample of the curve, before the keys, among them and after, the two agreeing. */
function agree(keys: SequenceKey[], edges: Partial<SequenceChannel> = {}) {
  if (!createCurve) return false
  const engine = createCurve(specOf(keys, edges))
  const settled = settledKeys(keys)
  for (let time = -1; time <= 4; time += 0.05) {
    const theirs = engine.evaluate(time) ?? undefined
    const ours = valueAt(settled, Math.round(time * SECOND), edges)
    if (theirs === undefined || ours === undefined) expect(ours).toBe(theirs)
    else expect(ours, `at ${time.toFixed(2)} s`).toBeCloseTo(theirs, 5)
  }
  return true
}

describe('a curve read by the editor and by the engine', () => {
  it('agrees on auto keys, the reviewer’s example included', ctx => {
    if (!agree([key(0, 0), key(1, 1), key(1.1, 10)])) return ctx.skip()
    agree([key(0, 0), key(1, 4), key(2, 1), key(3, 6)])
  })

  it('agrees on smart auto keys in a row', ctx => {
    const smart = (seconds: number, value: number) =>
      key(seconds, value, { tangentMode: 'smartAuto' })
    if (!agree([smart(0, 0), smart(1, 1), smart(2, 3), smart(3, 4), smart(4, 8)])) return ctx.skip()
  })

  it('agrees on linear, constant and cubic segments, a linear key before a cubic one included', ctx => {
    const keys = [
      key(0, 0, { interpolation: 'linear' }),
      key(1, 3, { interpolation: 'constant' }),
      key(2, 1, { interpolation: 'linear' }),
      key(3, 5),
    ]
    if (!agree(keys)) return ctx.skip()
  })

  it('agrees on manual slopes and on weighted handles', ctx => {
    const manual = (
      seconds: number,
      value: number,
      slope: number,
      change: Partial<SequenceKey> = {},
    ) => key(seconds, value, { tangentMode: 'user', arrive: slope, leave: slope, ...change })
    const keys = [
      manual(0, 0, 2, { weightMode: 'leave', leaveWeight: 1.5 }),
      manual(1, 1, -1),
      manual(2, 4, 0.5, { weightMode: 'both', arriveWeight: 0.4, leaveWeight: 2 }),
    ]
    if (!agree(keys)) return ctx.skip()
  })

  it('agrees past the keys, whatever the extrapolation', ctx => {
    const keys = [key(0.5, 0), key(1.5, 2), key(2.5, 1)]
    const modes: Extrapolation[] = [
      'constant',
      'linear',
      'cycle',
      'cycleWithOffset',
      'oscillate',
      'none',
    ]
    for (const mode of modes) {
      if (!agree(keys, { preInfinity: mode, postInfinity: mode })) return ctx.skip()
    }
  })
})
