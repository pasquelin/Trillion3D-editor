import type { Size } from '../core/geometry'
import { HALF, selectionBounds, type CanvasSelection } from './canvasSelection'
import { cellSpan, cropped, FULL, gridOver, rasterize } from './selectionOps'
import { grownBy } from './tiles'

/**
 * Select › Modify, as every image editor has it: a selection made soft (feather), pushed out or
 * drawn in (expand, contract), cleaned of its specks and sharp corners (smooth), or turned into
 * the band along its edge (border).
 */
export type Refinement = 'feather' | 'expand' | 'contract' | 'smooth' | 'border'

export const REFINEMENTS: readonly Refinement[] = [
  'feather',
  'expand',
  'contract',
  'smooth',
  'border',
]

/** The most pixels a refinement reaches — Photoshop's own ceiling for expanding one. */
export const MAX_REFINE = 500

/** The least: half a pixel already softens an edge; nothing less changes a cell. */
export const MIN_REFINE = 0.5

/** How far a selection is modified until told otherwise: a few pixels, a visible change. */
export const DEFAULT_MODIFY = 4

/**
 * How far past the selection a refinement can reach, in pixels: a feather's three deviations, a
 * border's half width and the fade it is given, an expansion's distance. Contracting and smoothing
 * reach nothing outside: what lies beyond is only read.
 */
function reachOf(how: Refinement, by: number): number {
  if (how === 'feather') return Math.ceil(1.5 * by)
  if (how === 'expand') return Math.ceil(by)
  if (how === 'border') return Math.ceil(by / 2 + borderFade(by) * 1.5)
  if (how === 'smooth') return Math.ceil(by)
  return 0
}

/** How soft a border's band is: a quarter of its width, as Photoshop's comes out soft. */
const borderFade = (width: number): number => width / 4

/**
 * The selection refined by `by` picture pixels — a radius for the feather and the smoothing, a
 * distance for expanding and contracting, a width for the border — over the part of the picture
 * it can reach, at one cell per pixel up to the cap (`gridOver`). Feathering keeps a soft edge
 * soft; the others read the selection along its half-selected line and hand back a hard one, to
 * be feathered after if wanted, as one does in Photoshop. Null when nothing is left.
 *
 * The picture's edge is no edge of the selection: what touches it stays touching it — a whole
 * picture feathered or contracted stays whole, as Photoshop leaves it by default.
 */
export function refineSelection(
  selection: CanvasSelection,
  how: Refinement,
  by: number,
  size: Size,
): CanvasSelection {
  const bounds = selectionBounds(selection)
  if (!selection || !bounds) return null
  const reach = reachOf(how, by)
  // Two cells of slack past the reach: what lies just outside is read as left out.
  const area = grownBy(bounds, reach + 2 * cellSpan(grownBy(bounds, reach)))
  const grid = gridOver(area, size)
  if (!grid) return null
  const cells = rasterize(selection, grid)
  const width = grid.columns.count
  const height = grid.rows.count
  const radius = by * (width / grid.columns.extent)
  return cropped(REFINE[how](cells, width, height, radius), grid)
}

type Refine = (cells: Uint8Array, width: number, height: number, radius: number) => Uint8Array

const REFINE: Record<Refinement, Refine> = {
  feather: featherCells,
  expand: expandCells,
  contract: contractCells,
  smooth: smoothCells,
  border: borderCells,
}

/**
 * Softened by a Gaussian of half the radius for its deviation, so the fade spans about the radius
 * on either side of the edge: partly taken cells, which a write then fades along. Past the grid
 * the edge cells are repeated — left-out margin inside the picture, the picture's own edge at it.
 */
function featherCells(
  cells: Uint8Array,
  width: number,
  height: number,
  radius: number,
): Uint8Array {
  const blurred = blurred2d(Float32Array.from(cells), width, height, radius / 2)
  const soft = new Uint8Array(cells.length)
  for (let at = 0; at < soft.length; at += 1) soft[at] = Math.round(blurred[at])
  return soft
}

/** Pushed out by `radius` cells, every way alike: corners come out round, as a disc drawn round them. */
function expandCells(cells: Uint8Array, width: number, height: number, radius: number): Uint8Array {
  const near = squaredDistances(cells, width, height, true)
  const reach = radius * radius
  const grown = new Uint8Array(cells.length)
  for (let at = 0; at < grown.length; at += 1) if (near[at] <= reach) grown[at] = FULL
  return grown
}

/** Drawn in by `radius` cells: whatever lies within it of a cell left out goes. */
function contractCells(
  cells: Uint8Array,
  width: number,
  height: number,
  radius: number,
): Uint8Array {
  const near = squaredDistances(cells, width, height, false)
  const reach = radius * radius
  const kept = new Uint8Array(cells.length)
  for (let at = 0; at < kept.length; at += 1) if (near[at] > reach) kept[at] = FULL
  return kept
}

/**
 * Each cell taken when most of the square `radius` cells about it is — Photoshop's smoothing: a
 * speck smaller than half the square goes, a hole as small fills, a sharp corner rounds.
 */
function smoothCells(cells: Uint8Array, width: number, height: number, radius: number): Uint8Array {
  const reach = Math.max(1, Math.round(radius))
  const taken = new Float32Array(cells.length)
  for (let at = 0; at < taken.length; at += 1) taken[at] = cells[at] >= HALF ? 1 : 0
  const mean = boxed2d(taken, width, height, reach)
  const smooth = new Uint8Array(cells.length)
  for (let at = 0; at < smooth.length; at += 1) if (mean[at] >= 0.5) smooth[at] = FULL
  return smooth
}

/**
 * The band of `width` cells straddling the edge — half outside it, half inside — softened along
 * both its sides by a quarter of its width.
 */
function borderCells(cells: Uint8Array, width: number, height: number, band: number): Uint8Array {
  const half = (band / 2) * (band / 2)
  const outside = squaredDistances(cells, width, height, true)
  const inside = squaredDistances(cells, width, height, false)
  const ring = new Uint8Array(cells.length)
  for (let at = 0; at < ring.length; at += 1) {
    const distance = cells[at] >= HALF ? inside[at] : outside[at]
    if (distance <= half) ring[at] = FULL
  }
  const fade = borderFade(band)
  return fade < MIN_REFINE ? ring : featherCells(ring, width, height, fade)
}

/** Far enough to be nowhere, near enough that a float keeps a cell's worth of difference. */
const FAR = 1e12

/**
 * The squared distance from each cell's centre to the nearest cell taken (`taken`) or left out,
 * in cells — zero on those — by Felzenszwalb and Huttenlocher's two passes, along the rows then
 * along the columns, turned to rows: linear in the cells whatever the distances, so a 500-pixel
 * expansion costs what a 1-pixel one does. With no such cell on the grid, every cell is `FAR`.
 */
function squaredDistances(
  cells: Uint8Array,
  width: number,
  height: number,
  taken: boolean,
): Float64Array {
  const grid = new Float64Array(cells.length)
  for (let at = 0; at < cells.length; at += 1) grid[at] = cells[at] >= HALF === taken ? 0 : FAR
  const longest = Math.max(width, height)
  const envelope = {
    line: new Float64Array(longest),
    roots: new Int32Array(longest),
    bounds: new Float64Array(longest + 1),
  }
  const rows = (values: Float64Array, across: number, down: number) => {
    for (let row = 0; row < down; row += 1)
      lowerEnvelope(values.subarray(row * across, (row + 1) * across), envelope)
  }
  rows(grid, width, height)
  const turned = transposed(grid, width, height, new Float64Array(grid.length))
  rows(turned, height, width)
  return transposed(turned, height, width, grid)
}

/**
 * One line's distances, in place: the lower envelope of the parabolas rooted at each cell,
 * `f[q] + (x − q)²`, then read off at every cell. `scratch` is reused from line to line.
 */
function lowerEnvelope(
  f: Float64Array,
  scratch: { line: Float64Array; roots: Int32Array; bounds: Float64Array },
): void {
  const { line, roots, bounds } = scratch
  const length = f.length
  line.set(f)
  let top = 0
  roots[0] = 0
  bounds[0] = -Infinity
  bounds[1] = Infinity
  for (let q = 1; q < length; q += 1) {
    const lifted = line[q] + q * q
    let root = roots[top]
    let s = (lifted - (line[root] + root * root)) / (2 * (q - root))
    while (s <= bounds[top]) {
      top -= 1
      root = roots[top]
      s = (lifted - (line[root] + root * root)) / (2 * (q - root))
    }
    top += 1
    roots[top] = q
    bounds[top] = s
    bounds[top + 1] = Infinity
  }
  top = 0
  for (let q = 0; q < length; q += 1) {
    while (bounds[top + 1] < q) top += 1
    const root = roots[top]
    f[q] = (q - root) * (q - root) + line[root]
  }
}

/** Rows become columns, into `into`: what lets every pass run along memory rather than across it. */
function transposed<T extends Float32Array | Float64Array>(
  values: T,
  width: number,
  height: number,
  into: T,
): T {
  for (let row = 0; row < height; row += 1) {
    const from = row * width
    for (let column = 0; column < width; column += 1)
      into[column * height + row] = values[from + column]
  }
  return into
}

/** Under three deviations a box is too coarse a Gaussian: the kernel itself is laid then. */
const BOX_FROM = 3

/** A Gaussian of deviation `sigma` cells, along the rows then down the columns. */
function blurred2d(
  values: Float32Array,
  width: number,
  height: number,
  sigma: number,
): Float32Array {
  if (sigma <= 0) return values
  if (sigma < BOX_FROM) {
    const kernel = gaussianKernel(sigma)
    return separable(values, width, height, (from, into) => convolveLine(from, into, kernel))
  }
  let blurred = values
  for (const reach of boxesFor(sigma)) blurred = boxed2d(blurred, width, height, reach)
  return blurred
}

/** The mean over the square `reach` cells about each cell, edge cells repeated past the grid. */
function boxed2d(values: Float32Array, width: number, height: number, reach: number): Float32Array {
  return separable(values, width, height, (from, into) => boxLine(from, into, reach))
}

/** What a pass does to one line, read from `from` into `into`, both as long. */
type LinePass = (from: Float32Array, into: Float32Array) => void

/** A line pass run along every row, then along every column — turned into rows first. */
function separable(
  values: Float32Array,
  width: number,
  height: number,
  pass: LinePass,
): Float32Array {
  const rows = (from: Float32Array, across: number, down: number): Float32Array => {
    const into = new Float32Array(from.length)
    for (let row = 0; row < down; row += 1) {
      const start = row * across
      pass(from.subarray(start, start + across), into.subarray(start, start + across))
    }
    return into
  }
  const across = rows(values, width, height)
  const turned = transposed(across, width, height, new Float32Array(values.length))
  return transposed(rows(turned, height, width), height, width, across)
}

/** A running sum: what enters on the right, less what leaves on the left, whatever the reach. */
function boxLine(from: Float32Array, into: Float32Array, reach: number): void {
  const last = from.length - 1
  const span = 2 * reach + 1
  let sum = 0
  for (let index = -reach; index <= reach; index += 1)
    sum += from[index < 0 ? 0 : index > last ? last : index]
  for (let index = 0; index <= last; index += 1) {
    into[index] = sum / span
    const entering = index + reach + 1
    const leaving = index - reach
    sum += from[entering > last ? last : entering] - from[leaving < 0 ? 0 : leaving]
  }
}

function convolveLine(from: Float32Array, into: Float32Array, kernel: Float32Array): void {
  const reach = (kernel.length - 1) / 2
  const last = from.length - 1
  for (let index = 0; index <= last; index += 1) {
    let sum = 0
    for (let tap = 0; tap < kernel.length; tap += 1) {
      const at = index + tap - reach
      sum += kernel[tap] * from[at < 0 ? 0 : at > last ? last : at]
    }
    into[index] = sum
  }
}

/** Weights to three deviations each side, adding up to one. */
function gaussianKernel(sigma: number): Float32Array {
  const reach = Math.max(1, Math.ceil(sigma * 3))
  const weights = Float32Array.from({ length: 2 * reach + 1 }, (_, at) =>
    Math.exp(-((at - reach) ** 2) / (2 * sigma * sigma)),
  )
  const total = weights.reduce((sum, weight) => sum + weight, 0)
  return weights.map(weight => weight / total)
}

/**
 * The reaches of three boxes whose run is a Gaussian of deviation `sigma` (Kutskir's widths): one
 * pass each, whatever the radius.
 */
function boxesFor(sigma: number): number[] {
  const passes = 3
  const ideal = Math.sqrt((12 * sigma * sigma) / passes + 1)
  let lower = Math.floor(ideal)
  if (lower % 2 === 0) lower -= 1
  const upper = lower + 2
  const lowerCount = Math.round(
    (12 * sigma * sigma - passes * lower * lower - 4 * passes * lower - 3 * passes) /
      (-4 * lower - 4),
  )
  return Array.from({ length: passes }, (_, pass) => ((pass < lowerCount ? lower : upper) - 1) / 2)
}
