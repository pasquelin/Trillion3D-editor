/**
 * A PNG codec that keeps every channel exact. A terrain's ground weights are an RGBA PNG whose
 * alpha is a fourth weight, not opacity, and a browser canvas premultiplies alpha: reading or
 * writing such a file through one wipes R, G and B wherever A is 0. So the bytes are read and
 * written here: straight alpha, no colour management (gAMA, iCCP, sRGB and the like are skipped).
 */
import { unzlibSync, zlibSync } from 'fflate'
import { concatBytes } from '../bytes'
import { messageOf } from '../guards'

export type RgbaImage = {
  width: number
  height: number
  /** Row-major RGBA8, straight (not premultiplied) alpha; row 0 is the file's first row. */
  pixels: Uint8ClampedArray
}

/**
 * The box of what `image` shows — its pixels whose alpha is past 0 — in whole pixels; null when
 * nothing does. The rows are trimmed from the top and the bottom first, then each row's ends read
 * inwards only as far as the box already reaches: a picture in a corner reads little more than its
 * own rows.
 */
export function shownBox({
  pixels,
  width,
  height,
}: RgbaImage): { x: number; y: number; width: number; height: number } | null {
  // Past the pixels read is nothing shown: a short read is never taken for a full one.
  const shows = (x: number, y: number): boolean => (pixels[(y * width + x) * 4 + 3] ?? 0) !== 0
  const rowShows = (y: number): boolean => {
    for (let x = 0; x < width; x += 1) if (shows(x, y)) return true
    return false
  }
  let top = 0
  while (top < height && !rowShows(top)) top += 1
  if (top === height) return null
  let bottom = height - 1
  while (!rowShows(bottom)) bottom -= 1
  let left = width
  let right = -1
  for (let y = top; y <= bottom; y += 1) {
    for (let x = 0; x < left; x += 1)
      if (shows(x, y)) {
        left = x
        break
      }
    for (let x = width - 1; x > right; x -= 1)
      if (shows(x, y)) {
        right = x
        break
      }
  }
  return { x: left, y: top, width: right - left + 1, height: bottom - top + 1 }
}

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10]

/** The spec caps every chunk length and both dimensions at 2^31 - 1. */
const MAX_UINT31 = 0x7fffffff

/**
 * Deflate cannot expand more than about 1032 to 1, so a header asking for more raw bytes than
 * the compressed data could ever hold is lying, and is refused before anything is allocated.
 */
const MAX_INFLATE_RATIO = 1032

const COLOR_GRAY = 0
const COLOR_RGB = 2
const COLOR_PALETTE = 3
const COLOR_GRAY_ALPHA = 4
const COLOR_RGBA = 6

/** Samples per pixel for each colour type. */
const CHANNELS: Record<number, number> = {
  [COLOR_GRAY]: 1,
  [COLOR_RGB]: 3,
  [COLOR_PALETTE]: 1,
  [COLOR_GRAY_ALPHA]: 2,
  [COLOR_RGBA]: 4,
}

/** Bit depths the spec allows for each colour type. */
const DEPTHS: Record<number, number[]> = {
  [COLOR_GRAY]: [1, 2, 4, 8, 16],
  [COLOR_RGB]: [8, 16],
  [COLOR_PALETTE]: [1, 2, 4, 8],
  [COLOR_GRAY_ALPHA]: [8, 16],
  [COLOR_RGBA]: [8, 16],
}

type Pass = { x0: number; y0: number; dx: number; dy: number }

/** Adam7: where each of the seven passes starts and how far apart its pixels are. */
const ADAM7: Pass[] = [
  { x0: 0, y0: 0, dx: 8, dy: 8 },
  { x0: 4, y0: 0, dx: 8, dy: 8 },
  { x0: 0, y0: 4, dx: 4, dy: 8 },
  { x0: 2, y0: 0, dx: 4, dy: 4 },
  { x0: 0, y0: 2, dx: 2, dy: 4 },
  { x0: 1, y0: 0, dx: 2, dy: 2 },
  { x0: 0, y0: 1, dx: 1, dy: 2 },
]

const WHOLE_IMAGE: Pass[] = [{ x0: 0, y0: 0, dx: 1, dy: 1 }]

type PngHeader = {
  width: number
  height: number
  depth: number
  colorType: number
  interlaced: boolean
}

/** What turns a row of samples into RGBA, beyond the header. */
type Expansion = {
  header: PngHeader
  /** RGBA per palette index (colour type 3), alpha from tRNS. */
  palette: Uint8Array
  paletteSize: number
  /** The tRNS key colour of a gray or RGB image, in source sample values, if any. */
  key: number[] | undefined
}

const CRC_TABLE = crcTable()

function crcTable(): Uint32Array {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
}

/**
 * CRC-32 of `bytes[start, end)`, as every PNG chunk carries over its type and data — and every
 * entry of a ZIP over its bytes (`openRasterFile.ts`).
 */
export function crc32(bytes: Uint8Array, start = 0, end = bytes.length): number {
  let crc = 0xffffffff
  for (let at = start; at < end; at++) crc = CRC_TABLE[(crc ^ bytes[at]) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

export function isPng(bytes: Uint8Array): boolean {
  return bytes.length >= SIGNATURE.length && SIGNATURE.every((byte, at) => bytes[at] === byte)
}

// ---------------------------------------------------------------------------------------------
// Encoding

/** RGBA8, non-interlaced, one filter per row picked by the smallest sum of absolute values. */
export function encodePng(image: RgbaImage): Uint8Array {
  const { width, height, pixels } = image
  if (!isDimension(width) || !isDimension(height)) {
    throw new Error(`A PNG needs a whole width and height of at least 1, not ${width} x ${height}`)
  }
  const needed = width * height * 4
  if (pixels.length !== needed) {
    throw new Error(
      `The pixels hold ${pixels.length} bytes; a ${width} x ${height} RGBA image needs ${needed}`,
    )
  }
  const size = { width, height, depth: 8, colorType: COLOR_RGBA }
  return encodeScanlines(size, filterRows(pixels, width, height))
}

/**
 * A non-interlaced PNG of scanlines the caller filtered, each row's filter byte first: how a
 * 16-bit greyscale heightmap is written, which `encodePng`'s RGBA8 would cut to 8 bits.
 */
export function encodeScanlines(
  { width, height, depth, colorType }: Omit<PngHeader, 'interlaced'>,
  scanlines: Uint8Array,
): Uint8Array {
  if (!isDimension(width) || !isDimension(height)) {
    throw new Error(`A PNG needs a whole width and height of at least 1, not ${width} x ${height}`)
  }
  const header = new Uint8Array(13)
  const view = new DataView(header.buffer)
  view.setUint32(0, width)
  view.setUint32(4, height)
  header[8] = depth
  header[9] = colorType
  // Compression, filter method and interlace stay 0: deflate, adaptive, none.

  return assembleChunks([
    ['IHDR', header],
    ['IDAT', zlibSync(scanlines)],
    ['IEND', new Uint8Array(0)],
  ])
}

function isDimension(value: number): boolean {
  return Number.isInteger(value) && value >= 1 && value <= MAX_UINT31
}

function assembleChunks(chunks: [string, Uint8Array][]): Uint8Array {
  let size = SIGNATURE.length
  for (const [, data] of chunks) size += data.length + 12

  const out = new Uint8Array(size)
  const view = new DataView(out.buffer)
  out.set(SIGNATURE)
  let at = SIGNATURE.length
  for (const [type, data] of chunks) {
    view.setUint32(at, data.length)
    for (let c = 0; c < 4; c++) out[at + 4 + c] = type.charCodeAt(c)
    out.set(data, at + 8)
    view.setUint32(at + 8 + data.length, crc32(out, at + 4, at + 8 + data.length))
    at += data.length + 12
  }
  return out
}

/**
 * Scanlines ready for deflate: each row is tried under all five filters and the one whose bytes,
 * read as signed, sum smallest is kept (libpng's heuristic: it compresses well and is cheap).
 */
function filterRows(pixels: Uint8ClampedArray, width: number, height: number): Uint8Array {
  const rowBytes = width * 4
  const raw = new Uint8Array(height * (rowBytes + 1))
  // One scratch row per filter type, side by side.
  const trials = new Uint8Array(rowBytes * 5)
  const costs = new Float64Array(5)

  for (let y = 0; y < height; y++) {
    const row = y * rowBytes
    const above = row - rowBytes
    costs.fill(0)
    for (let i = 0; i < rowBytes; i++) {
      const x = pixels[row + i]
      const a = i >= 4 ? pixels[row + i - 4] : 0
      const b = y > 0 ? pixels[above + i] : 0
      const c = i >= 4 && y > 0 ? pixels[above + i - 4] : 0
      costs[0] += storeFiltered(trials, i, x)
      costs[1] += storeFiltered(trials, rowBytes + i, x - a)
      costs[2] += storeFiltered(trials, 2 * rowBytes + i, x - b)
      costs[3] += storeFiltered(trials, 3 * rowBytes + i, x - ((a + b) >> 1))
      costs[4] += storeFiltered(trials, 4 * rowBytes + i, x - paeth(a, b, c))
    }

    let best = 0
    for (let f = 1; f < 5; f++) if (costs[f] < costs[best]) best = f
    const out = y * (rowBytes + 1)
    raw[out] = best
    raw.set(trials.subarray(best * rowBytes, (best + 1) * rowBytes), out + 1)
  }
  return raw
}

/** Stores a filtered byte and returns its cost: its distance from 0 read as a signed byte. */
function storeFiltered(trials: Uint8Array, at: number, value: number): number {
  const byte = value & 0xff
  trials[at] = byte
  return byte < 128 ? byte : 256 - byte
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c
  const pa = Math.abs(p - a)
  const pb = Math.abs(p - b)
  const pc = Math.abs(p - c)
  if (pa <= pb && pa <= pc) return a
  return pb <= pc ? b : c
}

// ---------------------------------------------------------------------------------------------
// Decoding

/**
 * Any standard PNG to RGBA8: every colour type and bit depth, palette with tRNS, all five filters,
 * Adam7. 16-bit samples keep their high byte; images without alpha get 255.
 */
export function decodePng(bytes: Uint8Array): RgbaImage {
  const { header, plte, trns, idat } = readChunks(bytes)
  const expansion = expansionOf(header, plte, trns)
  const raw = unfiltered(header, idat)
  const pixels = new Uint8ClampedArray(header.width * header.height * 4)
  eachRow(header, (offset, columns, pass, y) => {
    const target = ((pass.y0 + y * pass.dy) * header.width + pass.x0) * 4
    expandRow(expansion, raw, offset + 1, columns, pixels, target, pass.dx * 4)
  })
  return { width: header.width, height: header.height, pixels }
}

/** A PNG's samples as its file holds them: the header and the scanlines, unfiltered. */
type PngScanlines = PngHeader & {
  /** Samples per pixel. */
  channels: number
  /** Each row of each pass in turn (one pass unless interlaced), after its filter byte. */
  raw: Uint8Array
}

/**
 * A PNG's samples at their full depth, each chunk's CRC and the sizes checked as `decodePng`
 * checks them: what a 16-bit heightmap is read from, which RGBA8 would cut to 256 steps.
 */
export function decodeScanlines(bytes: Uint8Array): PngScanlines {
  const { header, idat } = readChunks(bytes)
  return { ...header, channels: CHANNELS[header.colorType], raw: unfiltered(header, idat) }
}

type Chunks = {
  header: PngHeader
  plte: Uint8Array | undefined
  trns: Uint8Array | undefined
  idat: Uint8Array[]
}

function readChunks(bytes: Uint8Array): Chunks {
  if (!isPng(bytes)) throw new Error('These bytes are not a PNG: the PNG signature is missing')

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let header: PngHeader | undefined
  let plte: Uint8Array | undefined
  let trns: Uint8Array | undefined
  const idat: Uint8Array[] = []
  let ended = false

  let at = SIGNATURE.length
  while (at < bytes.length && !ended) {
    if (at + 12 > bytes.length) throw new Error('The PNG is truncated inside a chunk header')
    const length = view.getUint32(at)
    const start = at + 8
    const end = start + length
    if (length > MAX_UINT31 || end + 4 > bytes.length) {
      throw new Error('The PNG is truncated: a chunk runs past the end of the file')
    }
    const type = String.fromCharCode(bytes[at + 4], bytes[at + 5], bytes[at + 6], bytes[at + 7])
    const data = bytes.subarray(start, end)
    const read = ['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND'].includes(type)
    if (read && crc32(bytes, at + 4, end) !== view.getUint32(end)) {
      throw new Error(`The PNG ${type} chunk is corrupt: its CRC does not match`)
    }
    if (header === undefined && type !== 'IHDR') {
      throw new Error('The PNG does not start with an IHDR chunk')
    }

    if (type === 'IHDR') {
      if (header !== undefined) throw new Error('The PNG holds more than one IHDR chunk')
      header = parseHeader(data)
    } else if (type === 'PLTE') {
      plte = data
    } else if (type === 'tRNS') {
      trns = data
    } else if (type === 'IDAT') {
      idat.push(data)
    } else if (type === 'IEND') {
      ended = true
    } else if ((bytes[at + 4] & 0x20) === 0) {
      // An uppercase first letter marks a chunk the image cannot be read without.
      throw new Error(`The PNG uses a critical chunk this reader does not know: ${type}`)
    }
    at = end + 4
  }

  if (header === undefined) throw new Error('The PNG has no IHDR chunk')
  if (!ended) throw new Error('The PNG is truncated: it has no IEND chunk')
  if (idat.length === 0) throw new Error('The PNG has no image data (no IDAT chunk)')
  return { header, plte, trns, idat }
}

const bitsPerPixelOf = (header: PngHeader) => CHANNELS[header.colorType] * header.depth

/**
 * Each row of each pass, in the order the file holds them: where it starts (at its filter byte),
 * its bytes, its pixels, its pass and its row in that pass.
 */
function eachRow(
  header: PngHeader,
  visit: (offset: number, columns: number, pass: Pass, y: number, rowBytes: number) => void,
): void {
  const bitsPerPixel = bitsPerPixelOf(header)
  let offset = 0
  for (const pass of header.interlaced ? ADAM7 : WHOLE_IMAGE) {
    const columns = passSize(header.width, pass.x0, pass.dx)
    const rows = passSize(header.height, pass.y0, pass.dy)
    if (columns === 0 || rows === 0) continue
    const rowBytes = Math.ceil((columns * bitsPerPixel) / 8)
    for (let y = 0; y < rows; y++) {
      visit(offset, columns, pass, y, rowBytes)
      offset += rowBytes + 1
    }
  }
}

/** The image data inflated and every row's filter undone, in place. */
function unfiltered(header: PngHeader, idat: Uint8Array[]): Uint8Array {
  const passes = header.interlaced ? ADAM7 : WHOLE_IMAGE
  const bitsPerPixel = bitsPerPixelOf(header)
  const raw = inflate(concatBytes(idat), rawSize(header, passes, bitsPerPixel))
  // Filters work on whole bytes: the distance to "the pixel on the left", at least one byte.
  const stride = Math.max(1, bitsPerPixel >> 3)
  // Each pass is its own little image: its first row has no row above.
  eachRow(header, (offset, _columns, _pass, y, rowBytes) =>
    unfilterRow(raw, offset, rowBytes, y > 0 ? offset - rowBytes - 1 : -1, stride),
  )
  return raw
}

function parseHeader(data: Uint8Array): PngHeader {
  if (data.length !== 13) throw new Error(`The PNG IHDR chunk is ${data.length} bytes, not 13`)
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const width = view.getUint32(0)
  const height = view.getUint32(4)
  const depth = data[8]
  const colorType = data[9]
  if (!isDimension(width) || !isDimension(height)) {
    throw new Error(`The PNG has an invalid size: ${width} x ${height}`)
  }
  const depths = DEPTHS[colorType]
  if (depths === undefined) throw new Error(`The PNG has an unknown colour type: ${colorType}`)
  if (!depths.includes(depth)) {
    throw new Error(`The PNG colour type ${colorType} cannot have a bit depth of ${depth}`)
  }
  if (data[10] !== 0) throw new Error(`The PNG uses an unknown compression method: ${data[10]}`)
  if (data[11] !== 0) throw new Error(`The PNG uses an unknown filter method: ${data[11]}`)
  if (data[12] > 1) throw new Error(`The PNG uses an unknown interlace method: ${data[12]}`)
  return { width, height, depth, colorType, interlaced: data[12] === 1 }
}

function expansionOf(
  header: PngHeader,
  plte: Uint8Array | undefined,
  trns: Uint8Array | undefined,
): Expansion {
  const palette = new Uint8Array(256 * 4)
  let paletteSize = 0
  let key: number[] | undefined

  if (header.colorType === COLOR_PALETTE) {
    if (plte === undefined) throw new Error('The PNG is palette-based but has no PLTE chunk')
    paletteSize = plte.length / 3
    if (!Number.isInteger(paletteSize) || paletteSize < 1 || paletteSize > 256) {
      throw new Error(`The PNG PLTE chunk is ${plte.length} bytes, not 3 per colour for 1 to 256`)
    }
    if (trns !== undefined && trns.length > paletteSize) {
      throw new Error(`The PNG tRNS chunk has ${trns.length} entries for ${paletteSize} colours`)
    }
    for (let i = 0; i < paletteSize; i++) {
      palette[i * 4] = plte[i * 3]
      palette[i * 4 + 1] = plte[i * 3 + 1]
      palette[i * 4 + 2] = plte[i * 3 + 2]
      palette[i * 4 + 3] = trns !== undefined && i < trns.length ? trns[i] : 255
    }
  } else if (
    trns !== undefined &&
    (header.colorType === COLOR_GRAY || header.colorType === COLOR_RGB)
  ) {
    // One 16-bit value per channel, in the image's own sample scale.
    const channels = CHANNELS[header.colorType]
    if (trns.length !== channels * 2) {
      throw new Error(`The PNG tRNS chunk is ${trns.length} bytes, not ${channels * 2}`)
    }
    key = []
    for (let c = 0; c < channels; c++) key.push((trns[c * 2] << 8) | trns[c * 2 + 1])
  }
  // A tRNS on an image that has alpha is forbidden by the spec and ignored, as libpng does.

  return { header, palette, paletteSize, key }
}

function passSize(full: number, start: number, step: number): number {
  return full > start ? Math.ceil((full - start) / step) : 0
}

function rawSize(header: PngHeader, passes: Pass[], bitsPerPixel: number): number {
  let size = 0
  for (const pass of passes) {
    const columns = passSize(header.width, pass.x0, pass.dx)
    const rows = passSize(header.height, pass.y0, pass.dy)
    if (columns > 0 && rows > 0) size += rows * (1 + Math.ceil((columns * bitsPerPixel) / 8))
  }
  return size
}

/** The filtered scanlines, exactly `expected` bytes; extra data after them is dropped. */
function inflate(compressed: Uint8Array, expected: number): Uint8Array {
  // Two header bytes, at least one deflate byte, four checksum bytes.
  if (compressed.length < 7 || expected > compressed.length * MAX_INFLATE_RATIO) {
    throw new Error(`The PNG image data is too short for its ${expected} bytes of scanlines`)
  }
  let raw: Uint8Array
  try {
    // A buffer of the expected size: fflate fills it and never grows past it.
    raw = unzlibSync(compressed, { out: new Uint8Array(expected) })
  } catch (error) {
    throw new Error(`The PNG image data does not inflate: ${messageOf(error)}`)
  }
  if (raw.length < expected) {
    throw new Error(`The PNG image data holds ${raw.length} bytes of scanlines, not ${expected}`)
  }
  return raw
}

/** Undoes one row's filter in place; `above` is the previous row's filter byte, or -1. */
function unfilterRow(
  raw: Uint8Array,
  row: number,
  rowBytes: number,
  above: number,
  stride: number,
): void {
  const filter = raw[row]
  const at = row + 1
  const up = above + 1
  const hasUp = above >= 0
  // Uint8Array stores wrap modulo 256, which is the arithmetic the filters are defined in.
  switch (filter) {
    case 0:
      return
    case 1:
      for (let i = stride; i < rowBytes; i++) raw[at + i] += raw[at + i - stride]
      return
    case 2:
      if (hasUp) for (let i = 0; i < rowBytes; i++) raw[at + i] += raw[up + i]
      return
    case 3:
      for (let i = 0; i < rowBytes; i++) {
        const left = i >= stride ? raw[at + i - stride] : 0
        const top = hasUp ? raw[up + i] : 0
        raw[at + i] += (left + top) >> 1
      }
      return
    case 4:
      for (let i = 0; i < rowBytes; i++) {
        const left = i >= stride ? raw[at + i - stride] : 0
        const top = hasUp ? raw[up + i] : 0
        const corner = hasUp && i >= stride ? raw[up + i - stride] : 0
        raw[at + i] += paeth(left, top, corner)
      }
      return
    default:
      throw new Error(`The PNG uses an unknown row filter: ${filter}`)
  }
}

/** One unfiltered row of `count` pixels to RGBA8, written every `step` bytes from `target`. */
function expandRow(
  expansion: Expansion,
  raw: Uint8Array,
  row: number,
  count: number,
  pixels: Uint8ClampedArray,
  target: number,
  step: number,
): void {
  const { header, palette, paletteSize, key } = expansion
  const { depth, colorType } = header
  // At 8 and 16 bits a sample's high (or only) byte comes first: that byte is the 8-bit value.
  const size = depth >> 3

  for (let x = 0, out = target; x < count; x++, out += step) {
    if (colorType === COLOR_PALETTE) {
      const index = depth === 8 ? raw[row + x] : packedSample(raw, row, x, depth)
      if (index >= paletteSize) {
        throw new Error(
          `The PNG uses palette index ${index}, past its ${paletteSize}-colour palette`,
        )
      }
      pixels[out] = palette[index * 4]
      pixels[out + 1] = palette[index * 4 + 1]
      pixels[out + 2] = palette[index * 4 + 2]
      pixels[out + 3] = palette[index * 4 + 3]
    } else if (colorType === COLOR_GRAY) {
      const value =
        depth < 8 ? packedSample(raw, row, x, depth) : fullSample(raw, row + x * size, size)
      const gray = depth < 8 ? value * (255 / ((1 << depth) - 1)) : raw[row + x * size]
      pixels[out] = gray
      pixels[out + 1] = gray
      pixels[out + 2] = gray
      pixels[out + 3] = key !== undefined && value === key[0] ? 0 : 255
    } else if (colorType === COLOR_RGB) {
      const at = row + x * 3 * size
      pixels[out] = raw[at]
      pixels[out + 1] = raw[at + size]
      pixels[out + 2] = raw[at + 2 * size]
      const keyed =
        key !== undefined &&
        fullSample(raw, at, size) === key[0] &&
        fullSample(raw, at + size, size) === key[1] &&
        fullSample(raw, at + 2 * size, size) === key[2]
      pixels[out + 3] = keyed ? 0 : 255
    } else if (colorType === COLOR_GRAY_ALPHA) {
      const at = row + x * 2 * size
      pixels[out] = raw[at]
      pixels[out + 1] = raw[at]
      pixels[out + 2] = raw[at]
      pixels[out + 3] = raw[at + size]
    } else {
      const at = row + x * 4 * size
      pixels[out] = raw[at]
      pixels[out + 1] = raw[at + size]
      pixels[out + 2] = raw[at + 2 * size]
      pixels[out + 3] = raw[at + 3 * size]
    }
  }
}

/** A 1, 2 or 4-bit sample, packed from the most significant bit of each byte. */
function packedSample(raw: Uint8Array, row: number, index: number, depth: number): number {
  const bit = index * depth
  return (raw[row + (bit >> 3)] >> (8 - depth - (bit & 7))) & ((1 << depth) - 1)
}

/** An 8 or 16-bit sample at full precision, big-endian, as tRNS key colours are compared. */
export function fullSample(raw: Uint8Array, at: number, size: number): number {
  return size === 2 ? (raw[at] << 8) | raw[at + 1] : raw[at]
}
