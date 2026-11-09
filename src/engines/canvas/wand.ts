import type { Point, Size } from '../core/geometry'
import { HALF, type CanvasSelection } from './canvasSelection'
import { cellsOfSelection, cellsOver, FULL, selectionOfCells } from './selectionOps'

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

/** RGBA bytes row by row, straight (`straightPixels`): a half-transparent red is 255, 0, 0, 128. */
export type WandPicture = { width: number; height: number; pixels: Uint8ClampedArray }

/**
 * The pixels the wand takes from a click on `seed`: those whose colour is within `tolerance` of
 * the seed's on each channel, alpha included — every one of the picture, or with `contiguous`
 * only those reached from the seed through others that are (4 neighbours: two regions touching
 * at a corner stay apart). Compared straight: premultiplied, a faint red and a faint black would read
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
 * per neighbour rather than comparing the same pixel up to four times. Written out channel by
 * channel, never through a tuple per pixel: a 2048² picture is four million of them a click.
 */
function likeSeed(picture: WandPicture, seed: number, tolerance: number): Uint8Array {
  const { pixels } = picture
  const count = picture.width * picture.height
  const near = new Uint8Array(count)
  // Straight bytes (`straightPixels`): a transparent pixel reads all nought, black.
  const alpha = pixels[seed * 4 + 3]
  const red = pixels[seed * 4]
  const green = pixels[seed * 4 + 1]
  const blue = pixels[seed * 4 + 2]
  for (let at = 0, byte = 0; at < count; at += 1, byte += 4) {
    if (
      Math.abs(pixels[byte + 3] - alpha) <= tolerance &&
      Math.abs(pixels[byte] - red) <= tolerance &&
      Math.abs(pixels[byte + 1] - green) <= tolerance &&
      Math.abs(pixels[byte + 2] - blue) <= tolerance
    )
      near[at] = FULL
  }
  return near
}

/**
 * A hard mask (`FULL` or 0) given a soft edge one pixel wide, as the wand's anti-aliasing does:
 * each cell takes the mean of the nine about it, held on its own side of half — a cell taken stays
 * at least half taken, one left out stays under — so the ants do not move, and a write fades over
 * the pixel either side of them. Past the edge of the picture the edge cells are repeated.
 */
export function antiAliased(mask: Uint8Array, width: number): Uint8Array {
  const soft = meanOfNine(mask, width, 1)
  for (let at = 0; at < mask.length; at += 1)
    soft[at] = mask[at] >= HALF ? Math.max(HALF, soft[at]) : Math.min(HALF - 1, soft[at])
  return soft
}

/**
 * Each value of `values` — `channels` of them a cell, `width` cells a row — the rounded mean of the
 * nine about it on its own channel, the edge cells repeated past the picture: a 3×3 box blur.
 *
 * One flat loop a pass: nested, the browser's compiler swapped in a fast copy of the inner loop
 * alone and fell back to the slow code at the end of every row — a 4096-pixel quick selection
 * read in 530 to 850 ms instead of 87.
 */
export function meanOfNine(values: Uint8Array, width: number, channels: number): Uint8Array {
  const line = width * channels
  const across = new Uint16Array(values.length)
  let start = 0
  for (let at = 0; at < values.length; at += 1) {
    if (at - start === line) start = at
    const left = at - channels < start ? at : at - channels
    const right = at + channels < start + line ? at + channels : at
    across[at] = values[left] + values[at] + values[right]
  }
  const mean = new Uint8Array(values.length)
  for (let at = 0; at < values.length; at += 1) {
    const above = at < line ? at : at - line
    const below = at + line < values.length ? at + line : at
    mean[at] = Math.round((across[above] + across[at] + across[below]) / 9)
  }
  return mean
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
    for (let channel = 0; channel < 4; channel += 1) {
      const value = pixels[byte + channel]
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
    if (
      inside(pixels[byte + 3], 3) &&
      inside(pixels[byte], 0) &&
      inside(pixels[byte + 1], 1) &&
      inside(pixels[byte + 2], 2)
    )
      near[at] = 1
  }
  return near
}

/**
 * `selection` with its edge softened a pixel wide, as the wand's `antiAlias` softens what it takes
 * (`antiAliased`): laid over the whole picture, the result a raster selection of it.
 */
export function antiAliasedSelection(selection: CanvasSelection, size: Size): CanvasSelection {
  const cells = cellsOfSelection(selection, size)
  const grid = cellsOver(size)
  if (!selection || !cells || !grid) return selection
  return selectionOfCells(antiAliased(cells, grid.width), size)
}
