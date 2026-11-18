import type { Actor, Level } from '@/model/level'
import { halfExtentsOf } from '@/model/playerGround'
import { clamp } from '@shared/numeric'
import { cross, DEG, distance, length, sub, type V3 } from '@shared/vec3'
import {
  apply,
  boxAround,
  fromEuler,
  multiply,
  transformNormal,
  transformPoint,
  type Affine,
  type Mat3,
  type WorldBox,
} from './foliageMath'

/**
 * The foliage trace down onto the editor's static meshes: the level's box, sphere, cylinder and
 * plane actors, whose surface is known from the document without the engine. A compiled model's
 * triangles live in the engine's pages, read at once only by its own queries (`world.raycastNow`,
 * `model.surface()`), not used here yet, so a brush does not land on one.
 */

/** Where a trace met a mesh, and which actor's: the component Average Normal keeps to. */
type StaticHit = { y: number; normal: V3; actorId: string }

type Collider = {
  actorId: string
  shape: 'box' | 'sphere' | 'cylinder' | 'plane'
  /** Half the shape's extent on each of its own axes. */
  half: V3
  world: Affine
  inverse: Affine
  bounds: WorldBox
  /** Drawn see-through: skipped unless the Translucent filter is on. */
  translucent: boolean
}

const IDENTITY: Affine = { m: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: { x: 0, y: 0, z: 0 } }
const UNIT: V3 = { x: 1, y: 1, z: 1 }

const compose = (parent: Affine, child: Affine): Affine => ({
  m: multiply(parent.m, child.m),
  t: transformPoint(parent, child.t),
})

function local(actor: Actor): Affine {
  const [px, py, pz] = actor.transform.position
  const [rx, ry, rz] = actor.transform.rotation
  const [sx, sy, sz] = actor.transform.scale
  const r = fromEuler({ x: rx * DEG, y: ry * DEG, z: rz * DEG })
  return {
    m: [
      r[0] * sx,
      r[1] * sy,
      r[2] * sz,
      r[3] * sx,
      r[4] * sy,
      r[5] * sz,
      r[6] * sx,
      r[7] * sy,
      r[8] * sz,
    ],
    t: { x: px, y: py, z: pz },
  }
}

const isTraceable = (shape: string): shape is Collider['shape'] =>
  shape === 'box' || shape === 'sphere' || shape === 'cylinder' || shape === 'plane'

function inverted({ m, t }: Affine): Affine | null {
  const [a, b, c, d, e, f, g, h, i] = m
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g)
  if (Math.abs(det) < 1e-12) return null
  const inv: Mat3 = [
    (e * i - f * h) / det,
    (c * h - b * i) / det,
    (b * f - c * e) / det,
    (f * g - d * i) / det,
    (a * i - c * g) / det,
    (c * d - a * f) / det,
    (d * h - e * g) / det,
    (b * g - a * h) / det,
    (a * e - b * d) / det,
  ]
  const back = apply(inv, t)
  return { m: inv, t: { x: -back.x, y: -back.y, z: -back.z } }
}

/**
 * The traceable meshes of a level, with what a trace needs of each. `translucent` says which
 * actors are drawn see-through; absent, their own material alone decides (`ownTranslucency`).
 */
export function staticColliders(
  level: Level,
  translucent: (actor: Extract<Actor, { kind: 'mesh' }>) => boolean = ownTranslucency,
): readonly Collider[] {
  const byId = new Map(level.actors.map(actor => [actor.id, actor]))
  const worldOf = (actor: Actor, depth = 0): Affine => {
    const parent = actor.parentId ? byId.get(actor.parentId) : undefined
    const own = local(actor)
    return parent && depth < 64 ? compose(worldOf(parent, depth + 1), own) : compose(IDENTITY, own)
  }
  const out: Collider[] = []
  for (const actor of level.actors) {
    if (actor.kind !== 'mesh' || !actor.visible || !isTraceable(actor.shape)) continue
    const [x, y, z] = halfExtentsOf(actor)
    const half = { x, y, z }
    const world = worldOf(actor)
    const inverse = inverted(world)
    if (!inverse) continue
    out.push({
      actorId: actor.id,
      shape: actor.shape,
      half,
      world,
      inverse,
      bounds: boxAround({ min: { x: -x, y: -y, z: -z }, max: half }, world.m, UNIT, world.t),
      translucent: translucent(actor),
    })
  }
  return out
}

/** Whether a mesh's own material draws see-through, as `materialParams.ts` decides it. */
export function ownTranslucency(actor: Extract<Actor, { kind: 'mesh' }>): boolean {
  return actor.material.kind === 'shadow' || (actor.material.opacity ?? 1) < 1
}

/**
 * Whether a box overlaps one of the scene's meshes, each mesh
 * read by the box that bounds it: a slanted mesh blocks a little more than its own surface.
 */
export function boxBlocked(colliders: readonly Pick<Collider, 'bounds'>[], box: WorldBox): boolean {
  return colliders.some(
    ({ bounds }) =>
      box.min.x < bounds.max.x &&
      box.max.x > bounds.min.x &&
      box.min.y < bounds.max.y &&
      box.max.y > bounds.min.y &&
      box.min.z < bounds.max.z &&
      box.max.z > bounds.min.z,
  )
}

/**
 * The highest surface of the colliders under (x, z), seen from above; a see-through one only with
 * `translucent`; with the Translucent filter off, the trace goes through it.
 */
export function traceStatic(
  colliders: readonly Collider[],
  x: number,
  z: number,
  translucent = false,
): StaticHit | null {
  let best: StaticHit | null = null
  for (const collider of colliders) {
    const { bounds } = collider
    if (collider.translucent && !translucent) continue
    if (x < bounds.min.x || x > bounds.max.x || z < bounds.min.z || z > bounds.max.z) continue
    const hit = traceOne(collider, x, z)
    if (hit && (!best || hit.y > best.y)) best = hit
  }
  return best
}

/** A vertical ray from far above, in the collider's own space, where each shape is simple. */
function traceOne(collider: Collider, x: number, z: number): StaticHit | null {
  const TOP = 1e5
  const origin = transformPoint(collider.inverse, { x, y: TOP, z })
  const direction = apply(collider.inverse.m, { x: 0, y: -1, z: 0 })
  const found = intersect(collider, origin, direction)
  if (!found) return null
  const point = {
    x: origin.x + direction.x * found.t,
    y: origin.y + direction.y * found.t,
    z: origin.z + direction.z * found.t,
  }
  let normal = transformNormal(collider.inverse.m, found.normal)
  if (normal.y < 0) normal = { x: -normal.x, y: -normal.y, z: -normal.z }
  return { y: transformPoint(collider.world, point).y, normal, actorId: collider.actorId }
}

/** A face of a mesh in the world, which the paint bucket fills. */
export type ActorTriangle = { a: V3; b: V3; c: V3; normal: V3; area: number }

/**
 * What Fill covers of a box or plane actor (`fillTriangles` spreads instances over its triangles):
 * the box's six faces, or the plane's one, which faces its +Z, each as two triangles in the world;
 * and whether a point lies on it, within `tolerance` metres, for Shift+Fill. Null for any other
 * shape, whose surface Fill does not cover.
 */
export function actorSurface(
  colliders: readonly Collider[],
  actorId: string,
): { triangles: ActorTriangle[]; holds(point: V3, tolerance: number): boolean } | null {
  const collider = colliders.find(one => one.actorId === actorId)
  if (!collider || (collider.shape !== 'box' && collider.shape !== 'plane')) return null
  const { half } = collider
  const toWorld = (p: V3): V3 => transformPoint(collider.world, p)
  // Each face in the shape's own space: its centre, its outward normal, two half-axes across it.
  const AXES: (keyof V3)[] = ['x', 'y', 'z']
  const faces: { centre: V3; normal: V3; u: V3; v: V3 }[] =
    collider.shape === 'plane'
      ? [
          {
            centre: { x: 0, y: 0, z: 0 },
            normal: { x: 0, y: 0, z: 1 },
            u: { x: half.x, y: 0, z: 0 },
            v: { x: 0, y: half.y, z: 0 },
          },
        ]
      : AXES.flatMap(axis =>
          [1, -1].map(sign => {
            const [first = 'x', second = 'y'] = AXES.filter(other => other !== axis)
            const centre = { x: 0, y: 0, z: 0 }
            const normal = { x: 0, y: 0, z: 0 }
            const u = { x: 0, y: 0, z: 0 }
            const v = { x: 0, y: 0, z: 0 }
            centre[axis] = sign * half[axis]
            normal[axis] = sign
            u[first] = half[first]
            v[second] = half[second]
            return { centre, normal, u, v }
          }),
        )
  const triangles: ActorTriangle[] = []
  for (const { centre, normal: n, u, v } of faces) {
    const corner = (su: number, sv: number) =>
      toWorld({
        x: centre.x + u.x * su + v.x * sv,
        y: centre.y + u.y * su + v.y * sv,
        z: centre.z + u.z * su + v.z * sv,
      })
    const out = transformNormal(collider.inverse.m, n)
    const quad = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)]
    for (const [i, j, k] of [
      [0, 1, 2],
      [0, 2, 3],
    ] satisfies [number, number, number][]) {
      const p = quad[i]
      const q = quad[j]
      const r = quad[k]
      if (!p || !q || !r) continue
      const area = length(cross(sub(q, p), sub(r, p))) / 2
      if (area > 1e-9) triangles.push({ a: p, b: q, c: r, normal: out, area })
    }
  }
  return {
    triangles,
    holds(point, tolerance) {
      const p = transformPoint(collider.inverse, point)
      const nearest = toWorld({
        x: clamp(p.x, -half.x, half.x),
        y: clamp(p.y, -half.y, half.y),
        z: clamp(p.z, -half.z, half.z),
      })
      return distance(nearest, point) <= tolerance
    },
  }
}

function intersect(collider: Collider, o: V3, d: V3): { t: number; normal: V3 } | null {
  const { x: a, y: b } = collider.half
  if (collider.shape === 'box') return slab(o, d, collider.half)
  if (collider.shape === 'sphere') {
    const qa = d.x * d.x + d.y * d.y + d.z * d.z
    const qb = 2 * (o.x * d.x + o.y * d.y + o.z * d.z)
    const qc = o.x * o.x + o.y * o.y + o.z * o.z - a * a
    const disc = qb * qb - 4 * qa * qc
    if (disc < 0) return null
    const t = (-qb - Math.sqrt(disc)) / (2 * qa)
    if (t < 0) return null
    return { t, normal: { x: o.x + d.x * t, y: o.y + d.y * t, z: o.z + d.z * t } }
  }
  if (collider.shape === 'plane') {
    // The engine's plane stands in its XY plane, facing +Z.
    if (Math.abs(d.z) < 1e-12) return null
    const t = -o.z / d.z
    const px = o.x + d.x * t
    const py = o.y + d.y * t
    if (t < 0 || Math.abs(px) > a || Math.abs(py) > b) return null
    return { t, normal: { x: 0, y: 0, z: 1 } }
  }
  // Cylinder about Y: the side, then the two caps, the nearest hit kept.
  let best: { t: number; normal: V3 } | null = null
  const qa = d.x * d.x + d.z * d.z
  if (qa > 1e-12) {
    const qb = 2 * (o.x * d.x + o.z * d.z)
    const qc = o.x * o.x + o.z * o.z - a * a
    const disc = qb * qb - 4 * qa * qc
    if (disc >= 0) {
      const t = (-qb - Math.sqrt(disc)) / (2 * qa)
      const y = o.y + d.y * t
      if (t >= 0 && Math.abs(y) <= b)
        best = { t, normal: { x: o.x + d.x * t, y: 0, z: o.z + d.z * t } }
    }
  }
  if (Math.abs(d.y) > 1e-12)
    for (const cap of [b, -b]) {
      const t = (cap - o.y) / d.y
      const px = o.x + d.x * t
      const pz = o.z + d.z * t
      if (t >= 0 && px * px + pz * pz <= a * a && (!best || t < best.t))
        best = { t, normal: { x: 0, y: Math.sign(cap), z: 0 } }
    }
  return best
}

function slab(o: V3, d: V3, half: V3): { t: number; normal: V3 } | null {
  let near = -Infinity
  let far = Infinity
  let normal: V3 = { x: 0, y: 1, z: 0 }
  for (const axis of ['x', 'y', 'z'] satisfies (keyof V3)[]) {
    if (Math.abs(d[axis]) < 1e-12) {
      if (Math.abs(o[axis]) > half[axis]) return null
      continue
    }
    const t1 = (-half[axis] - o[axis]) / d[axis]
    const t2 = (half[axis] - o[axis]) / d[axis]
    const enter = Math.min(t1, t2)
    if (enter > near) {
      near = enter
      normal = { x: 0, y: 0, z: 0 }
      normal[axis] = t1 < t2 ? -1 : 1
    }
    far = Math.min(far, Math.max(t1, t2))
  }
  if (near > far || far < 0) return null
  return { t: Math.max(near, 0), normal }
}
