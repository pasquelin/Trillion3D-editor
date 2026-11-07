/**
 * The rails ADS lays its circuit along: a closed Bézier run through marks, with Catmull-Rom
 * tangents (`bezierPathOf`), read by arc length as three.js's `CurvePath` reads it, and the
 * mitred offsets its kerbs and barriers are drawn from (`offsetRun`). Plain arithmetic.
 */

export type Point = { x: number; y: number; z: number }

/** A third of the way to the neighbour: ADS's `SMOOTH_REACH`. */
const SMOOTH_REACH = 1 / 6
/** Samples per span for the arc-length table: millimetres on a 26 m span. */
const STEPS = 400
/** ADS's ribbon `MITER_LIMIT`. */
const MITER_LIMIT = 4

export type Curve = {
  readonly length: number
  /** The point `u` of the way along, by arc length, 0 to 1. */
  at(u: number): Point
}

const cubic = (p0: number, p1: number, p2: number, p3: number, t: number): number => {
  const s = 1 - t
  return s * s * s * p0 + 3 * s * s * t * p1 + 3 * s * t * t * p2 + t * t * t * p3
}

/** A closed Bézier run through `points`, each anchor's tangents a sixth of its neighbours' span. */
export function closedCurve(points: readonly Point[]): Curve {
  const count = points.length
  const point = (at: number): Point =>
    points[((at % count) + count) % count] ?? { x: 0, y: 0, z: 0 }
  const reach = (at: number): Point => {
    const before = point(at - 1)
    const after = point(at + 1)
    return {
      x: (after.x - before.x) * SMOOTH_REACH,
      y: (after.y - before.y) * SMOOTH_REACH,
      z: (after.z - before.z) * SMOOTH_REACH,
    }
  }
  const spans = Array.from({ length: count }, (_, at) => {
    const from = point(at)
    const to = point(at + 1)
    const out = reach(at)
    const back = reach(at + 1)
    return [
      from,
      { x: from.x + out.x, y: from.y + out.y, z: from.z + out.z },
      { x: to.x - back.x, y: to.y - back.y, z: to.z - back.z },
      to,
    ]
  })
  const sample = (span: number, t: number): Point => {
    const [a, b, c, d] = spans[span] ?? []
    if (!a || !b || !c || !d) return { x: 0, y: 0, z: 0 }
    return {
      x: cubic(a.x, b.x, c.x, d.x, t),
      y: cubic(a.y, b.y, c.y, d.y, t),
      z: cubic(a.z, b.z, c.z, d.z, t),
    }
  }

  const lengths: number[] = [0]
  let previous = sample(0, 0)
  for (let span = 0; span < count; span++)
    for (let step = 1; step <= STEPS; step++) {
      const next = sample(span, step / STEPS)
      lengths.push((lengths[lengths.length - 1] ?? 0) + distance(previous, next))
      previous = next
    }
  const total = lengths[lengths.length - 1] ?? 0

  return {
    length: total,
    at(u) {
      const wanted = (((u % 1) + 1) % 1) * total
      let low = 0
      let high = lengths.length - 1
      while (high - low > 1) {
        const middle = (low + high) >> 1
        if ((lengths[middle] ?? 0) < wanted) low = middle
        else high = middle
      }
      const from = lengths[low] ?? 0
      const to = lengths[high] ?? from
      const share = to > from ? (wanted - from) / (to - from) : 0
      const index = low + share
      const span = Math.min(count - 1, Math.floor(index / STEPS))
      return sample(span, (index - span * STEPS) / STEPS)
    },
  }
}

const distance = (a: Point, b: Point): number => Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z)

/** ADS's `sampledRun` of a closed path: `segments` points evenly spaced along it. */
export function sampled(curve: Curve, segments: number): Point[] {
  return Array.from({ length: segments }, (_, at) => curve.at(at / segments))
}

/** ADS's `turnRadiusAt`: the circle through three samples `reach` apart, in plan. */
export function turnRadiusAt(run: readonly Point[], at: number, reach: number): number {
  const before = run[(at - reach + run.length) % run.length]
  const here = run[at]
  const after = run[(at + reach) % run.length]
  if (!before || !here || !after) return Infinity
  const area =
    Math.abs(
      (here.x - before.x) * (after.z - before.z) - (after.x - before.x) * (here.z - before.z),
    ) / 2
  if (area < 1e-9) return Infinity
  return (
    (Math.hypot(here.x - before.x, here.z - before.z) *
      Math.hypot(after.x - here.x, after.z - here.z) *
      Math.hypot(after.x - before.x, after.z - before.z)) /
    (4 * area)
  )
}

type Flat = { x: number; z: number }

function normalAt(points: readonly Point[], at: number): Flat {
  const from = points[(at + points.length) % points.length]
  const to = points[(at + 1 + points.length) % points.length]
  if (!from || !to) return { x: 0, z: 0 }
  const length = Math.hypot(to.x - from.x, to.z - from.z)
  if (length === 0) return { x: 0, z: 0 }
  return { x: -(to.z - from.z) / length, z: (to.x - from.x) / length }
}

function bisector(before: Flat, after: Flat, limit: number): Flat {
  const sumX = before.x + after.x
  const sumZ = before.z + after.z
  const length = Math.hypot(sumX, sumZ)
  if (length < 1e-6) return after
  const unitX = sumX / length
  const unitZ = sumZ / length
  const stretch = Math.min(1 / (unitX * after.x + unitZ * after.z), MITER_LIMIT, limit)
  return { x: unitX * stretch, z: unitZ * stretch }
}

function reachAt(points: readonly Point[], at: number, offset: number): number {
  if (offset === 0) return MITER_LIMIT
  const span = (one: number, other: number): number => {
    const from = points[(one + points.length) % points.length]
    const to = points[(other + points.length) % points.length]
    return from && to ? Math.hypot(to.x - from.x, to.z - from.z) : Infinity
  }
  return Math.max(1, Math.min(span(at - 1, at), span(at, at + 1)) / Math.abs(offset))
}

/** ADS's `offsetRun` of a closed run: each point moved `offset` along its joint's bisector. */
export function offsetRun(points: readonly Point[], offset: number): Point[] {
  return points.map((point, at) => {
    const joint = bisector(
      normalAt(points, at - 1),
      normalAt(points, at),
      reachAt(points, at, offset),
    )
    return { x: point.x + joint.x * offset, y: point.y, z: point.z + joint.z * offset }
  })
}

/**
 * One straight piece of a band drawn as boxes along a closed run: its centre, length along the
 * run and heading. Each end reaches past its joint by half the band's width times tan(θ/2), so
 * the outside corners of two pieces meet where ADS's single mitred ribbon has its joint.
 */
export type Piece = { centre: Flat; length: number; yaw: number }

export function pieces(run: readonly Point[], width: number): Piece[] {
  const count = run.length
  const heading = (at: number): number => {
    const from = run[(at + count) % count]
    const to = run[(at + 1 + count) % count]
    return from && to ? Math.atan2(to.x - from.x, to.z - from.z) : 0
  }
  const turn = (at: number): number => {
    const change = heading(at) - heading(at - 1)
    return Math.abs(Math.atan2(Math.sin(change), Math.cos(change)))
  }
  return run.map((from, at) => {
    const to = run[(at + 1) % count] ?? from
    const span = Math.hypot(to.x - from.x, to.z - from.z)
    const yaw = heading(at)
    const before = (width / 2) * Math.tan(turn(at) / 2)
    const after = (width / 2) * Math.tan(turn(at + 1) / 2)
    const shift = (after - before) / 2
    return {
      centre: {
        x: (from.x + to.x) / 2 + Math.sin(yaw) * shift,
        z: (from.z + to.z) / 2 + Math.cos(yaw) * shift,
      },
      length: span + before + after,
      yaw,
    }
  })
}
