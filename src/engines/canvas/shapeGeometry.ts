/**
 * The shape tool's arithmetic, kept out of the engine so it can be tested: jsdom has no WebGL
 * context, but a rectangle's corners are just numbers.
 *
 * Every kind is derived from the same two points — where the drag started and where the pointer
 * is now — so one gesture describes them all.
 */
import { clamp } from '@shared/numeric'
import {
  DEFAULT_SHAPE_SIDES,
  type DrawnShape,
  type LayerShape,
  type PathAnchor,
  type Rect,
  type ShapeKind,
  type ShapeLayer,
  type Subpath,
} from './canvasState'
import type { Point, Size } from '../core/geometry'
import { cornerAt, mapSubpaths, pathBounds, regionsOf, type Contour } from './vectorPath'

export type ShapeGeometry =
  | { kind: 'rectangle'; x: number; y: number; width: number; height: number }
  | { kind: 'ellipse'; x: number; y: number; radiusX: number; radiusY: number }
  | { kind: 'line'; from: Point; to: Point }
  | { kind: 'arrow'; from: Point; to: Point; head: [Point, Point] }
  | { kind: 'polygon'; points: Point[] }
  | { kind: 'star'; points: Point[] }
  /** A vector path made a shape: its subpaths as polylines, filled as `regionsOf` has it. */
  | { kind: 'path'; contours: Contour[] }

type ShapeOptions = {
  /** Vertex count for the polygon, and point count for the star. */
  sides: number
  /** Shift held: squares, circles, and lines snapped to 45°. */
  constrain: boolean
}

export const MIN_SIDES = 3
export const MAX_SIDES = 12

/**
 * Whether the shape has no inside. `paintShape` leaves these two open, so a fill on one paints
 * nothing at all — which is why the panel hides the switch and `layer.editShapeLayer` refuses it.
 */
export function isOpenShape(kind: LayerShape): boolean {
  return kind === 'line' || kind === 'arrow'
}

/** A ring — a polygon's corners, a star's points: what `sides` counts, set before it is drawn. */
export function takesSides(kind: LayerShape): boolean {
  return kind === 'polygon' || kind === 'star'
}

/** The paint a shape falls back to when it is switched on, so turning one on is never a no-op. */
export const SHAPE_INK = 0x000000

/** What a shape is outlined with when nothing else says — a drawn line, a stroke switched on. */
export const DEFAULT_STROKE_WIDTH = 2

/**
 * A line is a stroke, and the brush size is a diameter: a 24 px brush draws a 6 px line, which is
 * what the same setting gives a dab of ink under a pen. Here, with the shapes, rather than beside
 * the engine: an action sizing a shape has no business loading the renderer.
 */
function strokeWidth(brushSize: number): number {
  return Math.max(1, brushSize / 4)
}

/**
 * The paint a shape is drawn with from the brush, by hand or by call: a line or an arrow stroked
 * at the brush's `strokeWidth`, a closed shape filled. The one control the bar already offers is
 * the brush, so a shape takes its colour and its size.
 */
export function shapePaint(
  kind: LayerShape,
  color: number,
  brushSize: number,
): Pick<DrawnShape, 'fill' | 'stroke'> {
  return isOpenShape(kind)
    ? { fill: null, stroke: { color, width: strokeWidth(brushSize) } }
    : { fill: color, stroke: null }
}

const SNAP = Math.PI / 4

/** Barb length as a share of the shaft, and how far it opens from it. */
const HEAD_RATIO = 0.25
const HEAD_SPREAD = Math.PI / 7

/** Golden-ratio waist — the proportion a five-pointed star is drawn with. */
const STAR_WAIST = 0.382

export function shapeGeometry(
  kind: ShapeKind,
  from: Point,
  to: Point,
  options: ShapeOptions,
): ShapeGeometry {
  switch (kind) {
    case 'rectangle':
      return { kind, ...box(from, to, options.constrain) }

    case 'ellipse': {
      const { x, y, width, height } = box(from, to, options.constrain)
      // Pixi takes a centre and two radii, not a bounding box.
      return { kind, x: x + width / 2, y: y + height / 2, radiusX: width / 2, radiusY: height / 2 }
    }

    case 'line':
      return { kind, from, to: options.constrain ? snapped(from, to) : to }

    case 'arrow': {
      const tip = options.constrain ? snapped(from, to) : to
      return { kind, from, to: tip, head: arrowHead(from, tip) }
    }

    case 'polygon':
      return { kind, points: ring(from, to, sideCount(options.sides), 1) }

    case 'star':
      return { kind, points: ring(from, to, sideCount(options.sides), STAR_WAIST) }
  }
}

/**
 * The points a ring is drawn with: `sides` rounded into its range — and, not a number at all, the
 * count a fresh tab draws. A picture read from a file holds this count (`reviveShape`).
 */
export function sideCount(sides: number): number {
  return Number.isFinite(sides)
    ? Math.round(clamp(sides, MIN_SIDES, MAX_SIDES))
    : DEFAULT_SHAPE_SIDES
}

/**
 * How many segments an ellipse is outlined with — enough to read as a curve at any zoom.
 *
 * Shared with the marquee, which draws the same curve at the same zooms: the two held their own
 * copies of the same number, and a finer marquee beside a coarser shape is not a choice anyone
 * would make on purpose.
 */
export const ELLIPSE_SEGMENTS = 48

/**
 * The shape as one closed polyline, in document coordinates. One form for the six, so the
 * overlay strokes a path and knows nothing about arrows or stars.
 */
export function shapeOutline(shape: ShapeGeometry): Point[] {
  switch (shape.kind) {
    case 'rectangle':
      return [
        { x: shape.x, y: shape.y },
        { x: shape.x + shape.width, y: shape.y },
        { x: shape.x + shape.width, y: shape.y + shape.height },
        { x: shape.x, y: shape.y + shape.height },
      ]
    case 'ellipse':
      return Array.from({ length: ELLIPSE_SEGMENTS }, (_, step) => {
        const angle = (step / ELLIPSE_SEGMENTS) * Math.PI * 2
        return {
          x: shape.x + shape.radiusX * Math.cos(angle),
          y: shape.y + shape.radiusY * Math.sin(angle),
        }
      })
    case 'line':
      return [shape.from, shape.to]
    case 'arrow':
      return [shape.from, shape.to, shape.head[0], shape.to, shape.head[1]]
    case 'polygon':
    case 'star':
      return [...shape.points]
    case 'path':
      return shape.contours.flatMap(contour => contour.points)
  }
}

/**
 * Where a constrained drag really lands, so a stored shape needs no memory of the key that was
 * held: a square is a rectangle whose far corner was moved, not a rectangle plus a flag.
 */
export function constrainedTo(kind: ShapeKind, from: Point, to: Point, constrain: boolean): Point {
  if (!constrain) return to
  if (isOpenShape(kind)) return snapped(from, to)
  // A ring is drawn from its centre outwards, so holding shift changes nothing about it.
  if (takesSides(kind)) return to

  const { width, height } = box(from, to, true)
  return {
    x: from.x + width * direction(to.x - from.x),
    y: from.y + height * direction(to.y - from.y),
  }
}

/**
 * The same drag, moved so the shape's box starts at the origin: a layer draws into a texture of
 * its own, from (0, 0), and its transform is what puts it back where the hand drew it.
 *
 * Derived from the bounds rather than from the two points: a polygon is drawn from its CENTRE, so
 * the corner of its box is neither of them.
 */
export function localShape(
  kind: ShapeKind,
  from: Point,
  to: Point,
  sides: number,
  strokeWidth: number,
): { at: Point; from: Point; to: Point } {
  const bounds = shapeBounds(
    shapeGeometry(kind, from, to, { sides, constrain: false }),
    strokeWidth,
  )
  const moved = (point: Point): Point => ({ x: point.x - bounds.x, y: point.y - bounds.y })

  return { at: { x: bounds.x, y: bounds.y }, from: moved(from), to: moved(to) }
}

/** What a shape dirties, widened by the stroke it is drawn with — the undo tiles need it. */
export function shapeBounds(shape: ShapeGeometry, width: number): Rect {
  const outline = shapeOutline(shape)
  const xs = outline.map(point => point.x)
  const ys = outline.map(point => point.y)
  const left = Math.min(...xs)
  const top = Math.min(...ys)
  return shapeBox(
    { x: left, y: top, width: Math.max(...xs) - left, height: Math.max(...ys) - top },
    width,
  )
}

/**
 * `bounds` with room on every side for a stroke `strokeWidth` wide — a pixel at least, for the
 * edge a fill is smoothed over: the box a shape is laid in from its corner, and what it dirties.
 */
export function shapeBox(bounds: Rect, strokeWidth: number): Rect {
  const margin = Math.max(1, strokeWidth)
  return {
    x: bounds.x - margin,
    y: bounds.y - margin,
    width: bounds.width + margin * 2,
    height: bounds.height + margin * 2,
  }
}

/** Subpaths laid as a shape is: where its box's corner is, the box's size, and them from there. */
export type PathBox = { corner: Point; size: Size; subpaths: Subpath[] }

/**
 * `subpaths` laid as a shape: from the corner of their box with room for the stroke (`shapeBox`)
 * — or from the one `cornerOf` picks from that box, which the size then reaches from — moved so
 * that corner is the origin. Null for none with an anchor.
 */
export function pathBox(
  subpaths: readonly Subpath[],
  strokeWidth: number,
  cornerOf?: (box: Rect) => Point,
): PathBox | null {
  const bounds = pathBounds(subpaths)
  if (!bounds) return null
  const box = shapeBox(bounds, strokeWidth)
  const picked = cornerOf?.(box)
  const corner = picked ?? { x: box.x, y: box.y }
  return {
    corner,
    size: picked
      ? { width: box.x + box.width - picked.x, height: box.y + box.height - picked.y }
      : { width: box.width, height: box.height },
    subpaths: mapSubpaths(subpaths, point => ({ x: point.x - corner.x, y: point.y - corner.y })),
  }
}

/**
 * The path a shape traces, laid into whatever is handed in. Typed on the two calls it makes so
 * the geometry stays free of Pixi — the engine is the only thing that owns a `Graphics`.
 */
export type ShapePath = {
  moveTo: (x: number, y: number) => unknown
  lineTo: (x: number, y: number) => unknown
}

/**
 * What a path shape's inside is drawn by: a polygon laid whole, filled, and a hole cut out of what
 * was filled last — Pixi's `poly`, `fill` and `cut`.
 */
export type RegionPath = {
  poly: (points: Point[], close: boolean) => unknown
  fill: (style: { color: number }) => unknown
  cut: () => unknown
}

/**
 * A path shape's inside, region by region: each outline filled, then its holes cut out of it at
 * once — cut one by one, Pixi hangs the second on the region filled before.
 */
export function fillRegions(path: RegionPath, contours: readonly Contour[], color: number): void {
  for (const { outer, holes } of regionsOf(contours)) {
    path.poly(outer, true)
    path.fill({ color })
    if (holes.length === 0) continue
    for (const hole of holes) path.poly(hole, true)
    path.cut()
  }
}

/**
 * `false` when the shape has no vertex at all, so a caller can leave its brush alone. A path
 * shape's subpaths are traced in one path, for one stroke over them all.
 */
export function paintShape(path: ShapePath, shape: ShapeGeometry): boolean {
  if (shape.kind === 'path') {
    for (const { points, closed } of shape.contours) traceOutline(path, points, closed)
    return shape.contours.length > 0
  }
  const outline = shapeOutline(shape)
  const first = outline[0]
  if (!first) return false

  path.moveTo(first.x, first.y)
  for (const point of outline.slice(1)) path.lineTo(point.x, point.y)
  // Closed by hand: a line and an arrow are open, and closing them here is what gives the two
  // that do have an inside one to fill.
  if (shape.kind !== 'line' && shape.kind !== 'arrow') path.lineTo(first.x, first.y)
  return true
}

function traceOutline(path: ShapePath, points: readonly Point[], closed: boolean): void {
  const [first, ...rest] = points
  if (!first) return
  path.moveTo(first.x, first.y)
  for (const point of rest) path.lineTo(point.x, point.y)
  if (closed) path.lineTo(first.x, first.y)
}

/** Normalised so width and height are never negative: dragging up-left is still a rectangle. */
export function box(from: Point, to: Point, constrain: boolean): Rect {
  let dx = to.x - from.x
  let dy = to.y - from.y

  if (constrain) {
    const side = Math.max(Math.abs(dx), Math.abs(dy))
    dx = side * direction(dx)
    dy = side * direction(dy)
  }

  return {
    x: Math.min(from.x, from.x + dx),
    y: Math.min(from.y, from.y + dy),
    width: Math.abs(dx),
    height: Math.abs(dy),
  }
}

/** `Math.sign` returns 0 on 0, which would collapse a constrained drag along one axis. */
function direction(value: number): number {
  return value < 0 ? -1 : 1
}

function snapped(from: Point, to: Point): Point {
  const angle = Math.round(Math.atan2(to.y - from.y, to.x - from.x) / SNAP) * SNAP
  const length = Math.hypot(to.x - from.x, to.y - from.y)
  return { x: from.x + Math.cos(angle) * length, y: from.y + Math.sin(angle) * length }
}

/** The two barbs, swept back from the tip along the shaft — so the head follows any angle. */
function arrowHead(from: Point, to: Point): [Point, Point] {
  const shaft = Math.atan2(from.y - to.y, from.x - to.x)
  const length = Math.hypot(to.x - from.x, to.y - from.y) * HEAD_RATIO

  const barb = (offset: number): Point => ({
    x: to.x + Math.cos(shaft + offset) * length,
    y: to.y + Math.sin(shaft + offset) * length,
  })

  return [barb(-HEAD_SPREAD), barb(HEAD_SPREAD)]
}

/**
 * Regular, drawn from its centre outwards — the drag distance is the circumradius. That is the
 * Figma gesture, and the only one that keeps the shape regular while it is being sized.
 *
 * A `waist` below 1 tucks every other vertex inwards, which is all a star is.
 */
function ring(centre: Point, edge: Point, count: number, waist: number): Point[] {
  const radius = Math.hypot(edge.x - centre.x, edge.y - centre.y)
  const vertices = waist < 1 ? count * 2 : count

  return Array.from({ length: vertices }, (_unused, index) => {
    // Quarter turn back, so the first vertex points up rather than right.
    const angle = -Math.PI / 2 + (index * 2 * Math.PI) / vertices
    const reach = index % 2 === 1 && waist < 1 ? radius * waist : radius
    return { x: centre.x + Math.cos(angle) * reach, y: centre.y + Math.sin(angle) * reach }
  })
}

/**
 * How far an ellipse's handles reach along its tangents, a share of its radius: four cubic
 * quarters drawn so stray from the curve by under 0.03 %.
 */
const ELLIPSE_KAPPA = 0.5522847498

/** An ellipse as a path: four smooth anchors, its quarters between them, clockwise on screen. */
function ellipseRun({
  x,
  y,
  radiusX,
  radiusY,
}: {
  x: number
  y: number
  radiusX: number
  radiusY: number
}): Subpath {
  const kx = radiusX * ELLIPSE_KAPPA
  const ky = radiusY * ELLIPSE_KAPPA
  const smooth = (at: Point, inward: Point, outward: Point): PathAnchor => ({
    ...at,
    in: inward,
    out: outward,
    smooth: true,
  })
  return {
    closed: true,
    anchors: [
      smooth({ x: x + radiusX, y }, { x: x + radiusX, y: y - ky }, { x: x + radiusX, y: y + ky }),
      smooth({ x, y: y + radiusY }, { x: x + kx, y: y + radiusY }, { x: x - kx, y: y + radiusY }),
      smooth({ x: x - radiusX, y }, { x: x - radiusX, y: y + ky }, { x: x - radiusX, y: y - ky }),
      smooth({ x, y: y - radiusY }, { x: x - kx, y: y - radiusY }, { x: x + kx, y: y - radiusY }),
    ],
  }
}

/**
 * A shape layer's outline as a path, in its own space — what the pen shows of it and edits: a path
 * shape's subpaths; a live shape's corners, an ellipse's four smooth quarters, a line's two ends,
 * an arrow's shaft and head. Edited, a live shape becomes a path shape (`setShapeOutline`), as
 * Photoshop turns a live shape into a regular path once its anchors move.
 */
export function outlineOf(layer: ShapeLayer): Subpath[] {
  if (layer.shape === 'path') return layer.subpaths ?? []
  const shape = shapeGeometry(layer.shape, layer.from, layer.to, {
    sides: layer.sides,
    constrain: false,
  })
  const run = (points: readonly Point[], closed: boolean): Subpath => ({
    anchors: points.map(cornerAt),
    closed,
  })
  switch (shape.kind) {
    case 'ellipse':
      return [ellipseRun(shape)]
    // Its shaft and its head apart: `shapeOutline` runs them as one line, back through the tip.
    case 'arrow':
      return [
        run([shape.from, shape.to], false),
        run([shape.head[0], shape.to, shape.head[1]], false),
      ]
    case 'path':
      return []
    default:
      return [run(shapeOutline(shape), !isOpenShape(layer.shape))]
  }
}
