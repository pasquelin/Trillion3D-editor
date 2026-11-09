import { describe, expect, it } from 'vitest'
import {
  exrFromHeightmap,
  exrFromPicture,
  exrHeaderOf,
  heightmapFromExr,
  pictureFromExr,
  isOpenExr,
} from './openExr'

/** File order, row-major, scanline 0 first. Unique so a flip cannot hide itself. */
function unique(width: number, height: number): Float32Array {
  return Float32Array.from({ length: width * height }, (_, at) => at + 0.25)
}

/** `EXRLoader` writes scanline 0 at the bottom; samples follow it (ADS `heightmap.test.ts`). */
function flipped(values: Float32Array, width: number, height: number): Float32Array {
  const out = new Float32Array(values.length)
  for (let y = 0; y < height; y++) {
    out.set(values.subarray(y * width, (y + 1) * width), (height - 1 - y) * width)
  }
  return out
}

function base64(lines: string[]): Uint8Array {
  return Uint8Array.from(atob(lines.join('')), char => char.charCodeAt(0))
}

/** Rows 0.5 1.5 2.5 (each × 4), then +100, +200: runs, so every block really compresses. */
const RUNS = Float32Array.from(
  { length: 12 * 3 },
  (_, at) => Math.floor(at / 12) * 100 + Math.floor((at % 12) / 4) + 0.5,
)

/** `RUNS` as written by our writer, re-encoded by the OpenEXR library (exrmetrics 3.4): ZIPS. */
const LIBRARY_ZIPS = base64([
  'di8xAQIAAABjaGFubmVscwBjaGxpc3QAEwAAAFkAAgAAAAAAAAABAAAAAQAAAABjb21wcmVzc2lvbgBjb21wcmVz',
  'c2lvbgABAAAAAmRhdGFXaW5kb3cAYm94MmkAEAAAAAAAAAAAAAAACwAAAAIAAABkaXNwbGF5V2luZG93AGJveDJp',
  'ABAAAAAAAAAAAAAAAAsAAAACAAAAbGluZU9yZGVyAGxpbmVPcmRlcgABAAAAAHBpeGVsQXNwZWN0UmF0aW8AZmxv',
  'YXQABAAAAAAAgD9zY3JlZW5XaW5kb3dDZW50ZXIAdjJmAAgAAAAAAAAAAAAAAHNjcmVlbldpbmRvd1dpZHRoAGZs',
  'b2F0AAQAAAAAAIA/dHlwZQBzdHJpbmcADQAAAHNjYW5saW5laW1hZ2UASgEAAAAAAABrAQAAAAAAAIoBAAAAAAAA',
  'AAAAABkAAAB4XmM4YQGBJ80h8JQZGG5z3osVAgBA3hfEAQAAABcAAAB4XmPw3A6B3lsh0HczBB6ywwoBNOoXwwIA',
  'AAAYAAAAeF5jaIAChwMQuCABAvc7okKoNAA2xhfB',
])

/** The same samples converted to HALF and RLE by the OpenEXR library. */
const LIBRARY_RLE_HALF = base64([
  'di8xAQIAAABjaGFubmVscwBjaGxpc3QAEwAAAFkAAQAAAAAAAAABAAAAAQAAAABjb21wcmVzc2lvbgBjb21wcmVz',
  'c2lvbgABAAAAAWRhdGFXaW5kb3cAYm94MmkAEAAAAAAAAAAAAAAACwAAAAIAAABkaXNwbGF5V2luZG93AGJveDJp',
  'ABAAAAAAAAAAAAAAAAsAAAACAAAAbGluZU9yZGVyAGxpbmVPcmRlcgABAAAAAHBpeGVsQXNwZWN0UmF0aW8AZmxv',
  'YXQABAAAAAAAgD9zY3JlZW5XaW5kb3dDZW50ZXIAdjJmAAgAAAAAAAAAAAAAAHNjcmVlbldpbmRvd1dpZHRoAGZs',
  'b2F0AAQAAAAAAIA/dHlwZQBzdHJpbmcADQAAAHNjYW5saW5laW1hZ2UASgEAAAAAAABiAQAAAAAAAHoBAAAAAAAA',
  'AAAAABAAAAD/RAKA/4gCgP+IAoD/hgqAAQAAABAAAAD/SAKA/5ACgP+QAoD/bgqAAgAAABAAAAD/AAqA/7gCgP+G',
  'AoD/gwKA',
])

describe('an OpenEXR picture', () => {
  it('reads back what it wrote, each channel in its place, the top row first', () => {
    const pixels = new Float32Array([4, 2, 1, 1, 0.5, 0.25, 0.125, 1, 8, 0, 0, 1, 0, 0, 16, 1])
    const back = pictureFromExr(exrFromPicture(2, 2, pixels))

    expect(back.width).toBe(2)
    expect(back.height).toBe(2)
    expect([...back.pixels]).toEqual([...pixels])
  })

  it('lists its channels in the alphabetical order the format requires', () => {
    const header = new TextDecoder('latin1').decode(
      exrFromPicture(1, 1, new Float32Array([1, 2, 3, 1])).subarray(0, 120),
    )
    expect(header.indexOf('B\0')).toBeLessThan(header.indexOf('G\0'))
    expect(header.indexOf('G\0')).toBeLessThan(header.indexOf('R\0'))
  })

  it('reads a grey file on all three channels', () => {
    const grey = exrFromHeightmap({ width: 1, height: 1, values: Float32Array.of(0.5) })
    expect([...pictureFromExr(grey).pixels]).toEqual([0.5, 0.5, 0.5, 1])
  })

  // Each block inflated once for the three channels: what each plane holds must not move.
  it('reads each channel of a file holding more, whatever their kinds and order', () => {
    const back = pictureFromExr(
      scanlineExr({
        width: 3,
        height: 2,
        channels: [
          { name: 'A', pixelType: HALF, value: () => 0x3800 },
          { name: 'B', pixelType: FLOAT, value: (x, y) => 10 + y * 3 + x },
          { name: 'G', pixelType: HALF, value: () => 0x3c00 },
          { name: 'R', pixelType: FLOAT, value: (x, y) => y * 3 + x + 0.25 },
        ],
      }),
    )

    expect(back.width).toBe(3)
    expect(back.height).toBe(2)
    // The top row first: file scanline 0, as `EXRLoader` hands it over and flips back.
    expect([...back.pixels]).toEqual(
      Array.from({ length: 6 }, (_, at) => [at + 0.25, 1, 10 + at, 1]).flat(),
    )
  })

  it('refuses a picture whose size does not match its pixels', () => {
    expect(() => exrFromPicture(2, 2, new Float32Array(4))).toThrow(/size/)
  })

  it('keeps its alpha when asked to, and says the file had one', () => {
    const file = scanlineExr({
      width: 1,
      height: 1,
      channels: [
        { name: 'A', pixelType: HALF, value: () => 0x3800 },
        { name: 'B', pixelType: HALF, value: () => 0x3c00 },
        { name: 'G', pixelType: HALF, value: () => 0x3c00 },
        { name: 'R', pixelType: HALF, value: () => 0x3c00 },
      ],
    })

    expect(pictureFromExr(file).pixels[3]).toBe(1)
    const kept = pictureFromExr(file, { keepAlpha: true })
    // As the file stores it: each colour multiplied by its alpha already.
    expect([...kept.pixels]).toEqual([1, 1, 1, 0.5])
  })

  it('writes full floats as they are, as blue, green, red at the origin by default', () => {
    const pixels = new Float32Array([123456.75, 1e-30, 3.14159, 1, 0, 0.1, 70000, 1])
    const file = exrFromPicture(2, 1, pixels)

    expect(exrHeaderOf(file).layout).toEqual({
      channels: [
        { name: 'B', type: 'float', from: 2 },
        { name: 'G', type: 'float', from: 1 },
        { name: 'R', type: 'float', from: 0 },
      ],
      dataWindow: { xMin: 0, yMin: 0, xMax: 1, yMax: 0 },
      displayWindow: { xMin: 0, yMin: 0, xMax: 1, yMax: 0 },
      dropped: [],
    })
    expect([...pictureFromExr(file).pixels]).toEqual([...pixels])
  })
})

/**
 * A file read, then written back with the layout it was read with: the same layout, and every
 * sample back to its own value — bit for bit, `Object.is` telling -0 from 0.
 */
function roundTrip(file: Uint8Array) {
  const { width, height, layout } = exrHeaderOf(file)
  const read = pictureFromExr(file, { keepAlpha: true })
  const written = exrFromPicture(width, height, read.pixels, layout)
  const again = pictureFromExr(written, { keepAlpha: true })
  expect(exrHeaderOf(written)).toEqual({ width, height, layout })
  expect([...again.pixels].every((value, at) => Object.is(value, read.pixels[at]))).toBe(true)
  return { layout, read }
}

describe('an OpenEXR picture written back as read', () => {
  const halves = [0x3c00, 0x7bff, 0x0001, 0x8400, 0x5640, 0x3555, 0x8000, 0x0400]

  it('keeps an alpha every pixel of which is opaque, in half floats', () => {
    const file = scanlineExr({
      width: 4,
      height: 2,
      channels: [
        { name: 'A', pixelType: HALF, value: () => 0x3c00 },
        ...['B', 'G', 'R'].map((name, channel) => ({
          name,
          pixelType: HALF,
          value: (x: number, y: number) => halves[(y * 4 + x + channel) % 8],
        })),
      ],
    })

    const { layout, read } = roundTrip(file)

    expect(layout.channels.map(({ name, type, from }) => [name, type, from])).toEqual([
      ['A', 'half', 3],
      ['B', 'half', 2],
      ['G', 'half', 1],
      ['R', 'half', 0],
    ])
    expect(read.pixels.some(value => value > 60000)).toBe(true)
  })

  it('keeps a grey picture a single Y channel', () => {
    const file = scanlineExr({
      width: 4,
      height: 2,
      channels: [{ name: 'Y', pixelType: HALF, value: (x, y) => halves[y * 4 + x] }],
    })

    expect(roundTrip(file).layout.channels).toEqual([{ name: 'Y', type: 'half', from: 'grey' }])
    // A colour painted on it is written as its grey.
    const painted = exrFromPicture(1, 1, Float32Array.of(1, 0, 0, 1), exrHeaderOf(file).layout)
    expect(pictureFromExr(painted).pixels[0]).toBeCloseTo(0.2126, 3)
  })

  it('keeps each channel in its own type: an alpha of floats beside colours of halves', () => {
    const file = scanlineExr({
      width: 4,
      height: 2,
      channels: [
        { name: 'A', pixelType: FLOAT, value: (x, y) => (y * 4 + x) / 7 },
        ...['B', 'G', 'R'].map(name => ({
          name,
          pixelType: HALF,
          value: (x: number, y: number) => halves[y * 4 + x],
        })),
      ],
    })

    const { layout } = roundTrip(file)

    expect(layout.channels.map(({ type }) => type)).toEqual(['float', 'half', 'half', 'half'])
  })

  it('keeps its data window where the file placed it, and its display window', () => {
    const file = scanlineExr({
      width: 3,
      height: 2,
      xMin: 10,
      yMin: -5,
      display: [0, -8, 20, 4],
      channels: ['B', 'G', 'R'].map(name => ({
        name,
        pixelType: FLOAT,
        value: (x: number, y: number) => y * 3 + x + 0.5,
      })),
    })

    const { layout } = roundTrip(file)

    expect(layout.dataWindow).toEqual({ xMin: 10, yMin: -5, xMax: 12, yMax: -4 })
    expect(layout.displayWindow).toEqual({ xMin: 0, yMin: -8, xMax: 20, yMax: 4 })
    // Resized, its pixels keep their corner, and the windows follow their size.
    const resized = exrHeaderOf(exrFromPicture(1, 1, Float32Array.of(1, 1, 1, 1), layout))
    expect(resized.layout.dataWindow).toEqual({ xMin: 10, yMin: -5, xMax: 10, yMax: -5 })
    expect(resized.layout.displayWindow).toEqual(resized.layout.dataWindow)
  })

  it('names the channels it does not read, which a save cannot keep', () => {
    const file = scanlineExr({
      width: 1,
      height: 1,
      channels: ['B', 'G', 'R', 'Z'].map(name => ({ name, pixelType: FLOAT, value: () => 2 })),
    })

    expect(exrHeaderOf(file).layout.dropped).toEqual(['Z'])
  })
})

describe('a half float', () => {
  /** A picture of one Y channel of halves, written back as read. */
  const halvesBack = (values: number[]) => {
    const pixels = Float32Array.from(values.flatMap(value => [value, value, value, 1]))
    const layout = exrHeaderOf(
      scanlineExr({
        width: 1,
        height: 1,
        channels: [{ name: 'Y', pixelType: HALF, value: () => 0 }],
      }),
    ).layout
    const written = exrFromPicture(values.length, 1, pixels, {
      ...layout,
      dataWindow: { xMin: 0, yMin: 0, xMax: values.length - 1, yMax: 0 },
      displayWindow: { xMin: 0, yMin: 0, xMax: values.length - 1, yMax: 0 },
    })
    return [...pictureFromExr(written).pixels].filter((_, at) => at % 4 === 0)
  }

  /** Every one of the 65536 bit patterns, through the reader's table and back. */
  it('is written back to its own bits, every one of them', () => {
    const file = scanlineExr({
      width: 256,
      height: 256,
      channels: [{ name: 'Y', pixelType: HALF, value: (x, y) => y * 256 + x }],
    })

    // NaNs keep being NaNs, whatever payload they carry.
    roundTrip(file)
  })

  it('rounds to the nearest, ties to even, and past the largest is infinity', () => {
    expect(halvesBack([1 + 2 ** -11, 1 + 3 * 2 ** -11, 1e6, -1e6, 2 ** -26])).toEqual([
      1,
      1 + 2 ** -9,
      Infinity,
      -Infinity,
      0,
    ])
  })
})

describe('an OpenEXR heightmap', () => {
  it('reads back exactly what it writes, compressed or not', () => {
    const width = 37
    const height = 23 // one full ZIP block of 16 lines, then a short one
    const samples = { width, height, values: unique(width, height) }

    for (const compression of ['none', 'zip'] satisfies ('none' | 'zip')[]) {
      const held = heightmapFromExr(exrFromHeightmap(samples, { compression }))
      expect(held.width).toBe(width)
      expect(held.height).toBe(height)
      expect(held.values).toEqual(samples.values)
    }
  })

  it('zips by default, and a smooth field shrinks', () => {
    const samples = { width: 64, height: 40, values: unique(64, 40) }
    const zipped = exrFromHeightmap(samples)
    expect(zipped.byteLength).toBeLessThan(
      exrFromHeightmap(samples, { compression: 'none' }).length,
    )
    expect(heightmapFromExr(zipped.buffer).values).toEqual(samples.values)
  })

  it('puts sample row 0 on the last scanline, where EXRLoader reads it', () => {
    const samples = { width: 3, height: 2, values: Float32Array.of(1, 2, 3, 4, 5, 6) }
    const bytes = exrFromHeightmap(samples, { compression: 'none' })
    // Uncompressed: the last scanline holds the last floats of the file.
    expect(new Float32Array(bytes.slice(-12).buffer)).toEqual(Float32Array.of(1, 2, 3))
    expect(new Float32Array(bytes.slice(-32, -20).buffer)).toEqual(Float32Array.of(4, 5, 6))
  })

  it('reads the file ADS writes, flipped as EXRLoader hands it over', () => {
    const fileValues = unique(5, 3)
    const held = heightmapFromExr(openExrFloatY(5, 3, fileValues))

    expect(held.width).toBe(5)
    expect(held.height).toBe(3)
    expect(held.values).toEqual(flipped(fileValues, 5, 3))
  })

  it('reads ZIPS and RLE blocks the OpenEXR library compressed', () => {
    expect(heightmapFromExr(LIBRARY_ZIPS).values).toEqual(RUNS)
    expect(heightmapFromExr(LIBRARY_RLE_HALF).values).toEqual(RUNS)
  })

  it('widens HALF samples to float, subnormals, infinities and NaN included', () => {
    const bits = [0x0000, 0x8000, 0x0001, 0x03ff, 0x0400, 0x3c00, 0xc000, 0x3555, 0x7bff]
    const special = [0x7c00, 0xfc00, 0x7e00]
    const all = [...bits, ...special]
    const bytes = scanlineExr({
      width: all.length,
      height: 1,
      channels: [{ name: 'Y', pixelType: HALF, value: x => all[x] }],
    })

    expect(Array.from(heightmapFromExr(bytes).values)).toEqual([
      0,
      -0,
      2 ** -24,
      1023 * 2 ** -24,
      2 ** -14,
      1,
      -2,
      0.333251953125,
      65504,
      Infinity,
      -Infinity,
      NaN,
    ])
  })

  it('sizes the grid from a data window that does not start at 0', () => {
    const held = heightmapFromExr(
      scanlineExr({
        xMin: -3,
        yMin: 10,
        width: 4,
        height: 3,
        channels: [{ name: 'Y', pixelType: FLOAT, value: (x, y) => y * 4 + x + 0.25 }],
      }),
    )

    expect(held.width).toBe(4)
    expect(held.height).toBe(3)
    expect(held.values).toEqual(flipped(unique(4, 3), 4, 3))
  })

  it('places blocks stored in decreasing line order by their own y', () => {
    const channels = [{ name: 'Y', pixelType: FLOAT, value: (x: number, y: number) => y * 6 + x }]
    const increasing = heightmapFromExr(scanlineExr({ width: 6, height: 5, channels }))
    const decreasing = heightmapFromExr(
      scanlineExr({ width: 6, height: 5, channels, decreasing: true }),
    )

    expect(decreasing.values).toEqual(increasing.values)
  })

  it('takes R from an RGB file, whatever the channel order', () => {
    const held = heightmapFromExr(
      scanlineExr({
        width: 3,
        height: 2,
        channels: [
          { name: 'B', pixelType: HALF, value: () => 0x3c00 },
          { name: 'G', pixelType: FLOAT, value: () => -1 },
          { name: 'R', pixelType: FLOAT, value: (x, y) => y * 3 + x + 0.25 },
        ],
      }),
    )

    expect(held.values).toEqual(flipped(unique(3, 2), 3, 2))
  })

  it('refuses what is not a flat scanline OpenEXR it can decode', () => {
    expect(isOpenExr(new TextEncoder().encode('\x89PNG\r\n'))).toBe(false)
    expect(() => heightmapFromExr(new TextEncoder().encode('not an image'))).toThrow(
      /not an OpenEXR/,
    )

    const tiled = openExrFloatY(2, 2, unique(2, 2))
    tiled[5] |= 0x02 // version field bit 9: tiled
    expect(isOpenExr(tiled)).toBe(true)
    expect(() => heightmapFromExr(tiled)).toThrow(/Tiled/)

    const piz = openExrFloatY(2, 2, unique(2, 2))
    piz[headerValueAt(piz, 'compression')] = 4
    expect(() => heightmapFromExr(piz)).toThrow(/PIZ/)
  })

  it('refuses a truncated file', () => {
    const bytes = exrFromHeightmap({ width: 8, height: 8, values: unique(8, 8) })
    expect(() => heightmapFromExr(bytes.slice(0, bytes.byteLength - 10))).toThrow(/OpenEXR/)
  })
})

/** Where an attribute's value starts, to corrupt it on purpose. */
function headerValueAt(bytes: Uint8Array, name: string): number {
  const marker = new TextEncoder().encode(`${name}\0`)
  for (let at = 8; at < bytes.byteLength; at++) {
    if (marker.every((byte, k) => bytes[at + k] === byte)) {
      const typeEnd = bytes.indexOf(0, at + marker.byteLength)
      return typeEnd + 1 + 4
    }
  }
  throw new Error(`no ${name} attribute`)
}

const HALF = 1
const FLOAT = 2

type FixtureChannel = {
  name: string
  pixelType: number
  /** File coordinates relative to the data window; a HALF value is its bit pattern. */
  value: (x: number, y: number) => number
}

/** Uncompressed scanline OpenEXR with any channels, data window and line order. */
function scanlineExr(options: {
  width: number
  height: number
  channels: FixtureChannel[]
  xMin?: number
  yMin?: number
  /** The display window, the data window unless said. */
  display?: [number, number, number, number]
  decreasing?: boolean
}): Uint8Array {
  const { width, height, channels } = options
  const xMin = options.xMin ?? 0
  const yMin = options.yMin ?? 0
  const chlist = concat(
    ...channels.map(one =>
      concat(cstr(one.name), i32(one.pixelType), Uint8Array.of(0, 0, 0, 0), i32(1), i32(1)),
    ),
    Uint8Array.of(0),
  )
  const window = box2i(xMin, yMin, xMin + width - 1, yMin + height - 1)
  const header = concat(
    u32(MAGIC),
    u32(VERSION),
    attribute('channels', 'chlist', chlist),
    attribute('compression', 'compression', Uint8Array.of(NO_COMPRESSION)),
    attribute('dataWindow', 'box2i', window),
    attribute('displayWindow', 'box2i', options.display ? box2i(...options.display) : window),
    attribute('lineOrder', 'lineOrder', Uint8Array.of(options.decreasing ? 1 : INCREASING_Y)),
    attribute('pixelAspectRatio', 'float', f32(1)),
    attribute('screenWindowCenter', 'v2f', concat(f32(0), f32(0))),
    attribute('screenWindowWidth', 'float', f32(1)),
    Uint8Array.of(0),
  )

  const lineBytes = channels.reduce((sum, one) => sum + width * (one.pixelType === HALF ? 2 : 4), 0)
  const block = 8 + lineBytes
  const bodyAt = header.byteLength + height * 8
  const out = new Uint8Array(bodyAt + height * block)
  out.set(header)
  const view = new DataView(out.buffer)
  for (let stored = 0; stored < height; stored++) {
    const y = options.decreasing ? height - 1 - stored : stored
    let cursor = bodyAt + stored * block
    // The offset table stays in increasing y whatever the order blocks are stored in.
    view.setBigUint64(header.byteLength + y * 8, BigInt(cursor), true)
    view.setInt32(cursor, yMin + y, true)
    view.setInt32(cursor + 4, lineBytes, true)
    cursor += 8
    for (const one of channels) {
      for (let x = 0; x < width; x++) {
        if (one.pixelType === HALF) {
          view.setUint16(cursor, one.value(x, y), true)
          cursor += 2
        } else {
          view.setFloat32(cursor, one.value(x, y), true)
          cursor += 4
        }
      }
    }
  }
  return out
}

// Copied from AI Desktop Studio `engines/scene/openExr-fixtures.ts`: the file ADS tests read.

const MAGIC = 20000630
const VERSION = 2
const NO_COMPRESSION = 0
const INCREASING_Y = 0

function openExrFloatY(width: number, height: number, values: Float32Array): Uint8Array {
  if (values.length !== width * height) throw new Error('heightmap size does not match its samples')

  const header = headerOf(width, height)
  const scanlineBytes = width * 4
  const scanlineBlock = 8 + scanlineBytes
  const bodyAt = header.byteLength + height * 8
  const out = new Uint8Array(bodyAt + height * scanlineBlock)
  out.set(header)

  const view = new DataView(out.buffer)
  let cursor = header.byteLength
  for (let y = 0; y < height; y++) {
    view.setBigUint64(cursor, BigInt(bodyAt + y * scanlineBlock), true)
    cursor += 8
  }

  for (let y = 0; y < height; y++) {
    view.setInt32(cursor, y, true)
    cursor += 4
    view.setInt32(cursor, scanlineBytes, true)
    cursor += 4
    const row = values.subarray(y * width, (y + 1) * width)
    out.set(new Uint8Array(row.buffer, row.byteOffset, row.byteLength), cursor)
    cursor += scanlineBytes
  }

  return out
}

function headerOf(width: number, height: number): Uint8Array {
  const parts = [
    u32(MAGIC),
    u32(VERSION),
    attribute('channels', 'chlist', chlistY()),
    attribute('compression', 'compression', Uint8Array.of(NO_COMPRESSION)),
    attribute('dataWindow', 'box2i', box2i(0, 0, width - 1, height - 1)),
    attribute('displayWindow', 'box2i', box2i(0, 0, width - 1, height - 1)),
    attribute('lineOrder', 'lineOrder', Uint8Array.of(INCREASING_Y)),
    attribute('pixelAspectRatio', 'float', f32(1)),
    attribute('screenWindowCenter', 'v2f', concat(f32(0), f32(0))),
    attribute('screenWindowWidth', 'float', f32(1)),
    Uint8Array.of(0),
  ]
  return concat(...parts)
}

function chlistY(): Uint8Array {
  return concat(cstr('Y'), i32(FLOAT), Uint8Array.of(0, 0, 0, 0), i32(1), i32(1), Uint8Array.of(0))
}

function attribute(name: string, type: string, value: Uint8Array): Uint8Array {
  return concat(cstr(name), cstr(type), i32(value.byteLength), value)
}

function box2i(xMin: number, yMin: number, xMax: number, yMax: number): Uint8Array {
  return concat(i32(xMin), i32(yMin), i32(xMax), i32(yMax))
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
