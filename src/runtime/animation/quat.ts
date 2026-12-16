/**
 * The little rotation and matrix arithmetic a skeleton needs, on plain arrays: quaternions
 * `[x, y, z, w]`, column-major 4×4 matrices. Pure, so a retarget runs the same in the page, in
 * the exported game and in a test; the same formulas `scripts/build-hero.ts` retargets Hero with.
 */

export type Vec = [number, number, number]
export type Quat = [number, number, number, number]
export type Mat = number[]

export const IDENTITY_TURN: Quat = [0, 0, 0, 1]
export const ONE: Vec = [1, 1, 1]
export const ZERO: Vec = [0, 0, 0]

export const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const dot = (a: Vec, b: Vec): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const cross = (a: Vec, b: Vec): Vec => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]
export const lengthOf = (a: Vec): number => Math.hypot(a[0], a[1], a[2])
export const distance = (a: Vec, b: Vec): number => lengthOf(sub(a, b))

export const qmul = (a: Quat, b: Quat): Quat => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
]

export const qinv = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]]

export function qnorm(q: Quat): Quat {
  const length = Math.hypot(q[0], q[1], q[2], q[3]) || 1
  return [q[0] / length, q[1] / length, q[2] / length, q[3] / length]
}

/** The shortest arc from `a` to `b`, `t` along it. */
export function qslerp(a: Quat, b: Quat, t: number): Quat {
  let dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]
  const to: Quat = dot < 0 ? [-b[0], -b[1], -b[2], -b[3]] : b
  dot = Math.abs(dot)
  if (dot > 0.9995)
    return qnorm([
      a[0] + (to[0] - a[0]) * t,
      a[1] + (to[1] - a[1]) * t,
      a[2] + (to[2] - a[2]) * t,
      a[3] + (to[3] - a[3]) * t,
    ])
  const angle = Math.acos(dot)
  const sin = Math.sin(angle)
  const wa = Math.sin((1 - t) * angle) / sin
  const wb = Math.sin(t * angle) / sin
  return [
    a[0] * wa + to[0] * wb,
    a[1] * wa + to[1] * wb,
    a[2] * wa + to[2] * wb,
    a[3] * wa + to[3] * wb,
  ]
}

export function compose(t: Vec, q: Quat, s: Vec): Mat {
  const [x, y, z, w] = q
  const [sx, sy, sz] = s
  return [
    (1 - 2 * (y * y + z * z)) * sx,
    2 * (x * y + z * w) * sx,
    2 * (x * z - y * w) * sx,
    0,
    2 * (x * y - z * w) * sy,
    (1 - 2 * (x * x + z * z)) * sy,
    2 * (y * z + x * w) * sy,
    0,
    2 * (x * z + y * w) * sz,
    2 * (y * z - x * w) * sz,
    (1 - 2 * (x * x + y * y)) * sz,
    0,
    t[0],
    t[1],
    t[2],
    1,
  ]
}

const at = (m: Mat, index: number) => m[index] ?? 0

export function mmul(a: Mat, b: Mat): Mat {
  const out = new Array<number>(16).fill(0)
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++) {
      let sum = 0
      for (let k = 0; k < 4; k++) sum += at(a, k * 4 + r) * at(b, c * 4 + k)
      out[c * 4 + r] = sum
    }
  return out
}

export const positionOf = (m: Mat): Vec => [at(m, 12), at(m, 13), at(m, 14)]

/** The inverse of a rigid-plus-uniform-scale matrix: enough for a skeleton's parents. */
export function invertAffine(m: Mat): Mat {
  const scale2 = at(m, 0) ** 2 + at(m, 1) ** 2 + at(m, 2) ** 2 || 1
  const r = [0, 1, 2].map(c => [0, 1, 2].map(k => at(m, k * 4 + c) / scale2))
  const t = positionOf(m)
  const out = new Array<number>(16).fill(0)
  // The transpose over the scale squared: `r[c][k]` is row `c`, column `k` of the matrix.
  for (let c = 0; c < 3; c++) for (let k = 0; k < 3; k++) out[c * 4 + k] = r[c]?.[k] ?? 0
  for (let k = 0; k < 3; k++)
    out[12 + k] = -((r[0]?.[k] ?? 0) * t[0] + (r[1]?.[k] ?? 0) * t[1] + (r[2]?.[k] ?? 0) * t[2])
  out[15] = 1
  return out
}

export const transformPoint = (m: Mat, v: Vec): Vec => [
  at(m, 0) * v[0] + at(m, 4) * v[1] + at(m, 8) * v[2] + at(m, 12),
  at(m, 1) * v[0] + at(m, 5) * v[1] + at(m, 9) * v[2] + at(m, 13),
  at(m, 2) * v[0] + at(m, 6) * v[1] + at(m, 10) * v[2] + at(m, 14),
]

/** A glTF node's `matrix` as translation, rotation and scale (no shear, as glTF requires). */
export function decompose(m: Mat): { t: Vec; q: Quat; s: Vec } {
  const sx = Math.hypot(at(m, 0), at(m, 1), at(m, 2)) || 1
  const sy = Math.hypot(at(m, 4), at(m, 5), at(m, 6)) || 1
  const sz = Math.hypot(at(m, 8), at(m, 9), at(m, 10)) || 1
  const [m00, m10, m20] = [at(m, 0) / sx, at(m, 1) / sx, at(m, 2) / sx]
  const [m01, m11, m21] = [at(m, 4) / sy, at(m, 5) / sy, at(m, 6) / sy]
  const [m02, m12, m22] = [at(m, 8) / sz, at(m, 9) / sz, at(m, 10) / sz]
  const trace = m00 + m11 + m22
  let q: Quat
  if (trace > 0) {
    const s = 0.5 / Math.sqrt(trace + 1)
    q = [(m21 - m12) * s, (m02 - m20) * s, (m10 - m01) * s, 0.25 / s]
  } else if (m00 > m11 && m00 > m22) {
    const s = 2 * Math.sqrt(1 + m00 - m11 - m22)
    q = [0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s]
  } else if (m11 > m22) {
    const s = 2 * Math.sqrt(1 + m11 - m00 - m22)
    q = [(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s]
  } else {
    const s = 2 * Math.sqrt(1 + m22 - m00 - m11)
    q = [(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s]
  }
  return { t: positionOf(m), q: qnorm(q), s: [sx, sy, sz] }
}
