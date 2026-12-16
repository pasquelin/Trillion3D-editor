import { eulerFromRotationMatrix } from '#engine/packages/math/src/matrix/euler.ts'
import { clamp } from '@shared/numeric'
import { DEG, normalize, type V3 } from '@shared/vec3'

/**
 * The few rotations the foliage tools build: an instance's rotation (yaw, then pitch, then the
 * alignment to the ground) as XYZ Euler angles, the order the engine's `rotation` reads.
 */

/** Row-major 3×3. */
export type Mat3 = [number, number, number, number, number, number, number, number, number]

const UP: V3 = { x: 0, y: 1, z: 0 }

export function multiply(a: Mat3, b: Mat3): Mat3 {
  const out: Mat3 = [0, 0, 0, 0, 0, 0, 0, 0, 0]
  for (let row = 0; row < 3; row++)
    for (let column = 0; column < 3; column++)
      out[row * 3 + column] =
        a[row * 3] * b[column] + a[row * 3 + 1] * b[3 + column] + a[row * 3 + 2] * b[6 + column]
  return out
}

export function apply(m: Mat3, v: V3): V3 {
  return {
    x: m[0] * v.x + m[1] * v.y + m[2] * v.z,
    y: m[3] * v.x + m[4] * v.y + m[5] * v.z,
    z: m[6] * v.x + m[7] * v.y + m[8] * v.z,
  }
}

/** A turn and stretch, then a move: how a shape's own space sits in the world. */
export type Affine = { m: Mat3; t: V3 }

export function transformPoint({ m, t }: Affine, p: V3): V3 {
  const q = apply(m, p)
  return { x: q.x + t.x, y: q.y + t.y, z: q.z + t.z }
}

/** A normal through the inverse transpose, so a stretched shape keeps its faces square to it. */
export function transformNormal(inverse: Mat3, n: V3): V3 {
  return normalize({
    x: inverse[0] * n.x + inverse[3] * n.y + inverse[6] * n.z,
    y: inverse[1] * n.x + inverse[4] * n.y + inverse[7] * n.z,
    z: inverse[2] * n.x + inverse[5] * n.y + inverse[8] * n.z,
  })
}

/** A box in the world, axis-aligned. */
export type WorldBox = { min: V3; max: V3 }

/** A rectangle of the ground, by its edges: a terrain or a volume to fill. */
export type Area = { minX: number; minZ: number; maxX: number; maxZ: number }

/** The edges of a corner-and-extent rectangle (a terrain, a volume). */
export const areaOf = ({
  origin,
  size,
}: {
  origin: { x: number; z: number }
  size: { x: number; z: number }
}): Area => ({
  minX: origin.x,
  minZ: origin.z,
  maxX: origin.x + size.x,
  maxZ: origin.z + size.z,
})

/** Whether (x, z) lies on the area, edges included. */
export const inArea = (area: Area, x: number, z: number): boolean =>
  x >= area.minX && x <= area.maxX && z >= area.minZ && z <= area.maxZ

const AXES: readonly (keyof V3)[] = ['x', 'y', 'z']

export const emptyBox = (): WorldBox => ({
  min: { x: Infinity, y: Infinity, z: Infinity },
  max: { x: -Infinity, y: -Infinity, z: -Infinity },
})

/**
 * The world box round `box` scaled, turned by `rotation` and moved to `at`: its eight corners
 * carried, `into` grown to hold them.
 */
export function boxAround(
  box: WorldBox,
  rotation: Mat3,
  scale: V3,
  at: V3,
  into: WorldBox = emptyBox(),
): WorldBox {
  for (const cx of [box.min.x, box.max.x])
    for (const cy of [box.min.y, box.max.y])
      for (const cz of [box.min.z, box.max.z]) {
        const p = apply(rotation, { x: cx * scale.x, y: cy * scale.y, z: cz * scale.z })
        for (const axis of AXES) {
          into.min[axis] = Math.min(into.min[axis], p[axis] + at[axis])
          into.max[axis] = Math.max(into.max[axis], p[axis] + at[axis])
        }
      }
  return into
}

export function aroundX(angle: number): Mat3 {
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  return [1, 0, 0, 0, c, -s, 0, s, c]
}

export function aroundY(angle: number): Mat3 {
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  return [c, 0, s, 0, 1, 0, -s, 0, c]
}

function aroundZ(angle: number): Mat3 {
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  return [c, -s, 0, s, c, 0, 0, 0, 1]
}

/** The matrix of XYZ Euler angles: Rx · Ry · Rz, as the engine composes `rotation`. */
export function fromEuler(e: V3): Mat3 {
  return multiply(multiply(aroundX(e.x), aroundY(e.y)), aroundZ(e.z))
}

/** `toEuler`'s column-major matrix and the engine's answer, reused: no buffer made per instance. */
const COLUMNS = Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1)
const ANGLES = new Float64Array(3)

/** The XYZ Euler angles of a rotation matrix, read by the engine from its column-major form. */
export function toEuler(m: Mat3): V3 {
  for (let row = 0; row < 3; row += 1)
    for (let column = 0; column < 3; column += 1) COLUMNS[column * 4 + row] = m[row * 3 + column]
  eulerFromRotationMatrix(ANGLES, COLUMNS)
  return { x: ANGLES[0], y: ANGLES[1], z: ANGLES[2] }
}

/** Degrees between `normal` and straight up. */
export function tiltOf(normal: V3): number {
  return Math.acos(clamp(normalize(normal).y, -1, 1)) / DEG
}

/**
 * The shortest turn from up to `normal`, its tilt held under `maxAngle` degrees when that is above
 * zero: a type aligned to the ground never leans further than its Align Max Angle.
 */
export function alignedTo(normal: V3, maxAngle: number): Mat3 {
  let n = normalize(normal)
  if (maxAngle > 0 && tiltOf(n) > maxAngle) {
    const horizontal = Math.hypot(n.x, n.z) || 1
    const tilt = maxAngle * DEG
    n = {
      x: (n.x / horizontal) * Math.sin(tilt),
      y: Math.cos(tilt),
      z: (n.z / horizontal) * Math.sin(tilt),
    }
  }
  const sine = Math.hypot(n.x, n.z)
  if (sine < 1e-9) return n.y >= 0 ? [1, 0, 0, 0, 1, 0, 0, 0, 1] : [1, 0, 0, 0, -1, 0, 0, 0, -1]
  // Rodrigues about the axis up × n.
  const kx = n.z / sine
  const kz = -n.x / sine
  const c = clamp(n.y, -1, 1)
  const rest = 1 - c
  return [
    c + kx * kx * rest,
    -kz * sine,
    kx * kz * rest,
    kz * sine,
    c,
    -kx * sine,
    kx * kz * rest,
    kx * sine,
    c + kz * kz * rest,
  ]
}

/** Where an instance's own up points, from its Euler angles. */
export function upOf(euler: V3): V3 {
  return apply(fromEuler(euler), UP)
}

/** The heading of an instance: the yaw its forward axis shows from above, in radians. */
export function yawOf(euler: V3): number {
  const forward = apply(fromEuler(euler), { x: 0, y: 0, z: 1 })
  return Math.atan2(forward.x, forward.z)
}
