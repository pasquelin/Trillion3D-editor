/**
 * The arithmetic of vector paths — what the pen draws, a selection or a shape is made from, and
 * a caption runs along — kept out of the engine so it can be tested: a curve is just numbers.
 *
 * A subpath is a run of anchors joined by cubic Bézier segments: from an anchor, by its `out`
 * handle and the next anchor's `in` handle, to the next anchor. A handle left out is the anchor
 * itself, so a segment between two bare anchors is a straight line.
 */
import { clamp } from '@shared/numeric'
import type { Point } from '../core/geometry'
import type { PathAnchor, Rect, Subpath, TextSide } from './canvasLayers'
import { cachedOn } from '../core/cachedOn'

/** A cubic segment: from its first point, by its two handles, to its last. */
export type Cubic = readonly [Point, Point, Point, Point]

/** A subpath as a polyline: what is stroked, filled, selected and laid along. */
export type Contour = { points: Point[]; closed: boolean }

/** Closer than this, two points are one: a handle dropped on its anchor is no handle. */
const SAME = 1e-6

const isSame = (one: Point, other: Point): boolean =>
  Math.abs(one.x - other.x) < SAME && Math.abs(one.y - other.y) < SAME

const pointOf = (anchor: PathAnchor): Point => ({ x: anchor.x, y: anchor.y })

const lerp = (from: Point, to: Point, t: number): Point => ({
  x: from.x + (to.x - from.x) * t,
  y: from.y + (to.y - from.y) * t,
})

const distance = (one: Point, other: Point): number => Math.hypot(other.x - one.x, other.y - one.y)

/** A bare anchor: a corner with no handle, what a click of the pen lays. */
export function cornerAt(point: Point): PathAnchor {
  return { x: point.x, y: point.y, in: null, out: null, smooth: false }
}

/** A handle as a path keeps it: none when it sits on its anchor. */
const handleAt = (anchor: Point, handle: Point): Point | null =>
  isSame(anchor, handle) ? null : { x: handle.x, y: handle.y }

/** The segments of a subpath, in order — the closing one last when it is closed. */
export function segmentsOf(subpath: Subpath): Cubic[] {
  const { anchors, closed } = subpath
  const count = closed && anchors.length > 1 ? anchors.length : anchors.length - 1
  const segments: Cubic[] = []
  for (let index = 0; index < count; index += 1) {
    const from = anchors[index]
    const to = anchors[(index + 1) % anchors.length]
    if (!from || !to) continue
    segments.push([pointOf(from), from.out ?? pointOf(from), to.in ?? pointOf(to), pointOf(to)])
  }
  return segments
}

export function cubicAt([start, one, two, end]: Cubic, t: number): Point {
  const u = 1 - t
  const a = u * u * u
  const b = 3 * u * u * t
  const c = 3 * u * t * t
  const d = t * t * t
  return {
    x: a * start.x + b * one.x + c * two.x + d * end.x,
    y: a * start.y + b * one.y + c * two.y + d * end.y,
  }
}

/** Whether a segment is a line: both its handles sit on their anchors. */
const isStraight = ([start, one, two, end]: Cubic): boolean =>
  isSame(start, one) && isSame(two, end)

/** How far, along its control polygon, one piece of a flattened curve reaches, in pixels. */
const FLATTEN_STEP = 2

/**
 * How many pieces a segment is drawn with: one for a line; else enough that none spans more than
 * `step` of its control polygon — which is never shorter than the curve — within bounds a curve
 * across a 16K picture still respects.
 */
function piecesOf(cubic: Cubic, step: number): number {
  if (isStraight(cubic)) return 1
  const [start, one, two, end] = cubic
  const reach = distance(start, one) + distance(one, two) + distance(two, end)
  return clamp(Math.ceil(reach / Math.max(step, 1e-3)), 4, 512)
}

/**
 * A subpath as a polyline in its own space, each curve cut into pieces `step` long at most. A
 * closed one does not repeat its first point at its end: the contour closes back to it.
 */
export function flattenSubpath(subpath: Subpath, step = FLATTEN_STEP): Point[] {
  const first = subpath.anchors[0]
  if (!first) return []
  const points: Point[] = [pointOf(first)]
  for (const cubic of segmentsOf(subpath)) {
    const pieces = piecesOf(cubic, step)
    for (let piece = 1; piece <= pieces; piece += 1) points.push(cubicAt(cubic, piece / pieces))
  }
  if (subpath.closed && points.length > 1) points.pop()
  return points
}

/** Every subpath of a path as a polyline, the empty ones left out. */
export function contoursOf(subpaths: readonly Subpath[], step = FLATTEN_STEP): Contour[] {
  return subpaths.flatMap(subpath => {
    const points = flattenSubpath(subpath, step)
    return points.length > 0 ? [{ points, closed: subpath.closed }] : []
  })
}

/** Each subpaths array's polylines at the one step last asked: an edit replaces the array. */
const FLATTENED = new WeakMap<readonly Subpath[], { step: number; contours: Contour[] }>()

/**
 * `contoursOf`, kept per subpaths array for the step last asked — what the overlay draws every
 * frame at the zoom's step, the path itself only replaced by an edit.
 */
export function cachedContours(subpaths: readonly Subpath[], step: number): Contour[] {
  const held = FLATTENED.get(subpaths)
  if (held?.step === step) return held.contours
  const contours = contoursOf(subpaths, step)
  FLATTENED.set(subpaths, { step, contours })
  return contours
}

/** Whether each subpaths array fills anything (`enclosesSomething`), read once per array. */
const ENCLOSING = new WeakMap<readonly Subpath[], boolean>()

/**
 * Whether a path fills anything as `regionsOf` fills it — what a selection of its inside, or a fill
 * of it, needs. Read once per subpaths array: the rules of a pen's drag ask at every move.
 */
export const enclosesSomething = (subpaths: readonly Subpath[]): boolean =>
  cachedOn(ENCLOSING, subpaths, () => regionsOf(contoursOf(subpaths)).length > 0)

/** The box polylines fill — a path's curves, not its handles — or null for none with a point. */
export function contourBounds(contours: readonly Contour[]): Rect | null {
  // A loop, never a spread: a path of a hundred thousand points overflows the call's arguments.
  let left = Infinity
  let top = Infinity
  let right = -Infinity
  let bottom = -Infinity
  for (const { points } of contours)
    for (const { x, y } of points) {
      left = Math.min(left, x)
      top = Math.min(top, y)
      right = Math.max(right, x)
      bottom = Math.max(bottom, y)
    }
  return left > right ? null : { x: left, y: top, width: right - left, height: bottom - top }
}

/**
 * The box a path's curves fill — not its handles — read off each segment's ends and the points
 * where it turns back along an axis: exact, and no polyline made for it, which a drag of the pen
 * would make at every move. Null for none with an anchor.
 */
export function pathBounds(subpaths: readonly Subpath[]): Rect | null {
  const points: Point[] = []
  for (const subpath of subpaths) {
    const first = subpath.anchors[0]
    if (first) points.push(first)
    for (const cubic of segmentsOf(subpath)) {
      points.push(cubic[3])
      if (isStraight(cubic)) continue
      for (const t of [...turnsAlong(cubic, 'x'), ...turnsAlong(cubic, 'y')])
        points.push(cubicAt(cubic, t))
    }
  }
  return contourBounds([{ points, closed: false }])
}

/**
 * Where a cubic turns back along `axis`, strictly between its ends: the roots in (0, 1) of its
 * derivative there, `a t² + b t + c` once divided by 3.
 */
function turnsAlong([start, one, two, end]: Cubic, axis: 'x' | 'y'): number[] {
  const a = -start[axis] + 3 * one[axis] - 3 * two[axis] + end[axis]
  const b = 2 * (start[axis] - 2 * one[axis] + two[axis])
  const c = one[axis] - start[axis]
  const inside = (t: number): boolean => t > 0 && t < 1
  if (Math.abs(a) < SAME) return Math.abs(b) < SAME ? [] : [-c / b].filter(inside)
  const square = b * b - 4 * a * c
  if (square < 0) return []
  const root = Math.sqrt(square)
  return [(-b + root) / (2 * a), (-b - root) / (2 * a)].filter(inside)
}

/** A path carried through a map of its space — a turn, a resample, a crop: every point mapped. */
export function mapSubpaths(subpaths: readonly Subpath[], map: (point: Point) => Point): Subpath[] {
  const handle = (point: Point | null): Point | null => point && map(point)
  return subpaths.map(subpath => ({
    closed: subpath.closed,
    anchors: subpath.anchors.map(anchor => ({
      ...map(pointOf(anchor)),
      in: handle(anchor.in),
      out: handle(anchor.out),
      smooth: anchor.smooth,
    })),
  }))
}

/** What a press near a path takes hold of: a handle, an anchor, or a point of a segment. */
export type PathHit =
  | { kind: 'handle'; subpath: number; index: number; end: 'in' | 'out' }
  | { kind: 'anchor'; subpath: number; index: number }
  | { kind: 'segment'; subpath: number; index: number; t: number }

/** The parameter of the point of a segment nearest `point`, and how far it is. */
function nearestOn(cubic: Cubic, point: Point): { t: number; gap: number } {
  const samples = Math.max(24, piecesOf(cubic, FLATTEN_STEP) * 2)
  let best = { t: 0, gap: Infinity }
  for (let step = 0; step <= samples; step += 1) {
    const t = step / samples
    const gap = distance(cubicAt(cubic, t), point)
    if (gap < best.gap) best = { t, gap }
  }
  // Narrowed around the closest sample, which the sampling only knows to a step.
  let low = Math.max(0, best.t - 1 / samples)
  let high = Math.min(1, best.t + 1 / samples)
  for (let round = 0; round < 24; round += 1) {
    const one = low + (high - low) / 3
    const two = high - (high - low) / 3
    if (distance(cubicAt(cubic, one), point) < distance(cubicAt(cubic, two), point)) high = two
    else low = one
  }
  const t = (low + high) / 2
  const gap = distance(cubicAt(cubic, t), point)
  return gap < best.gap ? { t, gap } : best
}

/**
 * What lies under `point` within `reach`, the nearest of each kind first taken by kind: a handle
 * before an anchor before a segment — a handle sits on top of the curve it bends, and an anchor
 * on the two segments it joins. `handles` false leaves the handles out: they are not on screen.
 */
export function hitPath(
  subpaths: readonly Subpath[],
  point: Point,
  reach: number,
  handles = true,
): PathHit | null {
  const handle = nearest(reach)
  const anchor = nearest(reach)
  subpaths.forEach(({ anchors }, subpath) =>
    anchors.forEach((one, index) => {
      anchor.offer({ kind: 'anchor', subpath, index }, distance(pointOf(one), point))
      if (!handles) return
      for (const end of HANDLE_ENDS) {
        const at = one[end]
        if (at) handle.offer({ kind: 'handle', subpath, index, end }, distance(at, point))
      }
    }),
  )
  const held = handle.best() ?? anchor.best()
  if (held) return held

  const segment = nearest(reach)
  subpaths.forEach((one, subpath) =>
    segmentsOf(one).forEach((cubic, index) => {
      const { t, gap } = nearestOn(cubic, point)
      segment.offer({ kind: 'segment', subpath, index, t }, gap)
    }),
  )
  return segment.best()
}

/** An anchor's two handles, in the order a path runs through them. */
export const HANDLE_ENDS: readonly ('in' | 'out')[] = ['in', 'out']

/** The closest of what is offered within `reach`. */
function nearest(reach: number) {
  let held: { hit: PathHit; gap: number } | null = null
  return {
    offer: (hit: PathHit, gap: number): void => {
      if (gap <= reach && (!held || gap < held.gap)) held = { hit, gap }
    },
    best: (): PathHit | null => held?.hit ?? null,
  }
}

/** `subpaths` with subpath `at` rewritten by `change`; a subpath left without anchors goes. */
function rewritten(
  subpaths: readonly Subpath[],
  at: number,
  change: (subpath: Subpath) => Subpath,
): Subpath[] {
  return subpaths
    .map((subpath, index) => (index === at ? change(subpath) : subpath))
    .filter(subpath => subpath.anchors.length > 0)
}

/** The same with anchor `index` of subpath `at` rewritten by `change`. */
export function withAnchor(
  subpaths: readonly Subpath[],
  at: number,
  index: number,
  change: (anchor: PathAnchor) => PathAnchor,
): Subpath[] {
  return rewritten(subpaths, at, subpath => ({
    ...subpath,
    anchors: subpath.anchors.map((anchor, one) => (one === index ? change(anchor) : anchor)),
  }))
}

/** An anchor laid at the end of subpath `at` — one past the last subpath starts a new one. */
export function appended(subpaths: readonly Subpath[], at: number, anchor: PathAnchor): Subpath[] {
  if (at >= subpaths.length) return [...subpaths, { anchors: [anchor], closed: false }]
  return rewritten(subpaths, at, subpath => ({ ...subpath, anchors: [...subpath.anchors, anchor] }))
}

/** Subpath `at` closed, its last anchor joined to its first — what a click on that first does. */
export function closedAt(subpaths: readonly Subpath[], at: number): Subpath[] {
  return rewritten(subpaths, at, subpath => ({ ...subpath, closed: subpath.anchors.length > 1 }))
}

/**
 * Anchor `index` of subpath `at` taken out, its neighbours joined straight across — Photoshop's
 * Delete Anchor Point. A closed subpath left with one anchor opens; one left with none goes.
 */
export function withoutAnchor(subpaths: readonly Subpath[], at: number, index: number): Subpath[] {
  return rewritten(subpaths, at, subpath => {
    const anchors = subpath.anchors.filter((_, one) => one !== index)
    return { anchors, closed: subpath.closed && anchors.length > 1 }
  })
}

/** One anchor of a path: its subpath, and its place in it. */
export type AnchorRef = { subpath: number; index: number }

/**
 * Whether `refs` names anchor `index` of subpath `subpath`: one question — a walk of every anchor
 * asks `refsBySubpath`.
 */
export const holdsRef = (refs: readonly AnchorRef[], subpath: number, index: number): boolean =>
  refs.some(ref => ref.subpath === subpath && ref.index === index)

/**
 * The places `refs` names in each subpath, by subpath: what a walk of every anchor asks of, one
 * lookup an anchor rather than a walk of every ref — a path of thousands, all of them selected.
 */
export function refsBySubpath(refs: readonly AnchorRef[]): Map<number, Set<number>> {
  const held = new Map<number, Set<number>>()
  for (const { subpath, index } of refs) {
    const places = held.get(subpath) ?? new Set<number>()
    places.add(index)
    held.set(subpath, places)
  }
  return held
}

/**
 * The anchors `refs` names taken out, their neighbours joined, as Delete takes the selected anchors
 * out of a path; a subpath left with fewer than two anchors — no segment — goes with them.
 */
export function withoutAnchors(
  subpaths: readonly Subpath[],
  refs: readonly AnchorRef[],
): Subpath[] {
  const named = refsBySubpath(refs)
  return subpaths.flatMap((subpath, at) => {
    const places = named.get(at)
    if (!places) return [subpath]
    const anchors = subpath.anchors.filter((_, index) => !places.has(index))
    if (anchors.length === subpath.anchors.length) return [subpath]
    return anchors.length < 2 ? [] : [{ anchors, closed: subpath.closed }]
  })
}

/** The anchors `refs` names moved by `dx`, `dy`, each with its handles — the direct selection's drag. */
export function movedAnchors(
  subpaths: readonly Subpath[],
  refs: readonly AnchorRef[],
  dx: number,
  dy: number,
): Subpath[] {
  const named = refsBySubpath(refs)
  return subpaths.map((subpath, at) => {
    const places = named.get(at)
    if (!places) return subpath
    return {
      ...subpath,
      anchors: subpath.anchors.map((anchor, index) =>
        places.has(index) ? shifted(anchor, dx, dy) : anchor,
      ),
    }
  })
}

/** Whether every one of `refs` names an anchor of `subpaths`. */
export const namesAnchors = (subpaths: readonly Subpath[], refs: readonly AnchorRef[]): boolean =>
  refs.every(({ subpath, index }) => subpaths[subpath]?.anchors[index] !== undefined)

/**
 * Segment `index` of subpath `at` cut at `t` by a new anchor, the curve unchanged — Photoshop's
 * Add Anchor Point: de Casteljau's split, each half's handles shortened to keep the shape.
 */
export function splitAt(
  subpaths: readonly Subpath[],
  at: number,
  index: number,
  t: number,
): Subpath[] {
  return rewritten(subpaths, at, subpath => {
    const cubic = segmentsOf(subpath)[index]
    if (!cubic) return subpath
    const [start, one, two, end] = cubic
    const near = lerp(start, one, t)
    const middle = lerp(one, two, t)
    const far = lerp(two, end, t)
    const before = lerp(near, middle, t)
    const after = lerp(middle, far, t)
    const split = lerp(before, after, t)
    const straight = isStraight(cubic)
    const anchors = subpath.anchors.map((anchor, which) => {
      if (straight) return anchor
      if (which === index) return { ...anchor, out: handleAt(start, near) }
      if (which === (index + 1) % subpath.anchors.length)
        return { ...anchor, in: handleAt(end, far) }
      return anchor
    })
    const added: PathAnchor = straight
      ? cornerAt(split)
      : { ...split, in: handleAt(split, before), out: handleAt(split, after), smooth: true }
    return { ...subpath, anchors: anchors.toSpliced(index + 1, 0, added) }
  })
}

/** `point` mirrored through `about`: where a smooth point's other handle stands. */
const mirrored = (about: Point, point: Point): Point => ({
  x: 2 * about.x - point.x,
  y: 2 * about.y - point.y,
})

/**
 * An anchor whose handles are pulled to `to`, as the pen's drag after a click pulls them: its
 * `out` follows the hand, its `in` mirrors it — a smooth point. `breaking`, the `in` stays where
 * `held` has it and the point becomes a corner: ⌥ pressed during the drag.
 */
export function pulled(
  anchor: PathAnchor,
  to: Point,
  breaking = false,
  held: Point | null = anchor.in,
): PathAnchor {
  const at = pointOf(anchor)
  return {
    ...anchor,
    out: handleAt(at, to),
    in: breaking ? held : handleAt(at, mirrored(at, to)),
    smooth: !breaking && !isSame(at, to),
  }
}

/** An anchor moved by `dx`, `dy` with both its handles, its curves following it. */
function shifted(anchor: PathAnchor, dx: number, dy: number): PathAnchor {
  const move = (point: Point | null): Point | null => point && { x: point.x + dx, y: point.y + dy }
  return {
    ...anchor,
    x: anchor.x + dx,
    y: anchor.y + dy,
    in: move(anchor.in),
    out: move(anchor.out),
  }
}

/**
 * One handle of an anchor taken to `to`. On a smooth point the other turns to stay in line with
 * it, keeping its own length — what pulling a handle does; `breaking` (⌥) leaves the other where
 * it is, and the point becomes a corner.
 */
export function withHandle(
  anchor: PathAnchor,
  end: 'in' | 'out',
  to: Point,
  breaking = false,
): PathAnchor {
  const at = pointOf(anchor)
  const other = end === 'in' ? 'out' : 'in'
  const moved = { ...anchor, [end]: handleAt(at, to) }
  const held = anchor[other]
  if (breaking) return { ...moved, smooth: false }
  if (!anchor.smooth || !held) return moved
  const reach = distance(at, held)
  const along = distance(at, to)
  if (along < SAME) return moved
  const turned = {
    x: at.x - ((to.x - at.x) / along) * reach,
    y: at.y - ((to.y - at.y) / along) * reach,
  }
  return { ...moved, [other]: turned }
}

/** An anchor without its handles: a corner — what ⌥-clicking a smooth point makes of it. */
export const cornered = (anchor: PathAnchor): PathAnchor => ({
  ...anchor,
  in: null,
  out: null,
  smooth: false,
})

/** Whether `point` lies inside a polygon, by the even-odd rule. */
export function insidePolygon(polygon: readonly Point[], point: Point): boolean {
  let inside = false
  for (let at = 0, previous = polygon.length - 1; at < polygon.length; previous = at, at += 1) {
    const one = polygon[at]
    const other = polygon[previous]
    if (!one || !other) continue
    if (one.y > point.y === other.y > point.y) continue
    const crossing = one.x + ((point.y - one.y) * (other.x - one.x)) / (other.y - one.y)
    if (point.x < crossing) inside = !inside
  }
  return inside
}

/** A filled part of a path: an outline and the holes cut out of it. */
export type Region = { outer: Point[]; holes: Point[][] }

/**
 * What a path fills, as Photoshop fills one: every subpath closed — an open one by a straight line
 * back to its start — and one inside another cutting a hole in it, one inside that hole filled
 * again. A subpath holds another when it holds every point of it: two that only overlap are both
 * filled. Under three points, a subpath encloses nothing.
 */
export function regionsOf(contours: readonly Contour[]): Region[] {
  const shapes = contours.map(contour => contour.points).filter(points => points.length > 2)
  const holds = (outer: Point[], inner: Point[]): boolean =>
    outer !== inner && inner.every(point => insidePolygon(outer, point))
  const holders = shapes.map(inner => shapes.filter(outer => holds(outer, inner)))
  const depth = holders.map(held => held.length)
  const regions = new Map<Point[], Region>()
  shapes.forEach((shape, at) => {
    if ((depth[at] ?? 0) % 2 === 0) regions.set(shape, { outer: shape, holes: [] })
  })
  shapes.forEach((shape, at) => {
    const own = depth[at] ?? 0
    if (own % 2 === 0) return
    // The nearest of those holding it: the one exactly one level out.
    const parent = holders[at]?.find(outer => (depth[shapes.indexOf(outer)] ?? 0) === own - 1)
    if (parent) regions.get(parent)?.holes.push(shape)
  })
  return [...regions.values()]
}

/** A point of a polyline at a distance along it, and which way it runs there (radians). */
export type Placement = { x: number; y: number; angle: number }

/** A polyline measured: its points and the distance from its start to each. */
type Measured = { points: Point[]; lengths: number[]; total: number }

function measured(points: readonly Point[], closed: boolean): Measured {
  const run = closed && points[0] ? [...points, points[0]] : [...points]
  const lengths = [0]
  for (let at = 1; at < run.length; at += 1) {
    const from = run[at - 1]
    const to = run[at]
    lengths.push((lengths[at - 1] ?? 0) + (from && to ? distance(from, to) : 0))
  }
  return { points: run, lengths, total: lengths.at(-1) ?? 0 }
}

/** The point at `along` of a measured polyline, null past either end. */
function placedAt({ points, lengths, total }: Measured, along: number): Placement | null {
  if (along < 0 || along > total || points.length < 2) return null
  let at = 1
  while (at < lengths.length - 1 && (lengths[at] ?? 0) < along) at += 1
  const from = points[at - 1]
  const to = points[at]
  if (!from || !to) return null
  const start = lengths[at - 1] ?? 0
  const span = (lengths[at] ?? 0) - start
  const t = span > 0 ? (along - start) / span : 0
  return { ...lerp(from, to, t), angle: Math.atan2(to.y - from.y, to.x - from.x) }
}

/**
 * Where each letter of a caption on a path stands: the middle of its baseline on the path, turned
 * the way the path runs — letters `advances` wide, the first `offset` along from where the words
 * start reading. `below` reads the path backwards, which stands the letters on its other side.
 * A letter reaching past the end of an open path, or once the words have gone round a closed one,
 * is null: Photoshop hides what overflows a path too.
 */
export function lettersAlong(
  subpath: Subpath,
  advances: readonly number[],
  offset: number,
  side: TextSide,
): (Placement | null)[] {
  const flat = flattenSubpath(subpath)
  const forwards = side === 'above'
  // Backwards from the same first anchor: a closed loop keeps where it starts.
  const [first, ...rest] = flat
  const points =
    forwards || !first ? flat : subpath.closed ? [first, ...rest.reverse()] : flat.reverse()
  const run = measured(points, subpath.closed)
  const start =
    subpath.closed && run.total > 0 ? ((offset % run.total) + run.total) % run.total : offset
  let reached = 0
  return advances.map(advance => {
    const middle = reached + advance / 2
    reached += advance
    // A letter shows whole or not at all: one reaching past an end, or round again, is hidden.
    if (subpath.closed ? reached > run.total : start + reached > run.total) return null
    const along = subpath.closed ? (start + middle) % run.total : start + middle
    return placedAt(run, along)
  })
}

/** Where a path passes nearest `point`: which subpath, how far along it, and how far off. */
export type Along = { subpath: number; offset: number; gap: number }

/** The point of a path nearest `point` — what a click of the text on path tool sets words at. */
export function nearestAlong(subpaths: readonly Subpath[], point: Point): Along | null {
  let best: Along | null = null
  for (const [index, subpath] of subpaths.entries()) {
    const { points, lengths } = measured(flattenSubpath(subpath), subpath.closed)
    for (let at = 1; at < points.length; at += 1) {
      const from = points[at - 1]
      const to = points[at]
      if (!from || !to) continue
      const dx = to.x - from.x
      const dy = to.y - from.y
      const span = dx * dx + dy * dy
      const t =
        span > 0 ? clamp(((point.x - from.x) * dx + (point.y - from.y) * dy) / span, 0, 1) : 0
      const gap = distance(lerp(from, to, t), point)
      if (best && gap >= best.gap) continue
      best = { subpath: index, offset: (lengths[at - 1] ?? 0) + Math.sqrt(span) * t, gap }
    }
  }
  return best
}
