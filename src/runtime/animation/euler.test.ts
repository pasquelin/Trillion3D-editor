import { describe, expect, it } from 'vitest'
import type { Vector3 } from '@shared/domain/transform'
import { eulerOfQuat, quatOfEuler } from './euler'
import type { Quat } from './quat'

/**
 * The editor's own formulas, as they were before the engine's took their place: the reference the
 * engine's reading must match to the bit, signed zeros included.
 */
const clampedBefore = (value: number) => Math.min(1, Math.max(-1, value))

function quatOfEulerBefore({ x, y, z }: Vector3): Quat {
  const [c1, c2, c3] = [Math.cos(x / 2), Math.cos(y / 2), Math.cos(z / 2)]
  const [s1, s2, s3] = [Math.sin(x / 2), Math.sin(y / 2), Math.sin(z / 2)]
  return [
    s1 * c2 * c3 + c1 * s2 * s3,
    c1 * s2 * c3 - s1 * c2 * s3,
    c1 * c2 * s3 + s1 * s2 * c3,
    c1 * c2 * c3 - s1 * s2 * s3,
  ]
}

function eulerOfQuatBefore([x, y, z, w]: Quat): Vector3 {
  const m11 = 1 - 2 * (y * y + z * z)
  const m12 = 2 * (x * y - z * w)
  const m13 = 2 * (x * z + y * w)
  const m22 = 1 - 2 * (x * x + z * z)
  const m23 = 2 * (y * z - x * w)
  const m32 = 2 * (y * z + x * w)
  const m33 = 1 - 2 * (x * x + y * y)
  const pitch = Math.asin(clampedBefore(m13))
  if (Math.abs(m13) < 0.9999999)
    return { x: Math.atan2(-m23, m33), y: pitch, z: Math.atan2(-m12, m11) }
  return { x: Math.atan2(m32, m22), y: pitch, z: 0 }
}

/** A fixed stream of draws in [0, 1), so a failure replays. */
function draws(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
}

const bits = (values: readonly number[]) =>
  values.map(value => (Object.is(value, -0) ? '-0' : value))
const triple = ({ x, y, z }: Vector3) => bits([x, y, z])

const QUARTER = Math.PI / 2

/** Angles at and beside the pole, where X and Z share one degree of freedom. */
const POLE_ANGLES: Vector3[] = [
  QUARTER,
  -QUARTER,
  QUARTER - 1e-4,
  QUARTER - 4.5e-4,
  QUARTER + 1e-12,
]
  .flatMap(y => [0, 0.3, -2.1, Math.PI].map(x => ({ x, y, z: -x / 2 })))
  .concat([
    { x: 0, y: 0, z: 0 },
    { x: -0, y: -0, z: -0 },
    { x: Math.PI, y: 0, z: Math.PI },
    { x: 1e-300, y: -1e-300, z: 5e-324 },
  ])

function sampleAngles(count: number): Vector3[] {
  const next = draws(7)
  const span = () => (next() * 2 - 1) * 2 * Math.PI
  return Array.from({ length: count }, () => ({ x: span(), y: span(), z: span() })).concat(
    POLE_ANGLES,
  )
}

function sampleTurns(count: number): Quat[] {
  const next = draws(11)
  const turns = Array.from({ length: count }, (): Quat => {
    const q: Quat = [next() * 2 - 1, next() * 2 - 1, next() * 2 - 1, next() * 2 - 1]
    const length = Math.hypot(...q)
    return [q[0] / length, q[1] / length, q[2] / length, q[3] / length]
  })
  // Gimbal lock: a quarter turn about Y with any turn about X, and tiny parts down to subnormals.
  const half = Math.SQRT1_2
  const edge: Quat[] = [
    [0, half, 0, half],
    [0, -half, 0, half],
    [0.5, 0.5, -0.5, 0.5],
    [0.5, -0.5, 0.5, 0.5],
    [0, 0, 0, 1],
    [-0, -0, -0, 1],
    [8.883448813414063e-161, 3.411129871205072e-161, 0, 1],
    [1e-160, 1.5e-160, 0, 1],
  ]
  return turns.concat(edge, POLE_ANGLES.map(quatOfEulerBefore))
}

describe('the Euler angles the engine reads, against the editor formulas they replace', () => {
  it('turns every set of angles into the same quaternion, to the bit', () => {
    const differing = sampleAngles(100_000).filter(
      angles => bits(quatOfEuler(angles)).join() !== bits(quatOfEulerBefore(angles)).join(),
    )
    expect(differing).toEqual([])
  })

  it('reads every turn back as the same angles, to the bit, at the pole too', () => {
    const differing = sampleTurns(100_000).filter(
      turn => triple(eulerOfQuat(turn)).join() !== triple(eulerOfQuatBefore(turn)).join(),
    )
    expect(differing).toEqual([])
  })
})
