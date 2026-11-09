/**
 * A picture of floats — a `.hdr` (Radiance RGBE) or a `.exr` (OpenEXR) sky: what the image editor
 * opens and saves of one, through the readers and writers a sky already decodes with (`rgbe.ts`,
 * `openExr.ts`). Linear light, values past 1 kept, top row first.
 */

import {
  exrFromPicture,
  exrHeaderOf,
  isOpenExr,
  pictureFromExr,
  plainExrLayout,
  type ExrLayout,
} from './openExr'
import { decodeRgbe, encodeRgbe, isRgbe, rgbeSizeOf } from './rgbe'

/**
 * How many bits a channel of a float picture holds on the GPU: half floats (16, what an `.exr` of
 * half floats holds, to 65504) or full ones (32, an `.exr` with a channel of floats, and every
 * `.hdr`, whose shared exponent reaches far past what a half holds — a sun in a sky does).
 */
export type PixelDepth = 'half' | 'float'

/** The two files a float picture is: by its extension, what a save writes back. */
export type FloatFormat = 'rgbe' | 'exr'

/**
 * What a float picture's file says of it before its pixels are decoded: its size, its depth, and
 * of an `.exr` how it is laid out (`ExrLayout`), which a save writes back.
 */
export type FloatHeader = { width: number; height: number; depth: PixelDepth; exr?: ExrLayout }

/**
 * A float picture's light: RGBA in linear light, past 1 kept, top row first. Straight — each colour
 * out of its alpha — as the engine reads it back and a save takes it; premultiplied as a file holds
 * it, once decoded (`decodeFloatPicture`).
 */
export type FloatImage = { width: number; height: number; pixels: Float32Array<ArrayBuffer> }

/** A float picture as a save writes it: its light, straight, its depth, the layout of its `.exr`. */
export type FloatPicture = FloatImage & Pick<FloatHeader, 'depth' | 'exr'>

/** The files of floats the image editor paints, by extension, and the format each is saved in. */
const FLOAT_FORMATS = new Map<string, FloatFormat>([
  ['.hdr', 'rgbe'],
  ['.exr', 'exr'],
])

/** The extensions of the float pictures the image editor paints. */
export const FLOAT_PICTURE_EXTENSIONS: readonly string[] = [...FLOAT_FORMATS.keys()]

/** The format a float picture of `extension` is saved in, or null for any other picture. */
export const floatFormatOf = (extension: string): FloatFormat | null =>
  FLOAT_FORMATS.get(extension) ?? null

/** Whether the bytes are a float picture, by what they open on. */
export const isFloatFile = (bytes: Uint8Array): boolean => isRgbe(bytes) || isOpenExr(bytes)

/**
 * A float picture's size and depth off its header alone, never a pixel decoded: half floats when
 * every channel it reads is of halves, full ones otherwise.
 */
export function floatHeaderOf(bytes: Uint8Array): FloatHeader {
  if (isRgbe(bytes)) return { ...rgbeSizeOf(bytes), depth: 'float' }
  const { width, height, layout } = exrHeaderOf(bytes)
  const half = layout.channels.every(({ type }) => type === 'half')
  return { width, height, depth: half ? 'half' : 'float', exr: layout }
}

/**
 * A float picture's pixels, whole — never reduced, as a sky's viewer reduces them — premultiplied
 * as its file holds them: OpenEXR stores each colour multiplied by its alpha, and a Radiance file
 * is opaque. A surface holds them so as they are.
 */
export function decodeFloatPicture(bytes: Uint8Array): FloatImage {
  if (isRgbe(bytes)) return decodeRgbe(bytes)
  return pictureFromExr(bytes, { keepAlpha: true })
}

/** A float picture's file, and whether some of its pixels were less than opaque. */
export type FloatFile = { bytes: Uint8Array<ArrayBuffer>; transparent: boolean }

/**
 * A float picture as the bytes of its file, from its straight light — whose pixels are the
 * writer's from then on. Radiance RGBE holds no alpha: each pixel's colour as it stands, its
 * transparency lost (`transparent` says there was some). OpenEXR laid out as it was read (`exr`),
 * else afresh in half or full floats as `depth` says; with an alpha — an `A` channel added to a
 * layout without one, the one change to it — when some pixel is less than opaque, each colour then
 * multiplied by it, as the format stores colours.
 */
export function encodeFloatPicture(
  format: FloatFormat,
  { width, height, pixels, depth, exr }: FloatPicture,
): FloatFile {
  const transparent = hasAlpha(pixels)
  if (format === 'rgbe') return { bytes: encodeRgbe(pixels, width, height), transparent }
  const plain = () => plainExrLayout(width, height, { half: depth === 'half', alpha: transparent })
  const layout = exr ? (transparent ? withAlpha(exr, depth) : exr) : plain()
  if (layout.channels.some(({ from }) => from === 3)) premultiply(pixels)
  return { bytes: exrFromPicture(width, height, pixels, layout), transparent }
}

/**
 * `layout` with an alpha: as it is when it has one, else with an `A` channel first, in the
 * alphabetical order the format requires, of the picture's `depth`.
 */
function withAlpha(layout: ExrLayout, depth: PixelDepth): ExrLayout {
  if (layout.channels.some(({ from }) => from === 3)) return layout
  const alpha = {
    name: 'A',
    type: depth === 'half' ? 'half' : 'float',
    from: 3,
  } satisfies ExrLayout['channels'][number]
  const channels = [...layout.channels, alpha].sort((one, other) =>
    one.name < other.name ? -1 : one.name > other.name ? 1 : 0,
  )
  return { ...layout, channels }
}

/** Each colour of RGBA `pixels` multiplied by its alpha, in place. */
function premultiply(pixels: Float32Array): void {
  for (let at = 0; at < pixels.length; at += 4) {
    const alpha = pixels[at + 3]
    if (alpha === 1) continue
    pixels[at] *= alpha
    pixels[at + 1] *= alpha
    pixels[at + 2] *= alpha
  }
}

/** Whether some pixel of RGBA `pixels` is less than opaque. */
function hasAlpha(pixels: Float32Array): boolean {
  for (let at = 3; at < pixels.length; at += 4) if (pixels[at] < 1) return true
  return false
}
