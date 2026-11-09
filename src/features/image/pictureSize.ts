import { isPng } from '@shared/domain/png'
import type { Size } from '@/engines/core/geometry'

/**
 * A picture's size read off its header, without decoding a pixel: an 8K photo decoded only to
 * learn it is too large to open would ask for a quarter of a gigabyte first. PNG, JPEG and WebP —
 * what a game's pictures are —, and KTX2, which a glTF compresses for the graphics card; null for
 * any other, or a header this cannot read.
 */
export function pictureSizeOf(bytes: Uint8Array): Size | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (isPng(bytes))
    return view.byteLength >= 24 ? sized(view.getUint32(16), view.getUint32(20)) : null
  return jpegSize(view) ?? webpSize(view) ?? ktx2Size(view)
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

/** A JPEG's segments walked up to its frame header: precision, then height, then width. */
function jpegSize(view: DataView): Size | null {
  if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) return null
  let at = 2
  while (at + 4 <= view.byteLength) {
    if (view.getUint8(at) !== 0xff) return null
    const marker = view.getUint8(at + 1)
    // Fill bytes before a marker, and the markers that carry nothing.
    if (marker === 0xff) at += 1
    else if (standsAlone(marker)) at += 2
    else if (isFrameHeader(marker))
      return at + 9 <= view.byteLength
        ? sized(view.getUint16(at + 7), view.getUint16(at + 5))
        : null
    // The image's end, or its scan, before any frame header: nothing to read a size from.
    else if (marker === 0xd9 || marker === 0xda) return null
    else at += 2 + view.getUint16(at + 2)
  }
  return null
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
  if (view.byteLength < 30 || fourCc(view, 0) !== 'RIFF' || fourCc(view, 8) !== 'WEBP') return null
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

/** KTX2's identifier, its first twelve bytes: «KTX 20», then a line ending. */
const KTX2 = [0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a]

/** A KTX2's size, which its header says after the identifier and the format: bytes 20 and 24. */
function ktx2Size(view: DataView): Size | null {
  if (view.byteLength < 28 || KTX2.some((byte, at) => view.getUint8(at) !== byte)) return null
  return sized(view.getUint32(20, true), view.getUint32(24, true))
}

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
