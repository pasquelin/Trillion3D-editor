import type { Point } from '../core/geometry'
import { FULL } from './selectionOps'

/** How the magic wand reads a click: how far a colour may stray, and whether it must touch. */
export type WandOptions = { tolerance: number; contiguous: boolean }

/** The farthest a channel can stray: 255 takes every pixel of the layer. */
export const MAX_TOLERANCE = 255

/** As common editors open their wand: close shades taken, only what touches the click. */
export const DEFAULT_WAND: WandOptions = { tolerance: 32, contiguous: true }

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
const straight = (pixels: ArrayLike<number>, at: number, alpha: number): number =>
  alpha === 0 ? 0 : Math.min(255, Math.round((pixels[at] * 255) / alpha))
