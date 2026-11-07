/**
 * OpenEXR without three.js: the base of a relief is a float32 EXR, the same file AI Desktop Studio
 * reads with three's `EXRLoader`, so a project moves between the two apps, and a sky's panorama is
 * another. Only single-part scanline images, compressions none / RLE / ZIPS / ZIP.
 *
 * Orientation follows `EXRLoader`, which writes file scanline 0 at the bottom of its output:
 * sample row z is file scanline (height − 1 − z), on read and on write.
 */

import { unzlibSync, zlibSync } from 'fflate'
import type { HeightmapSamples } from './heightmap'
import { addRow, meanGrid, meanPicture } from './meanGrid'

const MAGIC = 20000630
const VERSION = 2

// Bits of the version field (the low byte is the version number itself).
const TILED_FLAG = 0x200
const DEEP_FLAG = 0x800
const MULTIPART_FLAG = 0x1000

const UINT = 0
const HALF = 1
const FLOAT = 2

const NO_COMPRESSION = 0
const RLE_COMPRESSION = 1
const ZIPS_COMPRESSION = 2
const ZIP_COMPRESSION = 3
const COMPRESSION_NAMES = [
  'none',
  'RLE',
  'ZIPS',
  'ZIP',
  'PIZ',
  'PXR24',
  'B44',
  'B44A',
  'DWAA',
  'DWAB',
  'HTJ2K256',
  'HTJ2K32',
]

const INCREASING_Y = 0

/** 16384², far beyond any terrain or sky: a larger window is a corrupt header, not a picture. */
const MAX_SAMPLES = 16384 * 16384

/** OpenEXR's own default zlib level: a heightmap is rewritten on every save, speed matters. */
const ZIP_LEVEL = 4

type Channel = { name: string; pixelType: number; xSampling: number; ySampling: number }

type Header = {
  channels: Channel[]
  compression: number
  xMin: number
  yMin: number
  xMax: number
  yMax: number
  /** Where the offset table starts. */
  end: number
}

export function isOpenExr(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 4) return false
  return new DataView(bytes.buffer, bytes.byteOffset, 4).getUint32(0, true) === MAGIC
}

/** The bytes checked and their header read: what a heightmap and a picture open the same way. */
function openedExr(input: Uint8Array | ArrayBuffer): {
  bytes: Uint8Array
  view: DataView
  header: Header
} {
  // A Uint8Array from another realm fails `instanceof`; copying it is still correct.
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input)
  if (!isOpenExr(bytes)) throw new Error('The file is not an OpenEXR image')
  if (bytes.byteLength < 8) throw truncated()

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const version = view.getUint32(4, true)
  if (version & MULTIPART_FLAG) {
    throw new Error('Multi-part OpenEXR files are not supported, only single-part scanline images')
  }
  if (version & DEEP_FLAG) {
    throw new Error('Deep OpenEXR files are not supported, only flat scanline images')
  }
  if (version & TILED_FLAG) {
    throw new Error('Tiled OpenEXR files are not supported, only scanline images')
  }
  if ((version & 0xff) !== VERSION) {
    throw new Error(`OpenEXR version ${version & 0xff} is not supported`)
  }

  const header = headerOf(bytes, view)
  if (header.compression > ZIP_COMPRESSION) {
    const name = COMPRESSION_NAMES[header.compression] ?? `#${header.compression}`
    throw new Error(
      `OpenEXR ${name} compression is not supported here (use none, RLE, ZIPS or ZIP)`,
    )
  }
  return { bytes, view, header }
}

/**
 * The elevations of an OpenEXR file: the `R` channel, else `Y`, else the first one, which is
 * what `EXRLoader` puts first in the RGBA it hands ADS.
 */
export function heightmapFromExr(input: Uint8Array | ArrayBuffer): HeightmapSamples {
  const { bytes, view, header } = openedExr(input)
  const { channels } = header
  const chosen =
    channels.find(one => one.name === 'R') ?? channels.find(one => one.name === 'Y') ?? channels[0]
  // `EXRLoader`'s layout: scanline 0 at the bottom.
  const { width, height, samples } = samplesOf(bytes, view, header, [chosen], {
    stride: 1,
    topFirst: false,
  })
  return { width, height, values: samples }
}

/**
 * A picture of an OpenEXR file: RGBA, linear light, top row first, a grey `Y` on all three. Past
 * `maxWidth`, each line decoded is added into the reduced picture at once (`meanGrid`), so the
 * full-size picture of floats is never held.
 */
export function pictureFromExr(
  input: Uint8Array | ArrayBuffer,
  maxWidth?: number,
): {
  width: number
  height: number
  pixels: Float32Array<ArrayBuffer>
} {
  const { bytes, view, header } = openedExr(input)
  const { channels } = header
  const chosen = ['R', 'G', 'B'].map(
    name =>
      channels.find(one => one.name === name) ??
      channels.find(one => one.name === 'Y') ??
      channels[0],
  )
  const { width, height } = sizeOf(header)
  if (maxWidth && width > maxWidth) {
    const grid = meanGrid(width, height, maxWidth)
    const row = new Float32Array(width * 4)
    readLines(
      bytes,
      view,
      header,
      chosen,
      4,
      () => row,
      line => addRow(grid, line, row),
    )
    return meanPicture(grid)
  }
  // Each channel straight into its place of the RGBA, so no plane is held beside the picture.
  const { samples } = samplesOf(bytes, view, header, chosen, { stride: 4, topFirst: true })
  for (let alpha = 3; alpha < samples.length; alpha += 4) samples[alpha] = 1
  return { width, height, pixels: samples }
}

/** One `Y` float32 channel, scanline, zlib in blocks of 16 lines (OpenEXR's ZIP) by default. */
export function exrFromHeightmap(
  samples: HeightmapSamples,
  options: { compression?: 'none' | 'zip' } = {},
): Uint8Array<ArrayBuffer> {
  const { width, height, values } = samples
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    throw new Error('A heightmap needs a whole, positive width and height')
  }
  if (values.length !== width * height) {
    throw new Error('The heightmap size does not match its samples')
  }

  return scanlineFile(width, height, ['Y'], options.compression, (line, _channel, x) => {
    return values[(height - 1 - line) * width + x]
  })
}

/**
 * A picture of RGBA floats, top row first, as a float32 scanline file: blue, green, red, in the
 * alphabetical order the format requires, the alpha left out since a sky has none to keep.
 */
export function exrFromPicture(
  width: number,
  height: number,
  pixels: Float32Array,
): Uint8Array<ArrayBuffer> {
  if (pixels.length !== width * height * 4) {
    throw new Error('The picture size does not match its pixels')
  }
  // Blue, green, red: the file's order, read off each RGBA pixel.
  const PICKED = [2, 1, 0]
  return scanlineFile(width, height, ['B', 'G', 'R'], 'zip', (line, channel, x) => {
    return pixels[(line * width + x) * 4 + PICKED[channel]]
  })
}

/** A file of float32 channels, `valueAt` asked for each by its scanline, channel and column. */
function scanlineFile(
  width: number,
  height: number,
  names: readonly string[],
  wanted: 'none' | 'zip' | undefined,
  valueAt: (line: number, channel: number, x: number) => number,
): Uint8Array<ArrayBuffer> {
  const compression = wanted === 'none' ? NO_COMPRESSION : ZIP_COMPRESSION
  const linesPerBlock = linesPerBlockOf(compression)
  const head = writtenHeader(width, height, compression, names)
  const blockCount = Math.ceil(height / linesPerBlock)
  const lineSize = width * names.length * 4

  const blocks: Uint8Array[] = []
  for (let block = 0; block < blockCount; block++) {
    const first = block * linesPerBlock
    const lines = Math.min(linesPerBlock, height - first)
    const raw = new Uint8Array(lines * lineSize)
    const rawView = new DataView(raw.buffer)
    for (let line = 0; line < lines; line++) {
      for (let channel = 0; channel < names.length; channel++) {
        const start = line * lineSize + channel * width * 4
        for (let x = 0; x < width; x++) {
          rawView.setFloat32(start + x * 4, valueAt(first + line, channel, x), true)
        }
      }
    }
    const packed =
      compression === ZIP_COMPRESSION ? zlibSync(predicted(raw), { level: ZIP_LEVEL }) : raw
    // A block that does not shrink is stored raw: readers tell the two apart by its size.
    const data = packed.byteLength < raw.byteLength ? packed : raw
    const chunk = new Uint8Array(8 + data.byteLength)
    const chunkView = new DataView(chunk.buffer)
    chunkView.setInt32(0, first, true)
    chunkView.setInt32(4, data.byteLength, true)
    chunk.set(data, 8)
    blocks.push(chunk)
  }

  const tableAt = head.byteLength
  const bodyAt = tableAt + blockCount * 8
  const total = blocks.reduce((sum, chunk) => sum + chunk.byteLength, bodyAt)
  const out = new Uint8Array(total)
  const view = new DataView(out.buffer)
  out.set(head)
  let cursor = bodyAt
  blocks.forEach((chunk, block) => {
    view.setBigUint64(tableAt + block * 8, BigInt(cursor), true)
    out.set(chunk, cursor)
    cursor += chunk.byteLength
  })
  return out
}

function headerOf(bytes: Uint8Array, view: DataView): Header {
  let channels: Channel[] | null = null
  let compression: number | null = null
  let window: [number, number, number, number] | null = null

  let at = 8
  for (;;) {
    const name = stringAt(bytes, at)
    at = name.next
    if (name.text === '') break
    const type = stringAt(bytes, at)
    at = type.next
    if (at + 4 > bytes.byteLength) throw truncated()
    const size = view.getInt32(at, true)
    at += 4
    if (size < 0 || at + size > bytes.byteLength) throw truncated()

    if (name.text === 'channels' && type.text === 'chlist') {
      channels = channelsOf(bytes, view, at, size)
    } else if (name.text === 'compression' && size >= 1) {
      compression = bytes[at]
    } else if (name.text === 'dataWindow' && size >= 16) {
      window = [
        view.getInt32(at, true),
        view.getInt32(at + 4, true),
        view.getInt32(at + 8, true),
        view.getInt32(at + 12, true),
      ]
    } else if (name.text === 'type') {
      // A `string` attribute is not null-terminated: its size says where it ends.
      let kind = ''
      for (let k = at; k < at + size; k++) kind += String.fromCharCode(bytes[k])
      if (kind !== 'scanlineimage') {
        throw new Error(`OpenEXR ${kind} parts are not supported, only scanline images`)
      }
    }
    at += size
  }

  if (!channels || channels.length === 0) throw new Error('The OpenEXR header lists no channels')
  if (compression === null) throw new Error('The OpenEXR header has no compression')
  if (!window) throw new Error('The OpenEXR header has no data window')
  const [xMin, yMin, xMax, yMax] = window
  if (xMax < xMin || yMax < yMin) throw new Error('The OpenEXR data window is empty')
  return { channels, compression, xMin, yMin, xMax, yMax, end: at }
}

function channelsOf(bytes: Uint8Array, view: DataView, start: number, size: number): Channel[] {
  const end = start + size
  const list = bytes.subarray(0, end)
  const channels: Channel[] = []
  let at = start
  for (;;) {
    const name = stringAt(list, at)
    at = name.next
    if (name.text === '') break
    if (at + 16 > end) throw truncated()
    const pixelType = view.getInt32(at, true)
    // pLinear and three reserved bytes sit between the type and the sampling.
    const xSampling = view.getInt32(at + 8, true)
    const ySampling = view.getInt32(at + 12, true)
    at += 16
    if (pixelType !== UINT && pixelType !== HALF && pixelType !== FLOAT) {
      throw new Error(`OpenEXR channel ${name.text} has an unknown pixel type ${pixelType}`)
    }
    if (xSampling < 1 || ySampling < 1) {
      throw new Error(`OpenEXR channel ${name.text} has an invalid sampling`)
    }
    channels.push({ name: name.text, pixelType, xSampling, ySampling })
  }
  return channels
}

/** Where in each pixel one channel's samples go, and how each is read. */
type ChannelReading = {
  offsets: number[]
  read: (view: DataView, at: number) => number
  size: number
}

/** The data window's size; one past what any terrain or sky holds is a corrupt header. */
function sizeOf({ xMin, yMin, xMax, yMax }: Header): { width: number; height: number } {
  const width = xMax - xMin + 1
  const height = yMax - yMin + 1
  if (width * height > MAX_SAMPLES) {
    throw new Error(`The OpenEXR image is too large (${width} × ${height})`)
  }
  return { width, height }
}

/**
 * The samples of the `chosen` channels, interleaved: pixel by pixel, `stride` floats each, the
 * channel chosen `n`-th at offset `n`, a channel chosen twice read once. Rows run from the top, or
 * from the bottom as `EXRLoader` lays them.
 */
function samplesOf(
  bytes: Uint8Array,
  view: DataView,
  header: Header,
  chosen: readonly Channel[],
  { stride, topFirst }: { stride: number; topFirst: boolean },
): { width: number; height: number; samples: Float32Array<ArrayBuffer> } {
  const { width, height } = sizeOf(header)
  const samples = new Float32Array(width * height * stride)
  const length = width * stride
  readLines(bytes, view, header, chosen, stride, line => {
    const start = (topFirst ? line : height - 1 - line) * length
    return samples.subarray(start, start + length)
  })
  return { width, height, samples }
}

/**
 * Every line of the `chosen` channels, laid out as `samplesOf` says, into the row `rowOf` gives for
 * it, counted from the file's first line; `lineRead` hears of each once it is whole. Every block is
 * inflated once, whatever the number of channels read from it.
 */
function readLines(
  bytes: Uint8Array,
  view: DataView,
  header: Header,
  chosen: readonly Channel[],
  stride: number,
  rowOf: (line: number) => Float32Array,
  lineRead: (line: number) => void = () => {},
): void {
  const { channels, compression, xMin, yMin, xMax, yMax } = header
  const { width, height } = sizeOf(header)
  for (const channel of chosen) {
    if (channel.xSampling !== 1 || channel.ySampling !== 1) {
      throw new Error(`OpenEXR channel ${channel.name} is subsampled, which is not supported`)
    }
  }

  const linesPerBlock = linesPerBlockOf(compression)
  const blockCount = Math.ceil(height / linesPerBlock)
  const offsets = chunkOffsets(bytes, view, header.end, blockCount)
  const wanted = new Map<Channel, ChannelReading>()
  chosen.forEach((channel, offset) => {
    const reading = wanted.get(channel)
    if (reading) reading.offsets.push(offset)
    else
      wanted.set(channel, {
        offsets: [offset],
        read: readerOf(channel.pixelType),
        size: byteSize(channel.pixelType),
      })
  })

  const seen = new Uint8Array(blockCount)
  const scratch: BlockScratch = { decoded: new Uint8Array(0), unpredicted: new Uint8Array(0) }
  for (const offset of offsets) {
    const first = view.getInt32(offset, true)
    const size = view.getInt32(offset + 4, true)
    const block = (first - yMin) / linesPerBlock
    if (!Number.isInteger(block) || block < 0 || block >= blockCount || seen[block]) {
      throw new Error('The OpenEXR file is corrupt: a scanline block is misplaced')
    }
    seen[block] = 1
    if (size < 0 || offset + 8 + size > bytes.byteLength) throw truncated()

    const last = Math.min(first + linesPerBlock - 1, yMax)
    let expected = 0
    for (let y = first; y <= last; y++) expected += lineBytes(channels, y, xMin, xMax)
    const stored = bytes.subarray(offset + 8, offset + 8 + size)
    // OpenEXR stores a block raw when compressing it would not shrink it.
    const data = size < expected ? unpacked(stored, compression, expected, scratch) : stored
    if (data.byteLength < expected) {
      throw new Error('The OpenEXR file is corrupt: a scanline block is too short')
    }

    const dataView = new DataView(data.buffer, data.byteOffset, data.byteLength)
    // A line holds each channel sampled on it, one after the other, in the header's order.
    let at = 0
    for (let y = first; y <= last; y++) {
      const line = y - yMin
      const row = rowOf(line)
      for (const channel of channels) {
        if (modulo(y, channel.ySampling) !== 0) continue
        const reading = wanted.get(channel)
        if (reading) {
          const { offsets, read, size } = reading
          for (let x = 0; x < width; x++) {
            const value = read(dataView, at + x * size)
            const pixel = x * stride
            for (let k = 0; k < offsets.length; k++) row[pixel + offsets[k]] = value
          }
        }
        at += samplesAcross(xMin, xMax, channel.xSampling) * byteSize(channel.pixelType)
      }
      lineRead(line)
    }
  }
}

/**
 * The offset table, or, when it is damaged (an interrupted write leaves zeros), the chunks found
 * one after the other, as OpenEXR itself recovers.
 */
function chunkOffsets(bytes: Uint8Array, view: DataView, tableAt: number, count: number): number[] {
  const bodyAt = tableAt + count * 8
  if (bodyAt > bytes.byteLength) throw truncated()
  const offsets: number[] = []
  let intact = true
  for (let block = 0; block < count; block++) {
    const offset = Number(view.getBigUint64(tableAt + block * 8, true))
    if (offset < bodyAt || offset + 8 > bytes.byteLength) intact = false
    offsets.push(offset)
  }
  if (intact) return offsets

  offsets.length = 0
  let at = bodyAt
  for (let block = 0; block < count; block++) {
    if (at + 8 > bytes.byteLength) throw truncated()
    offsets.push(at)
    at += 8 + view.getInt32(at + 4, true)
  }
  return offsets
}

/**
 * The two buffers a block is unpacked through, made for the largest block and reused by every
 * other: a block is read whole before the next is unpacked.
 */
type BlockScratch = { decoded: Uint8Array; unpredicted: Uint8Array }

function unpacked(
  stored: Uint8Array,
  compression: number,
  expected: number,
  scratch: BlockScratch,
): Uint8Array {
  const zipped = compression === ZIPS_COMPRESSION || compression === ZIP_COMPRESSION
  if (compression !== RLE_COMPRESSION && !zipped) return stored
  if (scratch.decoded.byteLength < expected) {
    scratch.decoded = new Uint8Array(expected)
    scratch.unpredicted = new Uint8Array(expected)
  }
  const out = scratch.decoded.subarray(0, expected)
  if (!zipped) return unpredicted(runLengthDecoded(stored, out), scratch.unpredicted)
  let inflated: Uint8Array
  try {
    // Into `out`, which holds what the block should: what a damaged block inflates past it is lost,
    // and one that inflates short is refused by its length.
    inflated = unzlibSync(stored, { out })
  } catch {
    throw new Error('The OpenEXR file is corrupt: its zip data does not inflate')
  }
  return unpredicted(inflated, scratch.unpredicted)
}

/**
 * OpenEXR's RLE into `out`, which it fills: a negative count announces literal bytes, a positive
 * one a repeated byte.
 */
function runLengthDecoded(stored: Uint8Array, out: Uint8Array): Uint8Array {
  const expected = out.byteLength
  let at = 0
  let written = 0
  while (at < stored.byteLength) {
    const count = (stored[at] << 24) >> 24
    at++
    const run = count < 0 ? -count : count + 1
    if (written + run > expected) throw corruptRun()
    if (count < 0) {
      if (at + run > stored.byteLength) throw truncated()
      out.set(stored.subarray(at, at + run), written)
      at += run
    } else {
      if (at >= stored.byteLength) throw truncated()
      out.fill(stored[at], written, written + run)
      at++
    }
    written += run
  }
  if (written !== expected) throw corruptRun()
  return out
}

function corruptRun(): Error {
  return new Error('The OpenEXR file is corrupt: its RLE data has the wrong size')
}

/**
 * Undoes the byte predictor in place, then the split of even and odd bytes into two halves, into
 * the start of `into`.
 */
function unpredicted(bytes: Uint8Array, into: Uint8Array): Uint8Array {
  for (let at = 1; at < bytes.byteLength; at++) bytes[at] = bytes[at - 1] + bytes[at] - 128
  const out = into.subarray(0, bytes.byteLength)
  const half = (bytes.byteLength + 1) >> 1
  for (let at = 0; at < out.byteLength; at++) {
    out[at] = at & 1 ? bytes[half + (at >> 1)] : bytes[at >> 1]
  }
  return out
}

/** The inverse of `unpredicted`: even bytes first, odd bytes after, then deltas. */
function predicted(raw: Uint8Array): Uint8Array {
  const out = new Uint8Array(raw.byteLength)
  const half = (raw.byteLength + 1) >> 1
  for (let at = 0; at < raw.byteLength; at++) {
    out[at & 1 ? half + (at >> 1) : at >> 1] = raw[at]
  }
  // Backwards so each delta still sees the previous byte, not its delta.
  for (let at = out.byteLength - 1; at > 0; at--) out[at] = out[at] - out[at - 1] + 128
  return out
}

function linesPerBlockOf(compression: number): number {
  return compression === ZIP_COMPRESSION ? 16 : 1
}

function lineBytes(channels: Channel[], y: number, xMin: number, xMax: number): number {
  let bytes = 0
  for (const channel of channels) {
    if (modulo(y, channel.ySampling) !== 0) continue
    bytes += samplesAcross(xMin, xMax, channel.xSampling) * byteSize(channel.pixelType)
  }
  return bytes
}

/** How many x in [min, max] a channel sampled every `sampling` pixels holds. */
function samplesAcross(min: number, max: number, sampling: number): number {
  return Math.floor(max / sampling) - Math.ceil(min / sampling) + 1
}

function modulo(value: number, by: number): number {
  return ((value % by) + by) % by
}

function byteSize(pixelType: number): number {
  return pixelType === HALF ? 2 : 4
}

function readerOf(pixelType: number): (view: DataView, at: number) => number {
  if (pixelType === FLOAT) return (view, at) => view.getFloat32(at, true)
  if (pixelType === UINT) return (view, at) => view.getUint32(at, true)
  const table = halfTable()
  return (view, at) => table[view.getUint16(at, true)]
}

let halves: Float32Array | null = null

/** Every half float once, so a large HALF heightmap is decoded by lookup. */
function halfTable(): Float32Array {
  if (halves) return halves
  const table = new Float32Array(65536)
  for (let bits = 0; bits < 65536; bits++) {
    const sign = bits & 0x8000 ? -1 : 1
    const exponent = (bits >> 10) & 0x1f
    const fraction = bits & 0x3ff
    if (exponent === 0) table[bits] = sign * fraction * 2 ** -24
    else if (exponent === 31) table[bits] = fraction ? NaN : sign * Infinity
    else table[bits] = sign * 2 ** (exponent - 15) * (1 + fraction / 1024)
  }
  halves = table
  return table
}

function stringAt(bytes: Uint8Array, at: number): { text: string; next: number } {
  const end = bytes.indexOf(0, at)
  if (end < 0) throw truncated()
  let text = ''
  for (let k = at; k < end; k++) text += String.fromCharCode(bytes[k])
  return { text, next: end + 1 }
}

function truncated(): Error {
  return new Error('The OpenEXR file is truncated')
}

function writtenHeader(
  width: number,
  height: number,
  compression: number,
  names: readonly string[],
): Uint8Array {
  const window = concat(i32(0), i32(0), i32(width - 1), i32(height - 1))
  const channels = concat(
    ...names.map(name => concat(cstr(name), i32(FLOAT), new Uint8Array(4), i32(1), i32(1))),
    new Uint8Array(1),
  )
  return concat(
    u32(MAGIC),
    u32(VERSION),
    attribute('channels', 'chlist', channels),
    attribute('compression', 'compression', Uint8Array.of(compression)),
    attribute('dataWindow', 'box2i', window),
    attribute('displayWindow', 'box2i', window),
    attribute('lineOrder', 'lineOrder', Uint8Array.of(INCREASING_Y)),
    attribute('pixelAspectRatio', 'float', f32(1)),
    attribute('screenWindowCenter', 'v2f', concat(f32(0), f32(0))),
    attribute('screenWindowWidth', 'float', f32(1)),
    new Uint8Array(1),
  )
}

function attribute(name: string, type: string, value: Uint8Array): Uint8Array {
  return concat(cstr(name), cstr(type), i32(value.byteLength), value)
}

function cstr(text: string): Uint8Array {
  const bytes = new Uint8Array(text.length + 1)
  for (let at = 0; at < text.length; at++) bytes[at] = text.charCodeAt(at)
  return bytes
}

function u32(value: number): Uint8Array {
  const out = new Uint8Array(4)
  new DataView(out.buffer).setUint32(0, value, true)
  return out
}

function i32(value: number): Uint8Array {
  const out = new Uint8Array(4)
  new DataView(out.buffer).setInt32(0, value, true)
  return out
}

function f32(value: number): Uint8Array {
  const out = new Uint8Array(4)
  new DataView(out.buffer).setFloat32(0, value, true)
  return out
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.byteLength, 0))
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.byteLength
  }
  return out
}
