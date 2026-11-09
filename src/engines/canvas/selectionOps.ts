import type { Point, Size } from '../core/geometry'
import type { Rect } from './canvasState'
import { coveredBy } from './tiles'
import {
  isEmptySelection,
  selectionBounds,
  type CanvasSelection,
  type RasterSelection,
} from './canvasSelection'
import { regionsOf, type Contour } from './vectorPath'

/** How a fresh region meets the selection already there — the four every image editor offers. */
export type SelectionMode = 'replace' | 'add' | 'subtract' | 'intersect'

export const SELECTION_MODES: readonly SelectionMode[] = ['replace', 'add', 'subtract', 'intersect']

/**
 * The mode a press carves in. The keys win over the bar, as in every image editor: Shift adds,
 * Alt (Option) subtracts, both together intersect.
 */
export function modeFromKeys(
  keys: { shiftKey: boolean; altKey: boolean },
  armed: SelectionMode,
): SelectionMode {
  if (keys.shiftKey && keys.altKey) return 'intersect'
  if (keys.shiftKey) return 'add'
  if (keys.altKey) return 'subtract'
  return armed
}

/** Select All: the document edge to edge, as a box so it stays a box. */
export function wholeSelection(size: Size): CanvasSelection {
  return { kind: 'rect', rect: { x: 0, y: 0, width: size.width, height: size.height } }
}

/** The same region, moved. A raster keeps its cells and moves the box they are laid in. */
export function translateSelection(
  selection: CanvasSelection,
  dx: number,
  dy: number,
): CanvasSelection {
  if (!selection) return null
  if (selection.kind === 'lasso') {
    return { kind: 'lasso', points: selection.points.map(point => moved(point, dx, dy)) }
  }
  if (selection.kind === 'raster') return { ...selection, bounds: moved(selection.bounds, dx, dy) }
  return { kind: selection.kind, rect: moved(selection.rect, dx, dy) }
}

function moved<T extends Point>(at: T, dx: number, dy: number): T {
  return { ...at, x: at.x + dx, y: at.y + dy }
}

/**
 * The selection a drag in `mode` leaves behind. Two regions only meet on a raster — a union of an
 * ellipse and a lasso has no vector form worth the trouble, and the stencil and the outline
 * already take a raster — laid over the part of the document the combine can change
 * (`changedBy`), not over the whole of it.
 *
 * `null` is a deselection here as everywhere: what nothing is left of selects nothing, which the
 * brush reads as the whole document, exactly as a click that carved nothing out does.
 */
export function combineSelections(
  base: CanvasSelection,
  next: CanvasSelection,
  mode: SelectionMode,
  size: Size,
): CanvasSelection {
  if (mode === 'replace') return next
  if (!next || isEmptySelection(next)) return mode === 'intersect' ? null : base
  if (!base) return mode === 'subtract' ? null : next

  const grid = gridOver(changedBy(base, next, mode), size)
  if (!grid) return null
  const cells = rasterize(base, grid)
  merge(cells, rasterize(next, grid), mode)
  return cropped(cells, grid)
}

const NOWHERE: Rect = { x: 0, y: 0, width: 0, height: 0 }

/**
 * Where the combined selection can lie: within both regions' box for add, the base's for subtract
 * (what it takes away is all inside), where their boxes overlap for intersect — empty when they
 * do not. A small marquee on an 8K picture is then decided pixel by pixel, rather than on cells
 * coarsened to fit the whole document.
 */
function changedBy(
  base: NonNullable<CanvasSelection>,
  next: NonNullable<CanvasSelection>,
  mode: Exclude<SelectionMode, 'replace'>,
): Rect {
  const one = selectionBounds(base) ?? NOWHERE
  if (mode === 'subtract') return one
  const other = selectionBounds(next) ?? NOWHERE
  // The near edges are the outer ones for a union and the inner ones for an overlap.
  const near = mode === 'add' ? Math.min : Math.max
  const far = mode === 'add' ? Math.max : Math.min
  const x = near(one.x, other.x)
  const y = near(one.y, other.y)
  return {
    x,
    y,
    width: far(one.x + one.width, other.x + other.width) - x,
    height: far(one.y + one.height, other.y + other.height) - y,
  }
}

/**
 * `other` laid into `cells`, cell by cell; one loop per mode, so no cell asks which. The more taken
 * of the two for a union, the less for an overlap, and what `other` leaves of a cell for a
 * subtraction: on hard cells (`FULL` or 0) the bitwise or, and and and-not, and on a feathered
 * edge a fade that stays a fade.
 */
function merge(
  cells: Uint8Array,
  other: Uint8Array,
  mode: Exclude<SelectionMode, 'replace'>,
): void {
  const count = cells.length
  if (mode === 'add')
    for (let at = 0; at < count; at += 1) cells[at] = Math.max(cells[at], other[at])
  else if (mode === 'intersect')
    for (let at = 0; at < count; at += 1) cells[at] = Math.min(cells[at], other[at])
  else for (let at = 0; at < count; at += 1) cells[at] = Math.min(cells[at], FULL - other[at])
}

/**
 * What a vector path selects, as Photoshop's Make Selection makes it: its inside as a fill finds
 * it (`regionsOf`) — one region with no hole stays the exact lasso it is, the rest are laid on the
 * raster a combine makes. Null when it encloses nothing.
 */
export function pathSelection(contours: readonly Contour[], size: Size): CanvasSelection {
  let selected: CanvasSelection = null
  for (const { outer, holes } of regionsOf(contours)) {
    let region: CanvasSelection = { kind: 'lasso', points: outer }
    for (const hole of holes)
      region = combineSelections(region, { kind: 'lasso', points: hole }, 'subtract', size)
    selected = selected ? combineSelections(selected, region, 'add', size) : region
  }
  return selected
}

/** Everything the selection leaves out, inside the document. Nothing selected has no inverse. */
export function invertSelection(selection: CanvasSelection, size: Size): CanvasSelection {
  if (!selection) return null
  const grid = wholeGrid(size)
  if (!grid) return null
  const cells = rasterize(selection, grid)
  for (let index = 0; index < cells.length; index += 1) cells[index] = cells[index] ^ FULL
  return cropped(cells, grid)
}

/**
 * How many cells across and down a raster laid over the whole document holds — one per pixel up to
 * `MAX_CELLS`, as an inverse is laid: what the magic wand reads a layer at. Null for no document.
 */
export function cellsOver(size: Size): Size | null {
  const grid = wholeGrid(size)
  return grid && { width: grid.columns.count, height: grid.rows.count }
}

/**
 * `cells` (0 to `FULL`, `cellsOver(size)` of them, row by row) as a selection: cut down to the box
 * they fill, null when none is taken.
 */
export function selectionOfCells(cells: Uint8Array, size: Size): RasterSelection | null {
  const grid = wholeGrid(size)
  return grid && cropped(cells, grid)
}

/**
 * The other way: a selection laid over the whole picture's cells (`cellsOver`), as the wand reads
 * a layer — what the selections grown from colour start from. Null for no picture.
 */
export function cellsOfSelection(selection: CanvasSelection, size: Size): Uint8Array | null {
  const grid = wholeGrid(size)
  if (!grid) return null
  return selection
    ? rasterize(selection, grid)
    : new Uint8Array(grid.columns.count * grid.rows.count)
}

function wholeGrid(size: Size): Grid | null {
  return gridOver({ x: 0, y: 0, width: size.width, height: size.height }, size)
}

/**
 * What a selected cell holds; 0 is a cell left out, and what lies between is partly taken — a
 * feathered edge. The wand's cells hold the same.
 */
export const FULL = 255

/**
 * The most cells a combine lays out: about 2048², where every pass below is a few milliseconds.
 * One cell per pixel up to that; a larger region gets coarser cells, which only a marquee drawn at
 * full zoom across most of an 8K picture would ever tell apart.
 */
const MAX_CELLS = 2048 * 2048

/**
 * How many pixels a cell of a grid laid over `area` spans: one up to the cap, more past it — what
 * a margin counted in cells is turned into pixels by.
 */
export const cellSpan = (area: Rect): number =>
  Math.max(1, Math.sqrt((Math.max(0, area.width) * Math.max(0, area.height)) / MAX_CELLS))

/** One side of the grid: `count` cells across `extent` pixels from `start`. */
type Side = { start: number; extent: number; count: number }

/** A region of the document cut into cells: `columns` along x, `rows` along y. */
export type Grid = { columns: Side; rows: Side }

/**
 * `area` in whole pixels, cut to the document — which no selection reaches past — and into cells,
 * one per pixel while the cap allows: their lines then fall on the pixels' own. Null when nothing
 * of it is left.
 */
export function gridOver(area: Rect, size: Size): Grid | null {
  const { x, y, width, height } = coveredBy(area, size)
  if (!(width > 0 && height > 0)) return null
  const shrink = Math.min(1, Math.sqrt(MAX_CELLS / (width * height)))
  return {
    columns: { start: x, extent: width, count: Math.max(1, Math.floor(width * shrink)) },
    rows: { start: y, extent: height, count: Math.max(1, Math.floor(height * shrink)) },
  }
}

/**
 * Where cell line `index` falls along a side. Multiplied before divided, so the last line lands
 * on the region's edge exactly rather than a rounding short of it.
 */
function lineAt(side: Side, index: number): number {
  return side.start + (index * side.extent) / side.count
}

/**
 * The cells whose CENTRE the selection holds, one scanline at a time: a span per row is filled
 * natively, where a test per cell would cost a call each for four million of them.
 */
export function rasterize(selection: NonNullable<CanvasSelection>, grid: Grid): Uint8Array {
  const cells = new Uint8Array(grid.columns.count * grid.rows.count)
  if (selection.kind === 'raster') {
    sampleRaster(cells, selection, grid)
    return cells
  }
  const bounds = selectionBounds(selection)
  if (!bounds) return cells
  const spans = spansOf(selection)
  const [first, last] = indexRange(grid.rows, bounds.y, bounds.y + bounds.height)
  for (let row = first; row < last; row += 1) {
    spans(lineAt(grid.rows, row + 0.5), (from, to) => fillSpan(cells, row, from, to, grid))
  }
  return cells
}

/** Cells `[first, last)` of a side whose centres fall in `[from, to)`. */
function indexRange(side: Side, from: number, to: number): [number, number] {
  const cell = (at: number) => Math.ceil(((at - side.start) * side.count) / side.extent - 0.5)
  const first = Math.max(0, cell(from))
  const last = Math.min(side.count, cell(to))
  return [first, Math.max(first, last)]
}

function fillSpan(cells: Uint8Array, row: number, from: number, to: number, grid: Grid): void {
  const [first, last] = indexRange(grid.columns, from, to)
  const offset = row * grid.columns.count
  if (last > first) cells.fill(FULL, offset + first, offset + last)
}

type Spans = (y: number, span: (from: number, to: number) => void) => void

/** Where one row crosses a vector shape, as the spans between: analytic but for the lasso. */
function spansOf(selection: Exclude<CanvasSelection, RasterSelection | null>): Spans {
  if (selection.kind === 'lasso') return lassoSpans(selection.points)

  const { x, y, width, height } = selection.rect
  if (selection.kind === 'rect') {
    return (row, span) => {
      if (row >= y && row < y + height) span(x, x + width)
    }
  }

  const radiusX = width / 2
  const radiusY = height / 2
  return (row, span) => {
    if (radiusX <= 0 || radiusY <= 0) return
    const across = (row - (y + radiusY)) / radiusY
    if (across * across >= 1) return
    const half = radiusX * Math.sqrt(1 - across * across)
    span(x + radiusX - half, x + radiusX + half)
  }
}

/**
 * Even-odd, as `selectionHolds` decides a lasso: the crossings of a row, sorted, pair up into
 * the spans inside. The outline is closed on the fly, last point back to the first.
 */
function lassoSpans(points: readonly Point[]): Spans {
  const count = points.length
  const xs = Float64Array.from(points, point => point.x)
  const ys = Float64Array.from(points, point => point.y)
  const crossings = new Float64Array(count)
  return (row, span) => {
    let found = 0
    for (let at = 0, previous = count - 1; at < count; previous = at, at += 1) {
      if (ys[at] > row === ys[previous] > row) continue
      crossings[found] =
        xs[at] + ((row - ys[at]) * (xs[previous] - xs[at])) / (ys[previous] - ys[at])
      found += 1
    }
    const sorted = crossings.subarray(0, found).sort()
    for (let pair = 0; pair + 1 < found; pair += 2) span(sorted[pair], sorted[pair + 1])
  }
}

/** A raster read at each cell's centre, how much it takes there kept: a soft edge stays soft. */
function sampleRaster(cells: Uint8Array, source: RasterSelection, grid: Grid): void {
  const { bounds, width, height, alpha } = source
  if (width <= 0 || height <= 0 || bounds.width <= 0 || bounds.height <= 0) return

  const { columns, rows } = grid
  const [firstRow, lastRow] = indexRange(rows, bounds.y, bounds.y + bounds.height)
  const [firstColumn, lastColumn] = indexRange(columns, bounds.x, bounds.x + bounds.width)
  for (let row = firstRow; row < lastRow; row += 1) {
    const y = lineAt(rows, row + 0.5)
    const sourceRow = Math.floor(((y - bounds.y) / bounds.height) * height)
    if (sourceRow < 0 || sourceRow >= height) continue
    for (let column = firstColumn; column < lastColumn; column += 1) {
      const x = lineAt(columns, column + 0.5)
      const sourceColumn = Math.floor(((x - bounds.x) / bounds.width) * width)
      if (sourceColumn < 0 || sourceColumn >= width) continue
      cells[row * columns.count + column] = alpha[sourceRow * width + sourceColumn]
    }
  }
}

/** The first cell of `[from, to)` taken at all, or -1: a loop, a soft edge being any value. */
function firstTaken(cells: Uint8Array, from: number, to: number): number {
  for (let at = from; at < to; at += 1) if (cells[at] !== 0) return at
  return -1
}

/** The last cell of `[from, to)` taken at all, or -1. */
function lastTaken(cells: Uint8Array, from: number, to: number): number {
  for (let at = to - 1; at >= from; at -= 1) if (cells[at] !== 0) return at
  return -1
}

/**
 * The cells cut down to the box they fill — partly taken ones included — so the selection's
 * bounds say where it is: what the brush clips against first, and what a moved selection is
 * snapped by. `null` when none is left.
 */
export function cropped(cells: Uint8Array, grid: Grid): RasterSelection | null {
  const { columns, rows } = grid
  let top = -1
  let bottom = -1
  let left = columns.count
  let right = -1
  for (let row = 0; row < rows.count; row += 1) {
    const from = row * columns.count
    const first = firstTaken(cells, from, from + columns.count)
    if (first < 0) continue
    if (top < 0) top = row
    bottom = row
    left = Math.min(left, first - from)
    right = Math.max(right, lastTaken(cells, from, from + columns.count) - from)
  }
  if (top < 0) return null

  const width = right - left + 1
  const height = bottom - top + 1
  const alpha = new Uint8Array(width * height)
  for (let row = top; row <= bottom; row += 1) {
    const from = row * columns.count + left
    alpha.set(cells.subarray(from, from + width), (row - top) * width)
  }
  const x = lineAt(columns, left)
  const y = lineAt(rows, top)
  const bounds: Rect = {
    x,
    y,
    width: lineAt(columns, right + 1) - x,
    height: lineAt(rows, bottom + 1) - y,
  }
  return { kind: 'raster', bounds, width, height, alpha }
}
