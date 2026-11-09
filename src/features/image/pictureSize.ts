import { PICTURE_MIMES, pictureKindOf } from '@shared/domain/pictureKind'
import type { Size } from '@/engines/core/geometry'

/**
 * A picture's size read off its header, without decoding a pixel: an 8K photo decoded only to
 * learn it is too large to open would ask for a quarter of a gigabyte first. PNG, JPEG and WebP —
 * what a game's pictures are —, and KTX2, which a glTF compresses for the graphics card; null for
 * any other, or a header this cannot read.
 */
export function pictureSizeOf(bytes: Uint8Array): Size | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  switch (pictureKindOf(bytes)) {
    case PICTURE_MIMES.png:
      return view.byteLength >= 24 ? sized(view.getUint32(16), view.getUint32(20)) : null
    case PICTURE_MIMES.jpeg:
      return jpegSize(view)
    case PICTURE_MIMES.webp:
      return webpSize(view)
    case PICTURE_MIMES.ktx2:
      return ktx2Size(view)
    default:
      return null
  }
}

/** A size worth answering: a header that says zero leaves the decoder to tell. */
const sized = (width: number, height: number): Size | null =>
  width > 0 && height > 0 ? { width, height } : null

/** The markers whose segment is a frame header (SOFn): all of C0–CF but DHT, JPG and DAC. */
const isFrameHeader = (marker: number): boolean =>
  marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc

/** The markers that stand alone, with no length after them: TEM, RSTn and SOI. */
const standsAlone = (marker: number): boolean =>
  marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)

/**
 * A JPEG's segments walked up to its frame header: precision, then height, then width — as the
 * picture is shown, its sides swapped when its EXIF turns it a quarter (`turnsQuarter`), as the
 * browser decodes it: a phone's portrait is stored lying down.
 */
function jpegSize(view: DataView): Size | null {
  let at = 2
  let turned = false
  while (at + 4 <= view.byteLength) {
    if (view.getUint8(at) !== 0xff) return null
    const marker = view.getUint8(at + 1)
    // Fill bytes before a marker, and the markers that carry nothing.
    if (marker === 0xff) at += 1
    else if (standsAlone(marker)) at += 2
    else if (isFrameHeader(marker)) {
      if (at + 9 > view.byteLength) return null
      const [width, height] = [view.getUint16(at + 7), view.getUint16(at + 5)]
      return turned ? sized(height, width) : sized(width, height)
    }
    // The image's end, or its scan, before any frame header: nothing to read a size from.
    else if (marker === 0xd9 || marker === 0xda) return null
    else {
      const length = view.getUint16(at + 2)
      if (marker === 0xe1)
        turned ||= turnsQuarter(view, at + 4, Math.min(at + 2 + length, view.byteLength))
      at += 2 + length
    }
  }
  return null
}

/** EXIF's orientation tag, in the first directory of its TIFF block. */
const ORIENTATION = 0x0112

/**
 * Whether the APP1 segment from `start` to `end` is EXIF whose orientation turns the picture a
 * quarter — 5 to 8, a transpose or a turn of 90° either way —, its directory in either byte order.
 */
function turnsQuarter(view: DataView, start: number, end: number): boolean {
  if (start + 14 > end || fourCc(view, start) !== 'Exif' || view.getUint16(start + 4) !== 0)
    return false
  const tiff = start + 6
  const order = view.getUint16(tiff)
  if (order !== 0x4949 && order !== 0x4d4d) return false
  const little = order === 0x4949
  const directory = tiff + view.getUint32(tiff + 4, little)
  if (directory + 2 > end) return false
  const count = view.getUint16(directory, little)
  for (let entry = directory + 2; entry < directory + 2 + count * 12; entry += 12) {
    if (entry + 12 > end) return false
    if (view.getUint16(entry, little) !== ORIENTATION) continue
    const orientation = view.getUint16(entry + 8, little)
    return orientation >= 5 && orientation <= 8
  }
  return false
}

const fourCc = (view: DataView, at: number): string =>
  String.fromCharCode(...[0, 1, 2, 3].map(step => view.getUint8(at + step)))

const uint24 = (view: DataView, at: number): number =>
  view.getUint8(at) | (view.getUint8(at + 1) << 8) | (view.getUint8(at + 2) << 16)

/**
 * A WebP's first chunk: the extended header's canvas (VP8X), a lossless bitstream's header (VP8L,
 * two 14-bit sizes less one), or a lossy key frame's (VP8, two 14-bit sizes after its start code).
 */
function webpSize(view: DataView): Size | null {
  if (view.byteLength < 30) return null
  const chunk = fourCc(view, 12)
  if (chunk === 'VP8X') return sized(uint24(view, 24) + 1, uint24(view, 27) + 1)
  if (chunk === 'VP8L') {
    if (view.getUint8(20) !== 0x2f) return null
    const bits = view.getUint32(21, true)
    return sized((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1)
  }
  if (chunk === 'VP8 ' && uint24(view, 23) === 0x2a019d)
    return sized(view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff)
  return null
}

/** A KTX2's size, which its header says after the identifier and the format: bytes 20 and 24. */
const ktx2Size = (view: DataView): Size | null =>
  view.byteLength < 28 ? null : sized(view.getUint32(20, true), view.getUint32(24, true))

/** A side worked out in proportion: whole pixels, never less than one. */
const proportional = (side: number, by: number, of: number): number =>
  Math.max(1, Math.round((side * by) / of))

/**
 * The size an Image size call asks for — both sides, one side and the other in proportion, or a
 * factor — and what Details' fields show while « Resample » is on.
 */
export function sizeWanted(
  now: Size,
  given: { width?: number; height?: number; scale?: number },
): Size {
  const { width, height, scale } = given
  if (scale !== undefined)
    return { width: Math.round(now.width * scale), height: Math.round(now.height * scale) }
  if (width !== undefined && height !== undefined) return { width, height }
  if (width !== undefined) return { width, height: proportional(now.height, width, now.width) }
  if (height !== undefined) return { width: proportional(now.width, height, now.height), height }
  throw new Error('Name the new size: width, height (the other follows in proportion), or scale')
}
