import { describe, expect, it } from 'vitest'
import { fromEuler, toEuler, type Mat3 } from './foliageMath'

/** The editor's own reading, as it was before the engine's took its place: the reference. */
function toEulerBefore(m: Mat3) {
  const y = Math.asin(Math.min(1, Math.max(-1, m[2])))
  if (Math.abs(m[2]) < 0.9999999)
    return { x: Math.atan2(-m[5], m[8]), y, z: Math.atan2(-m[1], m[0]) }
  return { x: Math.atan2(m[7], m[4]), y, z: 0 }
}

/** A fixed stream of draws in [0, 1), so a failure replays. */
function draws(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
}

const bits = ({ x, y, z }: { x: number; y: number; z: number }) =>
  [x, y, z].map(value => (Object.is(value, -0) ? '-0' : value)).join()

describe('a foliage rotation read back as angles by the engine', () => {
  it('gives the editor formula to the bit, past the pole and beside it', () => {
    const next = draws(5)
    const span = () => (next() * 2 - 1) * 2 * Math.PI
    const quarter = Math.PI / 2
    const matrices = Array.from({ length: 100_000 }, () =>
      fromEuler({ x: span(), y: span(), z: span() }),
    )
    for (const y of [quarter, -quarter, quarter - 1e-4, quarter - 4.5e-4, quarter + 1e-12])
      for (const x of [0, 0.3, -2.1, Math.PI]) matrices.push(fromEuler({ x, y, z: -x / 2 }))
    const pole = 0.9999999
    for (const sine of [1, -1, pole, -pole, pole - 1e-16, pole + 1e-16, 1 + 1e-15])
      matrices.push([0.1, 0.2, sine, -0, 0.5, 0.3, 0, -0.7, 0.4])
    matrices.push([1, 0, 0, 0, 1, 0, 0, 0, 1], [-0, -0, -0, -0, -0, -0, -0, -0, -0])

    const differing = matrices.filter(m => bits(toEuler(m)) !== bits(toEulerBefore(m)))
    expect(differing).toEqual([])
  })
})
