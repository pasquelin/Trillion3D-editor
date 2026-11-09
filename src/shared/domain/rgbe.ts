/**
 * Radiance RGBE — the `.hdr` file, by hand, ported from AI Desktop Studio. A text header, a
 * resolution line, then one byte each for red, green, blue and a SHARED exponent: three mantissas
 * and one power of two, which buys far more range than eight bits a channel while staying eight
 * bits a channel.
 */

import { clamp } from '../numeric'
import { addRow, meanGrid, meanPicture } from './meanGrid'

/** What Radiance opens on, and the only variant this writes. `-Y` then `+X` is the usual order. */
const HEADER = '#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n'

const SIGNATURE = [0x23, 0x3f]

/** The brightest a channel holds: a mantissa of 255 under the largest exponent, 127. */
const RGBE_MAX = 2 ** 127

/**
 * A channel as RGBE can hold it: a NaN as nothing, anything past the brightest — infinity, which a
 * sum of floats reaches — as the brightest. Written as it came, the whole pixel would turn black.
 */
const held = (value: number): number => (Number.isNaN(value) ? 0 : Math.min(value, RGBE_MAX))

/** Scanlines shorter or longer than these are never run-length encoded, by the format's own rule. */
const RUN_MIN_WIDTH = 8
const RUN_MAX_WIDTH = 0x7fff

type RgbePicture = {
  width: number
  height: number
  /** RGBA, linear light, top row first. */
  pixels: Float32Array<ArrayBuffer>
}

/** Whether the bytes open on `#?`, as `#?RADIANCE` and `#?RGBE` both do. */
export function isRgbe(bytes: Uint8Array): boolean {
  return SIGNATURE.every((byte, at) => bytes[at] === byte)
}

/**
 * One pixel, as four bytes: the exact inverse of `decodeRgbe`, whose scale is three's `RGBELoader`
 * (a mantissa over 255). The exponent is the one that holds the LARGEST of the three channels, so
 * none of them overflows its byte; each mantissa is rounded, not cut: a value read from a file is
 * then written back to the very bytes' value, and a picture opened, edited elsewhere and saved
 * keeps every pixel it did not touch. `frexp` by hand, which JavaScript lacks.
 */
function rgbeOf(red: number, green: number, blue: number, into: Uint8Array, at: number): void {
  const brightest = Math.max(red, green, blue)

  // Black: four zeros is how Radiance spells a pixel of nothing.
  if (!(brightest > 1e-32)) {
    into.fill(0, at, at + 4)
    return
  }

  const exponent = Math.ceil(Math.log2(brightest))
  const scale = 255 / 2 ** exponent
  const byte = (value: number): number => clamp(Math.round(value * scale), 0, 255)

  into[at] = byte(red)
  into[at + 1] = byte(green)
  into[at + 2] = byte(blue)
  // Biased by 128, which is what lets one byte carry an exponent that goes both ways.
  into[at + 3] = clamp(exponent + 128, 0, 255)
}

/**
 * A `.hdr` file of `pixels`, RGBA, top row first, as the `-Y` header says. Written flat, no
 * run-length pass: the format makes it optional, every reader takes both, and a sky's pixels
 * barely repeat. Alpha is dropped: Radiance has no fourth channel to put it in.
 */
export function encodeRgbe(
  pixels: Float32Array,
  width: number,
  height: number,
): Uint8Array<ArrayBuffer> {
  const header = new TextEncoder().encode(`${HEADER}-Y ${height} +X ${width}\n`)
  const file = new Uint8Array(header.length + width * height * 4)
  file.set(header)
  let at = header.length
  for (let from = 0; from < width * height * 4; from += 4) {
    rgbeOf(held(pixels[from]), held(pixels[from + 1]), held(pixels[from + 2]), file, at)
    at += 4
  }
  return file
}

/** A header's line and where the next one starts. */
function lineAt(bytes: Uint8Array, start: number): { text: string; next: number } {
  const end = bytes.indexOf(0x0a, start)
  if (end < 0) throw new Error('The Radiance file is truncated')
  return { text: String.fromCharCode(...bytes.subarray(start, end)), next: end + 1 }
}

/** One scanline of four separately run-length encoded channels, into `row`. */
function runsInto(bytes: Uint8Array, start: number, width: number, row: Uint8Array): number {
  let at = start
  for (let channel = 0; channel < 4; channel++) {
    let x = 0
    while (x < width) {
      if (at >= bytes.length) throw new Error('The Radiance file is truncated')
      const count = bytes[at++]
      // Above 128 is a run of one value, at or below is that many literal values.
      const run = count > 128 ? count - 128 : count
      if (run === 0 || x + run > width) throw new Error('The Radiance file is corrupt')
      for (let k = 0; k < run; k++) {
        row[(x + k) * 4 + channel] = count > 128 ? bytes[at] : bytes[at + k]
      }
      at += count > 128 ? 1 : run
      x += run
    }
  }
  return at
}

/** A file's size, and where its pixels start: its header read, its resolution line parsed. */
function headerOf(bytes: Uint8Array): { width: number; height: number; body: number } {
  if (!isRgbe(bytes)) throw new Error('The file is not a Radiance picture')
  let at = 0
  let line = lineAt(bytes, at)
  while (line.text !== '') {
    at = line.next
    line = lineAt(bytes, at)
  }
  const size = lineAt(bytes, line.next)
  const match = /^-Y (\d+) \+X (\d+)$/.exec(size.text)
  if (!match) throw new Error(`The Radiance picture's size is not supported: ${size.text}`)
  return { height: Number(match[1]), width: Number(match[2]), body: size.next }
}

/** A `.hdr` picture's size off its header, never a pixel decoded. */
export function rgbeSizeOf(bytes: Uint8Array): { width: number; height: number } {
  const { width, height } = headerOf(bytes)
  return { width, height }
}

/**
 * The bytes of a `.hdr` picture as linear light, the scale three's `RGBELoader` reads them with.
 * Past `maxWidth`, each row decoded is added into the reduced picture at once (`meanGrid`), so the
 * full-size picture of floats is never held.
 */
export function decodeRgbe(bytes: Uint8Array, maxWidth?: number): RgbePicture {
  const { width, height, body } = headerOf(bytes)
  let at = body

  const grid = maxWidth && width > maxWidth ? meanGrid(width, height, maxWidth) : null
  // Reduced, one row of floats is all it holds, filled again for every row.
  const pixels = new Float32Array(grid ? width * 4 : width * height * 4)
  const row = new Uint8Array(width * 4)
  for (let y = 0; y < height; y++) {
    const runs =
      width >= RUN_MIN_WIDTH &&
      width <= RUN_MAX_WIDTH &&
      bytes[at] === 2 &&
      bytes[at + 1] === 2 &&
      !(bytes[at + 2] & 0x80)
    if (runs) {
      at = runsInto(bytes, at + 4, width, row)
    } else {
      if (at + width * 4 > bytes.length) throw new Error('The Radiance file is truncated')
      row.set(bytes.subarray(at, at + width * 4))
      at += width * 4
    }
    const start = grid ? 0 : y * width * 4
    for (let x = 0; x < width; x++) {
      const from = x * 4
      const to = start + from
      const exponent = row[from + 3]
      const scale = exponent === 0 ? 0 : 2 ** (exponent - 128) / 255
      pixels[to] = row[from] * scale
      pixels[to + 1] = row[from + 1] * scale
      pixels[to + 2] = row[from + 2] * scale
      pixels[to + 3] = 1
    }
    if (grid) addRow(grid, y, pixels)
  }
  return grid ? meanPicture(grid) : { width, height, pixels }
}
