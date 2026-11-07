import { clamp } from '../numeric'
import type { HeightmapSamples } from './heightmap'
import { containsXZ, texelStep, worldY, type ReliefExtent, type ReliefRead } from './relief'

/**
 * Where a ray meets a terrain, computed from its samples rather than asked of the GPU: a brush
 * needs the answer on the pointer event that decides whether the press sculpts or orbits, and the
 * engine's ray query answers a frame later. Bilinear like `getHeightAt`, which the studio reads.
 */

export type ReliefSurfaceRead = {
  samples: HeightmapSamples
  extent: ReliefExtent
  /** Combined base + edits, in sample space (`reliefReader`). */
  read: ReliefRead
  /** Lowest and highest world Y the surface reaches. */
  range: { min: number; max: number }
}

export type Point3 = { x: number; y: number; z: number }

/** World Y at (x, z) on the surface, or null outside it. */
export function surfaceHeightAt(surface: ReliefSurfaceRead, x: number, z: number): number | null {
  const { samples, extent, read } = surface
  if (!containsXZ(extent, x, z)) return null
  const step = texelStep(extent.size, samples)
  const tx = (x - extent.origin.x) / step.x
  const tz = (z - extent.origin.z) / step.z
  const lastX = samples.width - 1
  const lastZ = samples.height - 1
  const x0 = clamp(Math.floor(tx), 0, lastX)
  const z0 = clamp(Math.floor(tz), 0, lastZ)
  const x1 = Math.min(x0 + 1, lastX)
  const z1 = Math.min(z0 + 1, lastZ)
  const fx = tx - x0
  const fz = tz - z0
  const near = read(x0, z0) + (read(x1, z0) - read(x0, z0)) * fx
  const far = read(x0, z1) + (read(x1, z1) - read(x0, z1)) * fx
  return worldY(near + (far - near) * fz, extent.elevation)
}

/**
 * The first point of the surface along the ray, within `reach`: marched at half a texel inside the
 * terrain's box, then refined by halving. A grazing ray that dips under a crest between two steps
 * can miss it; half a texel keeps that below what a pointer can aim at.
 */
export function rayHitSurface(
  surface: ReliefSurfaceRead,
  origin: Point3,
  direction: Point3,
  reach: number,
): (Point3 & { distance: number }) | null {
  const length = Math.hypot(direction.x, direction.y, direction.z)
  if (!(length > 0)) return null
  const d = { x: direction.x / length, y: direction.y / length, z: direction.z / length }
  const span = boxSpan(surface, origin, d)
  if (!span) return null
  const enter = Math.max(span.enter, 0)
  const exit = Math.min(span.exit, reach)
  if (enter > exit) return null
  const step = texelStep(surface.extent.size, surface.samples)
  const stride = Math.max(Math.min(step.x, step.z) / 2, 1e-4)
  const above = (t: number): boolean => {
    const x = origin.x + d.x * t
    const z = origin.z + d.z * t
    const height = surfaceHeightAt(surface, x, z)
    return height === null || origin.y + d.y * t > height
  }
  if (!above(enter)) return pointAt(origin, d, enter)
  let before = enter
  for (let t = enter + stride; t <= exit + stride; t += stride) {
    const at = Math.min(t, exit)
    if (above(at)) {
      before = at
      if (at === exit) break
      continue
    }
    let low = before
    let high = at
    for (let pass = 0; pass < 20; pass++) {
      const middle = (low + high) / 2
      if (above(middle)) low = middle
      else high = middle
    }
    return pointAt(origin, d, high)
  }
  return null
}

function pointAt(origin: Point3, d: Point3, t: number): Point3 & { distance: number } {
  return { x: origin.x + d.x * t, y: origin.y + d.y * t, z: origin.z + d.z * t, distance: t }
}

/** Slab test against the terrain's box, a hair taller than its heights. */
function boxSpan(
  surface: ReliefSurfaceRead,
  origin: Point3,
  d: Point3,
): { enter: number; exit: number } | null {
  const { extent, range } = surface
  const min = { x: extent.origin.x, y: range.min - 1e-3, z: extent.origin.z }
  const max = {
    x: extent.origin.x + extent.size.x,
    y: range.max + 1e-3,
    z: extent.origin.z + extent.size.z,
  }
  let enter = -Infinity
  let exit = Infinity
  for (const axis of ['x', 'y', 'z'] satisfies (keyof Point3)[]) {
    const o = origin[axis]
    const v = d[axis]
    if (Math.abs(v) < 1e-12) {
      if (o < min[axis] || o > max[axis]) return null
      continue
    }
    const a = (min[axis] - o) / v
    const b = (max[axis] - o) / v
    enter = Math.max(enter, Math.min(a, b))
    exit = Math.min(exit, Math.max(a, b))
  }
  return enter <= exit ? { enter, exit } : null
}
