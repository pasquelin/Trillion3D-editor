import type { Point } from '../core/geometry'
import { HALF } from './canvasSelection'
import { FULL } from './selectionOps'
import { straight, type WandPicture } from './wand'

/**
 * The quick selection brush: each dab takes the cells under it and grows from each of them into
 * the cells of like colour around, stopping at an edge — Photoshop's tool, by region growing
 * rather than its graph cut. It works on the cells the wand reads a picture at (`cellsOver`), so a
 * 4096² picture is grown on 2048² cells.
 */

/** Whether a stroke adds what it reaches to the selection or takes it away. */
export type QuickMode = 'add' | 'subtract'

/**
 * A picture as the brush reads it: each cell's colour straight, alpha included (`raw`), and the
 * same softened over its eight neighbours (`soft`) — the grain of a texture would otherwise read as
 * edges everywhere. A growth runs on the soft colours, then takes the ring of raw ones along its
 * edge the softening smeared: the last pixel before an edge is the region's.
 */
export type QuickPicture = { width: number; height: number; raw: Uint8Array; soft: Uint8Array }

/** The least a colour may stray from the cell a growth started at, on each channel. */
const BASE_TOLERANCE = 24

/** The most, however mottled the region under the brush is. */
const MAX_TOLERANCE = 72

/**
 * A growth steps to a neighbour only while the step itself is gentle — at most this share of the
 * tolerance: a soft gradient is crossed, an edge is not, even between two colours close enough.
 */
const STEP_SHARE = 0.5

/** The picture straight and softened, read once per stroke — or once for several, while unchanged. */
export function quickPicture(picture: WandPicture): QuickPicture {
  const { width, height, pixels } = picture
  const count = width * height
  const colours = new Uint8Array(count * 4)
  for (let byte = 0; byte < count * 4; byte += 4) {
    const alpha = pixels[byte + 3]
    colours[byte + 3] = alpha
    for (let channel = 0; channel < 3; channel += 1)
      colours[byte + channel] = straight(pixels, byte + channel, alpha)
  }
  return { width, height, raw: colours, soft: softened(colours, width, height) }
}

/** Each channel the mean of the nine cells about it, edge cells repeated past the picture. */
function softened(colours: Uint8Array, width: number, height: number): Uint8Array {
  const across = new Uint16Array(colours.length)
  for (let row = 0; row < height; row += 1) {
    for (let column = 0; column < width; column += 1) {
      const at = (row * width + column) * 4
      const left = column > 0 ? at - 4 : at
      const right = column < width - 1 ? at + 4 : at
      for (let channel = 0; channel < 4; channel += 1)
        across[at + channel] =
          colours[left + channel] + colours[at + channel] + colours[right + channel]
    }
  }
  const soft = new Uint8Array(colours.length)
  const line = width * 4
  for (let row = 0; row < height; row += 1) {
    for (let column = 0; column < width; column += 1) {
      const at = (row * width + column) * 4
      const above = row > 0 ? at - line : at
      const below = row < height - 1 ? at + line : at
      for (let channel = 0; channel < 4; channel += 1)
        soft[at + channel] = Math.round(
          (across[above + channel] + across[at + channel] + across[below + channel]) / 9,
        )
    }
  }
  return soft
}

/**
 * One stroke's growth: the picture it reads, the cells it changes (0 to `FULL`, laid over the
 * whole picture as `cellsOfSelection` lays a selection), and the stack its floods share.
 */
export type QuickStroke = {
  picture: QuickPicture
  mask: Uint8Array
  mode: QuickMode
  stack: number[]
}

/**
 * One dab at `centre` (in cells), `radius` cells wide: the cells under it taken — or, subtracting,
 * let go — and from each, every cell reached through neighbours whose softened colour stays within
 * the tolerance of that cell's and steps gently from the one before, then the raw ring along what
 * was reached. The tolerance follows the dab: the more mottled what it covers, the further a colour
 * may stray. Each cell changes once a stroke, so a stroke costs what it reaches, whatever its
 * dabs. Whether anything changed.
 */
export function quickDab(stroke: QuickStroke, centre: Point, radius: number): boolean {
  const { picture, mask, mode, stack } = stroke
  const { width, height, raw, soft } = picture
  const free = mode === 'add' ? (at: number) => mask[at] < HALF : (at: number) => mask[at] >= HALF
  const mark = mode === 'add' ? FULL : 0
  const disc = discCells(centre, radius, width, height)
  if (disc.length === 0) return false
  const tolerance = toleranceOver(soft, disc)
  const step = tolerance * STEP_SHARE
  const reached: number[] = []
  for (const seed of disc) {
    if (!free(seed)) continue
    mask[seed] = mark
    reached.push(seed)
    stack.push(seed, seed)
  }
  const reach = (next: number, from: number, origin: number): void => {
    if (!free(next)) return
    if (!like(soft, next, origin, tolerance) || !like(soft, next, from, step)) return
    mask[next] = mark
    reached.push(next)
    stack.push(next, origin)
  }
  // Each side written out, never a callback per cell: a dab can reach millions of them.
  const count = width * height
  while (stack.length > 0) {
    const origin = stack.pop() ?? 0
    const at = stack.pop() ?? 0
    const x = at % width
    if (x > 0) reach(at - 1, at, origin)
    if (x < width - 1) reach(at + 1, at, origin)
    if (at >= width) reach(at - width, at, origin)
    if (at < count - width) reach(at + width, at, origin)
  }
  // The ring the softening smeared: a neighbour as close to a reached cell in raw colour as a step
  // allows. Only reached cells are looked round, so the ring is one cell and no wider.
  const ring = (next: number, from: number): void => {
    if (free(next) && like(raw, next, from, step)) mask[next] = mark
  }
  for (const at of reached) {
    const x = at % width
    if (x > 0) ring(at - 1, at)
    if (x < width - 1) ring(at + 1, at)
    if (at >= width) ring(at - width, at)
    if (at < count - width) ring(at + width, at)
  }
  return reached.length > 0
}

/** Whether two cells' colours are within `within` of each other on every channel. */
function like(colours: Uint8Array, at: number, other: number, within: number): boolean {
  const one = at * 4
  const two = other * 4
  for (let channel = 0; channel < 4; channel += 1)
    if (Math.abs(colours[one + channel] - colours[two + channel]) > within) return false
  return true
}

/** The cells whose centre lies within `radius` of `centre`, on the picture. */
function discCells(centre: Point, radius: number, width: number, height: number): number[] {
  const cells: number[] = []
  const reach = Math.max(radius, 0.5)
  const top = Math.max(0, Math.floor(centre.y - reach))
  const bottom = Math.min(height - 1, Math.ceil(centre.y + reach))
  for (let row = top; row <= bottom; row += 1) {
    const dy = row + 0.5 - centre.y
    const half = reach * reach - dy * dy
    if (half < 0) continue
    const span = Math.sqrt(half)
    const left = Math.max(0, Math.ceil(centre.x - span - 0.5))
    const right = Math.min(width - 1, Math.floor(centre.x + span - 0.5))
    for (let column = left; column <= right; column += 1) cells.push(row * width + column)
  }
  return cells
}

/**
 * How far a colour may stray from its seed: the base, and twice the widest spread of any channel
 * under the dab, up to the most.
 */
function toleranceOver(colours: Uint8Array, cells: readonly number[]): number {
  let spread = 0
  for (let channel = 0; channel < 4; channel += 1) {
    let sum = 0
    let squares = 0
    for (const at of cells) {
      const value = colours[at * 4 + channel]
      sum += value
      squares += value * value
    }
    const mean = sum / cells.length
    spread = Math.max(spread, Math.sqrt(Math.max(0, squares / cells.length - mean * mean)))
  }
  return Math.min(MAX_TOLERANCE, BASE_TOLERANCE + 2 * spread)
}
