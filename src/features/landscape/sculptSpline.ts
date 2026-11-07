import { sampleOfWorldY } from '@/shared/domain/relief'
import { clamp } from '@/shared/numeric'
import { indexIn, sampleRect } from '@/runtime/terrainGeometry'
import type { SculptField } from './sculptField'

/**
 * Landscape splines laid into the terrain: a road or a river through control points, levelled
 * across its width to the curve's height, its sides blended into the ground over the side falloff
 * and its two ends over the end falloff, with the Ramp's cosine. The curve passes through every
 * point with automatic tangents (Catmull-Rom), its height eased the same way; each point has its
 * own width and side falloff, eased from one point to the next by a cosine.
 */

/** A control point as the curve reads it: where, how high, how wide, how soft its sides. */
export type SplineNode = { x: number; z: number; y: number; width: number; sideFalloff: number }

export type SplineShape = {
  /** Metres beyond each end over which it blends. */
  endFalloff: number
  /** Whether it may fill (Raise) and cut (Lower). */
  raise: boolean
  lower: boolean
}

/**
 * A point of the curve laid out: world x, z, its height, the metres travelled to it, its
 * half-width and its side falloff.
 */
export const SPLINE_STRIDE = 6
const STRIDE = SPLINE_STRIDE

/**
 * The curve through `points`, cut every `spacing` metres or less, `SPLINE_STRIDE` numbers a
 * point. The first and last points are mirrored to give the ends a tangent.
 */
export function splineCurve(points: readonly SplineNode[], spacing: number): Float64Array {
  if (points.length < 2) return new Float64Array(0)
  const at = (index: number) => nodeAt(points, index)
  const first = at(0)
  const parts: number[] = []
  let travelled = 0
  let px = first.x
  let pz = first.z
  parts.push(px, pz, first.y, 0, first.width / 2, first.sideFalloff)
  for (let segment = 0; segment < points.length - 1; segment++) {
    const p0 = at(segment - 1)
    const p1 = at(segment)
    const p2 = at(segment + 1)
    const p3 = at(segment + 2)
    const steps = Math.max(1, Math.ceil(Math.hypot(p2.x - p1.x, p2.z - p1.z) / spacing))
    for (let step = 1; step <= steps; step++) {
      const t = step / steps
      const x = catmullRom(p0.x, p1.x, p2.x, p3.x, t)
      const z = catmullRom(p0.z, p1.z, p2.z, p3.z, t)
      const y = catmullRom(p0.y, p1.y, p2.y, p3.y, t)
      const ease = 0.5 - 0.5 * Math.cos(t * Math.PI)
      travelled += Math.hypot(x - px, z - pz)
      parts.push(
        x,
        z,
        y,
        travelled,
        (p1.width + (p2.width - p1.width) * ease) / 2,
        p1.sideFalloff + (p2.sideFalloff - p1.sideFalloff) * ease,
      )
      px = x
      pz = z
    }
  }
  return Float64Array.from(parts)
}

/** The curve's length in metres, along its centre. */
export function splineLength(points: readonly SplineNode[]): number {
  const curve = splineCurve(points, 1)
  return curve.length > 0 ? (curve[curve.length - STRIDE + 3] ?? 0) : 0
}

const NOWHERE: SplineNode = { x: 0, z: 0, y: 0, width: 0, sideFalloff: 0 }

/** Point `index`, or past either end the first or last point mirrored, for the end tangents. */
function nodeAt(points: readonly SplineNode[], index: number): SplineNode {
  const last = points.length - 1
  const inside = index >= 0 && index <= last ? points[index] : undefined
  if (inside) return inside
  return index < 0 ? mirrored(points[0], points[1]) : mirrored(points[last], points[last - 1])
}

function mirrored(end: SplineNode | undefined, next: SplineNode | undefined): SplineNode {
  if (!end || !next) return end ?? next ?? NOWHERE
  return { ...end, x: 2 * end.x - next.x, z: 2 * end.z - next.z, y: 2 * end.y - next.y }
}

function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t
  return (
    0.5 *
    (2 * p1 +
      (p2 - p0) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (3 * p1 - p0 - 3 * p2 + p3) * t2 * t)
  )
}

/** A cosine blend from 1 at `inner` to 0 at `inner + span`. */
function blend(distance: number, inner: number, span: number): number {
  if (distance <= inner) return 1
  if (span <= 0 || distance >= inner + span) return 0
  return 0.5 + 0.5 * Math.cos(((distance - inner) / span) * Math.PI)
}

/**
 * Lays the spline into the field: each sample takes the height of the nearest point of the curve,
 * as much as its side and end blends allow. Each piece of the curve only visits the samples it
 * can reach, and the nearest piece wins. Returns the samples moved.
 */
export function splineOn(
  field: SculptField,
  points: readonly SplineNode[],
  shape: SplineShape,
): number {
  const { extent, step } = field
  const curve = splineCurve(points, Math.min(step.x, step.z))
  const count = curve.length / STRIDE
  const end = Math.max(shape.endFalloff, 0)
  /** How far from the centre point `i` of the curve reaches: its half-width and side falloff. */
  const reachOf = (i: number) =>
    Math.max(curve[i * STRIDE + 4] ?? 0, 0) + Math.max(curve[i * STRIDE + 5] ?? 0, 0)
  let reach = 0
  let minX = Infinity
  let maxX = -Infinity
  let minZ = Infinity
  let maxZ = -Infinity
  for (let i = 0; i < count; i++) {
    const x = curve[i * STRIDE] ?? 0
    const z = curve[i * STRIDE + 1] ?? 0
    reach = Math.max(reach, reachOf(i))
    minX = Math.min(minX, x)
    maxX = Math.max(maxX, x)
    minZ = Math.min(minZ, z)
    maxZ = Math.max(maxZ, z)
  }
  if (count < 2 || reach <= 0) return 0
  const margin = Math.max(reach, end)
  const rect = sampleRect(field, minX - margin, maxX + margin, minZ - margin, maxZ + margin)
  const area = (rect.maxX - rect.minX + 1) * (rect.maxZ - rect.minZ + 1)
  const nearest = new Float32Array(area).fill(Infinity)
  const piece = new Int32Array(area).fill(-1)
  const pieces = count - 1

  // Each piece of the curve, from point i to i + 1, offers itself to the samples around it.
  for (let i = 0; i < pieces; i++) {
    const ax = curve[i * STRIDE] ?? 0
    const az = curve[i * STRIDE + 1] ?? 0
    const bx = curve[(i + 1) * STRIDE] ?? 0
    const bz = curve[(i + 1) * STRIDE + 1] ?? 0
    const own = Math.max(reachOf(i), reachOf(i + 1))
    const around = i === 0 || i === pieces - 1 ? Math.max(own, end) : own
    const near = sampleRect(
      field,
      Math.min(ax, bx) - around,
      Math.max(ax, bx) + around,
      Math.min(az, bz) - around,
      Math.max(az, bz) + around,
    )
    const dx = bx - ax
    const dz = bz - az
    const long = dx * dx + dz * dz
    for (let sz = near.minZ; sz <= near.maxZ; sz++) {
      const wz = extent.origin.z + sz * step.z
      for (let sx = near.minX; sx <= near.maxX; sx++) {
        const wx = extent.origin.x + sx * step.x
        const t = long > 0 ? clamp(((wx - ax) * dx + (wz - az) * dz) / long, 0, 1) : 0
        const distance = Math.hypot(wx - (ax + dx * t), wz - (az + dz * t))
        if (distance > around) continue
        const at = indexIn(rect, sx, sz)
        if (distance < (nearest[at] ?? Infinity)) {
          nearest[at] = distance
          piece[at] = i
        }
      }
    }
  }

  const total = curve[(count - 1) * STRIDE + 3] ?? 0
  let moved = 0
  for (let sz = rect.minZ; sz <= rect.maxZ; sz++) {
    const wz = extent.origin.z + sz * step.z
    for (let sx = rect.minX; sx <= rect.maxX; sx++) {
      const i = piece[indexIn(rect, sx, sz)] ?? -1
      if (i < 0) continue
      const wx = extent.origin.x + sx * step.x
      const ax = curve[i * STRIDE] ?? 0
      const az = curve[i * STRIDE + 1] ?? 0
      const dx = (curve[(i + 1) * STRIDE] ?? 0) - ax
      const dz = (curve[(i + 1) * STRIDE + 1] ?? 0) - az
      const long = Math.max(dx * dx + dz * dz, 1e-12)
      const length = Math.sqrt(long)
      // Unclamped past the first and last points: beyond an end is the end falloff's ground.
      const t = clamp(
        ((wx - ax) * dx + (wz - az) * dz) / long,
        i === 0 ? -Infinity : 0,
        i === pieces - 1 ? Infinity : 1,
      )
      const across = Math.hypot(wx - (ax + dx * t), wz - (az + dz * t))
      const from = curve[i * STRIDE + 3] ?? 0
      const past = Math.max(-(from + t * length), from + t * length - total, 0)
      const u = clamp(t, 0, 1)
      const lerp = (offset: number) =>
        (curve[i * STRIDE + offset] ?? 0) * (1 - u) + (curve[(i + 1) * STRIDE + offset] ?? 0) * u
      const alpha = blend(across, Math.max(lerp(4), 0), Math.max(lerp(5), 0)) * blend(past, 0, end)
      if (alpha <= 0) continue
      const y = lerp(2)
      const here = field.read(sx, sz)
      const delta = (sampleOfWorldY(y, extent.elevation) - here) * alpha
      if (delta === 0 || (delta > 0 && !shape.raise) || (delta < 0 && !shape.lower)) continue
      field.deltas.add(sx, sz, delta)
      moved++
    }
  }
  return moved
}

/**
 * Dabs along the curve, `every` metres apart: where a spline paints its layer, each as wide as
 * the road is there (its half-width and side falloff).
 */
export function splineDabs(
  points: readonly SplineNode[],
  every: number,
): { x: number; z: number; half: number; side: number }[] {
  const curve = splineCurve(points, every)
  const dabs: { x: number; z: number; half: number; side: number }[] = []
  for (let i = 0; i < curve.length; i += STRIDE)
    dabs.push({
      x: curve[i] ?? 0,
      z: curve[i + 1] ?? 0,
      half: curve[i + 4] ?? 0,
      side: curve[i + 5] ?? 0,
    })
  return dabs
}

/**
 * Where a point of the curve nearest (x, z) lies, as the index of the control point it follows
 * and its distance from the centre line: a press on a road inserts a control point there.
 */
export function nearestOnSpline(
  points: readonly SplineNode[],
  x: number,
  z: number,
): { after: number; distance: number } | null {
  if (points.length < 2) return null
  let best: { after: number; distance: number } | null = null
  for (let segment = 0; segment < points.length - 1; segment++) {
    const p0 = nodeAt(points, segment - 1)
    const p1 = nodeAt(points, segment)
    const p2 = nodeAt(points, segment + 1)
    const p3 = nodeAt(points, segment + 2)
    const steps = Math.max(1, Math.ceil(Math.hypot(p2.x - p1.x, p2.z - p1.z) / 0.5))
    let ax = p1.x
    let az = p1.z
    for (let step = 1; step <= steps; step++) {
      const bx = catmullRom(p0.x, p1.x, p2.x, p3.x, step / steps)
      const bz = catmullRom(p0.z, p1.z, p2.z, p3.z, step / steps)
      const dx = bx - ax
      const dz = bz - az
      const long = dx * dx + dz * dz
      const t = long > 0 ? clamp(((x - ax) * dx + (z - az) * dz) / long, 0, 1) : 0
      const distance = Math.hypot(x - (ax + dx * t), z - (az + dz * t))
      if (!best || distance < best.distance) best = { after: segment, distance }
      ax = bx
      az = bz
    }
  }
  return best
}
