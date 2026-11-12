/**
 * Vectors and quaternions on plain `{ x, y, z }` and `{ x, y, z, w }` numbers: the shape the
 * engine's own classes carry, so a value read off an object goes in as it is, and a test needs no
 * engine. A skeleton's arrays, as glTF stores them, have theirs in `runtime/animation/quat.ts`.
 */

export type V3 = { x: number; y: number; z: number }
export type Quat = { x: number; y: number; z: number; w: number }

/** Degrees to radians: the level stores its rotations in degrees. */
export const DEG = Math.PI / 180
/** Radians to degrees. */
export const TO_DEGREES = 180 / Math.PI

/** Three finite numbers: a point, a way or a size written `[x, y, z]`. */
export const isTriple = (value: unknown): value is [number, number, number] =>
  Array.isArray(value) && value.length === 3 && value.every(Number.isFinite)

const v3 = (x: number, y: number, z: number): V3 => ({ x, y, z })
export const add = (a: V3, b: V3): V3 => v3(a.x + b.x, a.y + b.y, a.z + b.z)
export const sub = (a: V3, b: V3): V3 => v3(a.x - b.x, a.y - b.y, a.z - b.z)
export const scale = (a: V3, s: number): V3 => v3(a.x * s, a.y * s, a.z * s)
export const dot = (a: V3, b: V3): number => a.x * b.x + a.y * b.y + a.z * b.z
export const cross = (a: V3, b: V3): V3 =>
  v3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x)
export const length = (a: V3): number => Math.hypot(a.x, a.y, a.z)
export const distance = (a: V3, b: V3): number => length(sub(a, b))
export function normalize(a: V3): V3 {
  const l = length(a)
  return l > 0 ? scale(a, 1 / l) : v3(0, 0, 0)
}

export function fromAxisAngle(axis: V3, angle: number): Quat {
  const s = Math.sin(angle / 2)
  return { x: axis.x * s, y: axis.y * s, z: axis.z * s, w: Math.cos(angle / 2) }
}

/** `a * b`, which applies `b` first, as three.js's `multiply` does. */
export function multiply(a: Quat, b: Quat): Quat {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  }
}

/** The inverse of a unit quaternion. */
export const conjugate = (q: Quat): Quat => ({ x: -q.x, y: -q.y, z: -q.z, w: q.w })

/** `v` turned by `q`, written out: it runs per voice and per wheel every frame. */
export function rotate(v: V3, q: Quat): V3 {
  // t = 2 (q.xyz × v); v' = v + w t + q.xyz × t
  const tx = 2 * (q.y * v.z - q.z * v.y)
  const ty = 2 * (q.z * v.x - q.x * v.z)
  const tz = 2 * (q.x * v.y - q.y * v.x)
  return {
    x: v.x + q.w * tx + (q.y * tz - q.z * ty),
    y: v.y + q.w * ty + (q.z * tx - q.x * tz),
    z: v.z + q.w * tz + (q.x * ty - q.y * tx),
  }
}
