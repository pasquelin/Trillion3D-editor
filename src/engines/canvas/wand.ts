import type { Point } from '../core/geometry'
import { HALF } from './canvasSelection'
import { FULL } from './selectionOps'

/**
 * How the magic wand reads a click: how far a colour may stray, whether it must touch, whether its
 * edge is softened a pixel wide (`antiAlias`), and whether it reads the picture as it is seen
 * rather than the armed layer alone (`sampleAll`).
 */
export type WandOptions = {
  tolerance: number
  contiguous: boolean
  antiAlias: boolean
  sampleAll: boolean
}

/** The farthest a channel can stray: 255 takes every pixel of the layer. */
export const MAX_TOLERANCE = 255

/**
 * As Photoshop opens its wand: close shades taken, only what touches the click, a soft edge, the
 * armed layer read alone.
 */
export const DEFAULT_WAND: WandOptions = {
  tolerance: 32,
  contiguous: true,
  antiAlias: true,
  sampleAll: false,
}

/**
 * RGBA bytes row by row, PREMULTIPLIED — as the GPU hands a read back: a half-transparent red
 * arrives as 128, 0, 0, 128.
 */
export type WandPicture = { width: number; height: number; pixels: ArrayLike<number> }

/**
 * The pixels the wand takes from a click on `seed`: those whose colour is within `tolerance` of
 * the seed's on each channel, alpha included — every one of the picture, or with `contiguous`
 * only those reached from the seed through others that are (4 neighbours: two regions touching
 * at a corner stay apart). Compared STRAIGHT: premultiplied, a faint red and a faint black read
 * as the same near-zero numbers. One cell per pixel, `FULL` or 0; nothing for a seed off it.
 */
export function wandMask(
  picture: WandPicture,
  seed: Point,
  tolerance: number,
  contiguous: boolean,
): Uint8Array {
  const { width, height } = picture
  const count = width * height
  const mask = new Uint8Array(count)
  if (seed.x < 0 || seed.y < 0 || seed.x >= width || seed.y >= height) return mask

  const near = likeSeed(picture, seed.y * width + seed.x, tolerance)
  if (!contiguous) return near

  // Marked as it is pushed, so no pixel goes on the stack twice: the stack never outgrows it.
  const stack = new Int32Array(count)
  let top = 0
  const reach = (at: number): void => {
    if (near[at] === 0 || mask[at] !== 0) return
    mask[at] = FULL
    stack[top] = at
    top += 1
  }
  reach(seed.y * width + seed.x)
  while (top > 0) {
    top -= 1
    const at = stack[top]
    const x = at % width
    if (x > 0) reach(at - 1)
    if (x < width - 1) reach(at + 1)
    if (at >= width) reach(at - width)
    if (at < count - width) reach(at + width)
  }
  return mask
}

/**
 * Every pixel within `tolerance` of the one at `seed`, in one pass: the flood then tests a byte
 * per neighbour rather than unpremultiplying the same pixel up to four times. Written out channel
 * by channel, never through a tuple per pixel: a 2048² picture is four million of them a click.
 */
function likeSeed(picture: WandPicture, seed: number, tolerance: number): Uint8Array {
  const { pixels } = picture
  const count = picture.width * picture.height
  const near = new Uint8Array(count)
  const alpha = pixels[seed * 4 + 3]
  const red = straight(pixels, seed * 4, alpha)
  const green = straight(pixels, seed * 4 + 1, alpha)
  const blue = straight(pixels, seed * 4 + 2, alpha)
  for (let at = 0, byte = 0; at < count; at += 1, byte += 4) {
    const a = pixels[byte + 3]
    if (
      Math.abs(a - alpha) <= tolerance &&
      Math.abs(straight(pixels, byte, a) - red) <= tolerance &&
      Math.abs(straight(pixels, byte + 1, a) - green) <= tolerance &&
      Math.abs(straight(pixels, byte + 2, a) - blue) <= tolerance
    )
      near[at] = FULL
  }
  return near
}

/** One channel of a pixel straight. A transparent pixel has no colour: it reads as black. */
export const straight = (pixels: ArrayLike<number>, at: number, alpha: number): number =>
  alpha === 0 ? 0 : Math.min(255, Math.round((pixels[at] * 255) / alpha))

/**
 * A hard mask (`FULL` or 0) given a soft edge one pixel wide, as the wand's anti-aliasing does:
 * each cell takes the mean of the nine about it, held on its own side of half — a cell taken stays
 * at least half taken, one left out stays under — so the ants do not move, and a write fades over
 * the pixel either side of them. Past the edge of the picture the edge cells are repeated.
 */
export function antiAliased(mask: Uint8Array, width: number, height: number): Uint8Array {
  const across = new Uint16Array(mask.length)
  for (let row = 0; row < height; row += 1) {
    const start = row * width
    for (let column = 0; column < width; column += 1) {
      const left = column > 0 ? column - 1 : 0
      const right = column < width - 1 ? column + 1 : column
      across[start + column] = mask[start + left] + mask[start + column] + mask[start + right]
    }
  }
  const soft = new Uint8Array(mask.length)
  for (let row = 0; row < height; row += 1) {
    const above = (row > 0 ? row - 1 : 0) * width
    const below = (row < height - 1 ? row + 1 : row) * width
    const start = row * width
    for (let column = 0; column < width; column += 1) {
      const mean = Math.round(
        (across[above + column] + across[start + column] + across[below + column]) / 9,
      )
      soft[start + column] =
        mask[start + column] >= HALF ? Math.max(HALF, mean) : Math.min(HALF - 1, mean)
    }
  }
  return soft
}

/**
 * Select › Grow and Similar: what `taken` (cells 0 to `FULL`, at least half for those taken) holds,
 * with every pixel whose colour falls within `tolerance` of the range the taken ones span, on each
 * channel, alpha included — those reached from the selection through such pixels when
 * `contiguous` (Grow), else every one of the picture (Similar). Each Grow therefore reaches a
 * little further, as Photoshop's does. Unchanged when nothing is taken.
 */
export function likeTaken(
  picture: WandPicture,
  taken: Uint8Array,
  tolerance: number,
  contiguous: boolean,
): Uint8Array {
  const grown = taken.slice()
  const range = takenRange(picture, taken)
  if (!range) return grown
  const near = withinRange(picture, range, tolerance)
  if (!contiguous) {
    for (let at = 0; at < grown.length; at += 1) if (near[at]) grown[at] = FULL
    return grown
  }
  const { width } = picture
  const count = grown.length
  const stack = new Int32Array(count)
  let top = 0
  for (let at = 0; at < count; at += 1) {
    if (grown[at] < HALF) continue
    stack[top] = at
    top += 1
  }
  const reach = (at: number): void => {
    if (!near[at] || grown[at] >= HALF) return
    grown[at] = FULL
    stack[top] = at
    top += 1
  }
  while (top > 0) {
    top -= 1
    const at = stack[top]
    const x = at % width
    if (x > 0) reach(at - 1)
    if (x < width - 1) reach(at + 1)
    if (at >= width) reach(at - width)
    if (at < count - width) reach(at + width)
  }
  return grown
}

/** Each channel's least and most, straight, alpha included, over the cells at least half taken. */
type Range = { low: Float32Array; high: Float32Array }

function takenRange(picture: WandPicture, taken: Uint8Array): Range | null {
  const low = Float32Array.of(255, 255, 255, 255)
  const high = Float32Array.of(0, 0, 0, 0)
  const { pixels } = picture
  let any = false
  for (let at = 0, byte = 0; at < taken.length; at += 1, byte += 4) {
    if (taken[at] < HALF) continue
    any = true
    const alpha = pixels[byte + 3]
    for (let channel = 0; channel < 4; channel += 1) {
      const value = channel === 3 ? alpha : straight(pixels, byte + channel, alpha)
      if (value < low[channel]) low[channel] = value
      if (value > high[channel]) high[channel] = value
    }
  }
  return any ? { low, high } : null
}

/** Every pixel inside the range, widened by `tolerance` each way, one pass as `likeSeed` is. */
function withinRange(picture: WandPicture, range: Range, tolerance: number): Uint8Array {
  const { pixels } = picture
  const count = picture.width * picture.height
  const near = new Uint8Array(count)
  const { low, high } = range
  const inside = (value: number, channel: number) =>
    value >= low[channel] - tolerance && value <= high[channel] + tolerance
  for (let at = 0, byte = 0; at < count; at += 1, byte += 4) {
    const alpha = pixels[byte + 3]
    if (
      inside(alpha, 3) &&
      inside(straight(pixels, byte, alpha), 0) &&
      inside(straight(pixels, byte + 1, alpha), 1) &&
      inside(straight(pixels, byte + 2, alpha), 2)
    )
      near[at] = 1
  }
  return near
}
