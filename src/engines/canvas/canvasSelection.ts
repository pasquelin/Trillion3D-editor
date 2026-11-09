import type { Rect } from './canvasState'
import { box, ELLIPSE_SEGMENTS } from './shapeGeometry'
import type { Point } from '../core/geometry'
import { cachedOn } from '../core/cachedOn'

/**
 * The region a gesture carved out, in document coordinates.
 *
 * Session state, never part of `CanvasState`: a selection is how one is looking at a document,
 * not something one made of it, and ⌘Z must not give a marquee back.
 */
export type CanvasSelection =
  | { kind: 'rect'; rect: Rect }
  | { kind: 'ellipse'; rect: Rect }
  | { kind: 'lasso'; points: readonly Point[] }
  | RasterSelection
  | null

/**
 * A pixel-accurate temporary selection in document coordinates: a cell per pixel (or coarser past
 * a cap), 255 taken, 0 left out, and what lies between partly taken — a feathered edge, which a
 * write fades along.
 */
export type RasterSelection = {
  kind: 'raster'
  bounds: Rect
  width: number
  height: number
  alpha: Uint8Array
}

/**
 * A cell at least half taken: what the ants follow, what a press inside drags, what the wand's
 * cousins read as selected — Photoshop's 50 % line, whatever softness lies on either side of it.
 */
export const HALF = 128

/** Which shape each mode of the region group draws. */
export type SelectionShape = 'rect' | 'ellipse' | 'lasso'

/**
 * The selection a drag between two points makes. `square` is the shift key: a rectangle becomes
 * a square and an ellipse a circle, as they do everywhere else.
 */
export function dragSelection(
  shape: SelectionShape,
  from: Point,
  to: Point,
  square: boolean,
): CanvasSelection {
  if (shape === 'lasso') return { kind: 'lasso', points: [from, to] }
  return { kind: shape, rect: box(from, to, square) }
}

/** A lasso grows a point at a time; the rest is a box between two corners. */
export function extendLasso(selection: CanvasSelection, point: Point): CanvasSelection {
  if (selection?.kind !== 'lasso') return selection
  return { kind: 'lasso', points: [...selection.points, point] }
}

/** Kept per SELECTION: an edit replaces the object, which is what makes the identity the key. */
const outlines = new WeakMap<object, Point[][]>()

/**
 * Every closed contour to stroke, in document coordinates — one for a box, an oval or a lasso,
 * as many as a raster has islands and holes. One shape for all, so the overlay strokes polylines
 * and needs to know nothing about ellipses or lassos.
 *
 * 🛑 Held: a raster selection is walked pixel by pixel, and the overlay asks TWICE a frame — for
 * whether the ants march, then to draw them — so a 4096² document scanned 33 M pixels sixty times
 * a second for an outline that had not moved.
 */
export function selectionOutlines(selection: CanvasSelection): Point[][] {
  if (!selection) return []
  return cachedOn(outlines, selection, () => outlinesOf(selection))
}

function outlinesOf(selection: NonNullable<CanvasSelection>): Point[][] {
  if (selection.kind === 'lasso') {
    return selection.points.length > 0 ? [[...selection.points]] : []
  }
  if (selection.kind === 'raster') return rasterOutlines(selection)

  const rect = selection.rect
  if (selection.kind === 'rect') {
    return [
      [
        { x: rect.x, y: rect.y },
        { x: rect.x + rect.width, y: rect.y },
        { x: rect.x + rect.width, y: rect.y + rect.height },
        { x: rect.x, y: rect.y + rect.height },
      ],
    ]
  }

  const radiusX = rect.width / 2
  const radiusY = rect.height / 2
  return [
    Array.from({ length: ELLIPSE_SEGMENTS }, (_, step) => {
      const angle = (step / ELLIPSE_SEGMENTS) * Math.PI * 2
      return {
        x: rect.x + radiusX * (1 + Math.cos(angle)),
        y: rect.y + radiusY * (1 + Math.sin(angle)),
      }
    }),
  ]
}

/**
 * The four ways an edge leaves a pixel corner, clockwise on screen (y grows down): right, down,
 * left, up. A turn to the right is the next one along, which is what `turn` leans on.
 */
const STEP_X = [1, 0, -1, 0]
const STEP_Y = [0, 1, 0, -1]

/**
 * Every boundary of a raster, as closed loops through pixel corners — an island and a hole are
 * loops alike, so a selection with a bite taken out of it shows the bite.
 *
 * The edges are laid first, each corner holding a bit per direction one leaves it by; a loop is
 * then walked edge to edge, clearing what it uses, until it comes back where it started. Only the
 * turns are kept, so a straight side is two points rather than one per pixel.
 */
function rasterOutlines(selection: RasterSelection): Point[][] {
  const { bounds, width, height } = selection
  if (width <= 0 || height <= 0) return []

  const horizontal = bounds.width / width
  const vertical = bounds.height / height
  return cellLoopsOf(selection).map(loop =>
    loop.map(corner => ({
      x: bounds.x + corner.x * horizontal,
      y: bounds.y + corner.y * vertical,
    })),
  )
}

/**
 * The loops of a raster in its own cells, kept per cell buffer: a dragged raster keeps its cells
 * and moves its box (`translateSelection`), so a drag maps the loops again rather than walking up
 * to 2048² cells on every frame.
 */
const cellLoops = new WeakMap<Uint8Array, { width: number; loops: Point[][] }>()

function cellLoopsOf(selection: RasterSelection): Point[][] {
  const held = cellLoops.get(selection.alpha)
  if (held?.width === selection.width) return held.loops

  const stride = selection.width + 1
  const exits = boundaryExits(selection)
  const cornerAt = (index: number): Point => ({
    x: index % stride,
    y: Math.floor(index / stride),
  })
  const loops: Point[][] = []
  // Never back over corners already passed: a walk only ever clears bits, so none come back.
  for (let start = 0; start < exits.length; start += 1) {
    while (exits[start] !== 0) loops.push(walkLoop(exits, start, stride, cornerAt))
  }
  cellLoops.set(selection.alpha, { width: selection.width, loops })
  return loops
}

/**
 * The edges round every pixel at least half selected that face one less than half selected, wound
 * so the inside is always on the right — a feathered selection's ants run along its 50 % line, as
 * Photoshop draws them. Indexed by corner, `y * (width + 1) + x`: numbers, never string keys.
 */
function boundaryExits(selection: RasterSelection): Uint8Array {
  const { width, height, alpha } = selection
  const stride = width + 1
  const exits = new Uint8Array(stride * (height + 1))
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const pixel = y * width + x
      if (alpha[pixel] < HALF) continue
      const corner = y * stride + x
      if (y === 0 || alpha[pixel - width] < HALF) exits[corner] |= 1
      if (x === width - 1 || alpha[pixel + 1] < HALF) exits[corner + 1] |= 2
      if (y === height - 1 || alpha[pixel + width] < HALF) exits[corner + stride + 1] |= 4
      if (x === 0 || alpha[pixel - 1] < HALF) exits[corner + stride] |= 8
    }
  }
  return exits
}

function walkLoop(
  exits: Uint8Array,
  start: number,
  stride: number,
  cornerAt: (index: number) => Point,
): Point[] {
  const points: Point[] = []
  let at = start
  let heading = -1
  let first = -1
  do {
    const direction = turn(exits[at], heading)
    // Every corner is entered as often as it is left, so this is a raster no edge pass made.
    if (direction < 0) break
    exits[at] &= ~(1 << direction)
    if (direction !== heading) points.push(cornerAt(at))
    if (first < 0) first = direction
    heading = direction
    at += STEP_X[direction] + STEP_Y[direction] * stride
  } while (at !== start)
  // The start is a turn only when the loop comes back into it on another heading.
  if (heading === first) points.shift()
  return points
}

/**
 * Where to go from a corner: right before straight before left. Two loops share a corner only
 * where two pixels touch diagonally, and turning right keeps each pixel with its own loop.
 */
function turn(bits: number, heading: number): number {
  if (heading < 0) {
    for (let direction = 0; direction < 4; direction += 1) {
      if (bits & (1 << direction)) return direction
    }
    return -1
  }
  for (const offset of PREFERENCE) {
    const direction = (heading + offset) & 3
    if (bits & (1 << direction)) return direction
  }
  return -1
}

/** Right, straight, left — a quarter turn each. Never back: no edge doubles back on itself. */
const PREFERENCE = [1, 0, 3]

/**
 * Whether a selection encloses nothing at all — a click that carved no region, or a lasso that
 * never moved. Left standing, such a selection is a stencil nothing gets through, and every
 * later stroke writes nothing while looking exactly like a bug in the brush.
 */
export function isEmptySelection(selection: CanvasSelection): boolean {
  if (!selection) return false
  if (selection.kind === 'lasso') return selection.points.length < 3
  if (selection.kind === 'raster') return !selection.alpha.some(alpha => alpha > 0)

  return selection.rect.width === 0 || selection.rect.height === 0
}

/** The box a selection fits in, which is what a brush stroke is clipped against first. */
export function selectionBounds(selection: CanvasSelection): Rect | null {
  if (!selection) return null
  if (selection.kind === 'raster') return selection.bounds
  if (selection.kind !== 'lasso') return selection.rect

  const xs = selection.points.map(point => point.x)
  const ys = selection.points.map(point => point.y)
  if (xs.length === 0) return null

  const left = Math.min(...xs)
  const top = Math.min(...ys)
  return { x: left, y: top, width: Math.max(...xs) - left, height: Math.max(...ys) - top }
}

/**
 * Whether a point falls inside — for a raster, in a pixel at least half taken. A lasso is closed on
 * the fly: the last point joins the first.
 */
export function selectionHolds(selection: CanvasSelection, point: Point): boolean {
  if (!selection) return true

  if (selection.kind === 'raster') return rasterHolds(selection, point)

  if (selection.kind === 'rect') {
    const { rect } = selection
    return (
      point.x >= rect.x &&
      point.y >= rect.y &&
      point.x <= rect.x + rect.width &&
      point.y <= rect.y + rect.height
    )
  }

  if (selection.kind === 'ellipse') {
    const { rect } = selection
    const radiusX = rect.width / 2
    const radiusY = rect.height / 2
    if (radiusX === 0 || radiusY === 0) return false

    const dx = (point.x - (rect.x + radiusX)) / radiusX
    const dy = (point.y - (rect.y + radiusY)) / radiusY
    return dx * dx + dy * dy <= 1
  }

  return windsAround(selection.points, point)
}

function rasterHolds(selection: RasterSelection, point: Point): boolean {
  const { bounds, width, height, alpha } = selection
  if (width <= 0 || height <= 0 || bounds.width <= 0 || bounds.height <= 0) return false

  const x = Math.floor(((point.x - bounds.x) / bounds.width) * width)
  const y = Math.floor(((point.y - bounds.y) / bounds.height) * height)
  if (x < 0 || y < 0 || x >= width || y >= height) return false

  return (alpha[y * width + x] ?? 0) >= HALF
}

const softness = new WeakMap<Uint8Array, boolean>()

/**
 * Whether a selection takes some pixels only partly — feathered, anti-aliased: a write must then
 * fade along it, where a hard one is a stencil, all or nothing. Kept per cell buffer: every write
 * of a stroke asks.
 */
export function isSoftSelection(selection: CanvasSelection): selection is RasterSelection {
  if (selection?.kind !== 'raster') return false
  return cachedOn(softness, selection.alpha, () => partlyTaken(selection.alpha))
}

/** A loop, not `some`: a call per cell over four million of them is the whole cost. */
function partlyTaken(alpha: Uint8Array): boolean {
  for (let at = 0; at < alpha.length; at += 1) if (alpha[at] > 0 && alpha[at] < 255) return true
  return false
}

/**
 * Ray casting: a point is inside when a ray from it crosses the outline an odd number of times.
 * Chosen over the winding number because it needs no orientation — a lasso is drawn whichever
 * way the hand went.
 */
function windsAround(points: readonly Point[], point: Point): boolean {
  let inside = false

  for (let at = 0, previous = points.length - 1; at < points.length; previous = at, at += 1) {
    const a = points[at]
    const b = points[previous]
    if (!a || !b) continue

    const straddles = a.y > point.y !== b.y > point.y
    if (!straddles) continue
    // Where the edge crosses the ray's height, compared with the point's own x.
    if (point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) inside = !inside
  }

  return inside
}
