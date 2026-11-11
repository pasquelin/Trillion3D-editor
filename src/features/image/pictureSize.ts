import { PICTURE_MIMES, pictureKindOf } from '@shared/domain/pictureKind'
import type { Size } from '@/engines/core/geometry'

/**
 * A picture's size read off its header, without decoding a pixel: an 8K photo decoded only to
 * learn it is too large to open would ask for a quarter of a gigabyte first. As the browser
 * decodes it: a JPEG turned as its EXIF says (`storedSizeOf` reads it as stored). PNG, JPEG and
 * WebP — what a game's pictures are —, and KTX2, which a glTF compresses for the graphics card;
 * null for any other, or a header this cannot read.
 */
export const pictureSizeOf = (bytes: Uint8Array): Size | null => headerSize(bytes, jpegSize)

/**
 * A picture's size as its pixels are stored (`pictureSizeOf`), a JPEG's sides never swapped by its
 * EXIF: as a glTF model maps its texture, and the image editor opens it (`asStored`).
 */
export const storedSizeOf = (bytes: Uint8Array): Size | null =>
  headerSize(bytes, view => jpegHead(view).size)

/** The size `bytes`' header says, a JPEG's read by `jpeg`. */
function headerSize(bytes: Uint8Array, jpeg: (view: DataView) => Size | null): Size | null {
  const view = viewOf(bytes)
  switch (pictureKindOf(bytes)) {
    case PICTURE_MIMES.png:
      return view.byteLength >= 24 ? sized(view.getUint32(16), view.getUint32(20)) : null
    case PICTURE_MIMES.jpeg:
      return jpeg(view)
    case PICTURE_MIMES.webp:
      return webpSize(view)
    case PICTURE_MIMES.ktx2:
      return ktx2Size(view)
    default:
      return null
  }
}

/**
 * `bytes` as their pixels are stored: a JPEG whose EXIF turns or mirrors it, copied with its
 * orientation set back to 1 — the browser turns it as it decodes, even asked not to
 * (`imageOrientation: 'none'`, Chrome 156), while a glTF model's texture is mapped as stored (the
 * engine's compiler never turns it); any other picture as it is. Never written in place: the bytes
 * may be a model's own, or a file's as read.
 */
export function asStored(bytes: Uint8Array): Uint8Array {
  if (pictureKindOf(bytes) !== PICTURE_MIMES.jpeg) return bytes
  const { orientation } = jpegHead(viewOf(bytes))
  if (!orientation || orientation.value === 1) return bytes
  const copy = new Uint8Array(bytes)
  new DataView(copy.buffer).setUint16(orientation.at, 1, orientation.little)
  return copy
}

const viewOf = (bytes: Uint8Array): DataView =>
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

/** A size worth answering: a header that says zero leaves the decoder to tell. */
const sized = (width: number, height: number): Size | null =>
  width > 0 && height > 0 ? { width, height } : null

/** The markers whose segment is a frame header (SOFn): all of C0–CF but DHT, JPG and DAC. */
const isFrameHeader = (marker: number): boolean =>
  marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc

/** The markers that stand alone, with no length after them: TEM, RSTn and SOI. */
const standsAlone = (marker: number): boolean =>
  marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)

/** EXIF's orientation, as its directory holds it: where its value sits, in which byte order. */
type Orientation = { at: number; little: boolean; value: number }

/**
 * A JPEG's segments walked up to its frame header: its size as stored — precision, then height,
 * then width —, null when no frame header is read, and its EXIF orientation when it has one.
 */
function jpegHead(view: DataView): { size: Size | null; orientation: Orientation | null } {
  let at = 2
  let orientation: Orientation | null = null
  while (at + 4 <= view.byteLength) {
    if (view.getUint8(at) !== 0xff) break
    const marker = view.getUint8(at + 1)
    // Fill bytes before a marker, and the markers that carry nothing.
    if (marker === 0xff) at += 1
    else if (standsAlone(marker)) at += 2
    else if (isFrameHeader(marker)) {
      if (at + 9 > view.byteLength) break
      return { size: sized(view.getUint16(at + 7), view.getUint16(at + 5)), orientation }
    }
    // The image's end, or its scan, before any frame header: nothing to read a size from.
    else if (marker === 0xd9 || marker === 0xda) break
    else {
      const length = view.getUint16(at + 2)
      if (marker === 0xe1)
        orientation ??= orientationIn(view, at + 4, Math.min(at + 2 + length, view.byteLength))
      at += 2 + length
    }
  }
  return { size: null, orientation }
}

/**
 * A JPEG's size, its sides swapped when its EXIF turns it a quarter — 5 to 8, a transpose or a
 * turn of 90° either way —, as the browser decodes it: a phone's portrait is stored lying down.
 */
function jpegSize(view: DataView): Size | null {
  const { size, orientation } = jpegHead(view)
  const turned = orientation !== null && orientation.value >= 5
  return size && turned ? { width: size.height, height: size.width } : size
}

/** EXIF's orientation tag, in the first directory of its TIFF block. */
const ORIENTATION = 0x0112

/**
 * The orientation of the APP1 segment from `start` to `end` when it is EXIF that says one, its
 * directory in either byte order; null otherwise.
 */
function orientationIn(view: DataView, start: number, end: number): Orientation | null {
  if (start + 14 > end || fourCc(view, start) !== 'Exif' || view.getUint16(start + 4) !== 0)
    return null
  const tiff = start + 6
  const order = view.getUint16(tiff)
  if (order !== 0x4949 && order !== 0x4d4d) return null
  const little = order === 0x4949
  const directory = tiff + view.getUint32(tiff + 4, little)
  if (directory + 2 > end) return null
  const count = view.getUint16(directory, little)
  for (let entry = directory + 2; entry < directory + 2 + count * 12; entry += 12) {
    if (entry + 12 > end) return null
    if (view.getUint16(entry, little) !== ORIENTATION) continue
    const value = view.getUint16(entry + 8, little)
    return value >= 1 && value <= 8 ? { at: entry + 8, little, value } : null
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
