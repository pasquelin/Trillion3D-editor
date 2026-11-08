import { describe, expect, it } from 'vitest'
import type { RgbaImage } from './png'
import { psdBytesOf, type PsdLayer } from './psdDocument'

/** Pixels of `width` × `height`, each the RGBA `paint` gives it. */
function image(
  width: number,
  height: number,
  paint: (x: number, y: number) => readonly number[],
): RgbaImage {
  const pixels = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y += 1)
    for (let x = 0; x < width; x += 1) pixels.set(paint(x, y), (y * width + x) * 4)
  return { width, height, pixels }
}

const layer = (name: string, over: Partial<PsdLayer> & Pick<PsdLayer, 'image'>): PsdLayer => ({
  name,
  opacity: 1,
  hidden: false,
  blend: 'normal',
  clipped: false,
  left: 0,
  top: 0,
  ...over,
})

/** A run of PackBits rows undone: what any reader of the file does. */
function unpacked(bytes: Uint8Array, at: number, count: number): { bytes: number[]; end: number } {
  const out: number[] = []
  let from = at
  while (out.length < count) {
    const header = bytes[from] ?? 0
    from += 1
    if (header < 128) {
      out.push(...bytes.subarray(from, from + header + 1))
      from += header + 1
    } else if (header > 128) {
      out.push(...new Array<number>(257 - header).fill(bytes[from] ?? 0))
      from += 1
    }
  }
  return { bytes: out, end: from }
}

type ReadLayer = { box: number[]; channels: Map<number, number[]> }

/** The layer records and channels of a `.psd` this writer made, read back. */
function readLayers(bytes: Uint8Array): ReadLayer[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset)
  // Header 26, two empty sections, the section length and the info length.
  let at = 26 + 8 + 8
  const count = -view.getInt16(at)
  at += 2
  const records: { box: number[]; lengths: { id: number; length: number }[] }[] = []
  for (let index = 0; index < count; index += 1) {
    const box = [0, 4, 8, 12].map(step => view.getInt32(at + step))
    at += 16
    const channels = view.getUint16(at)
    at += 2
    const lengths = Array.from({ length: channels }, (_, step) => ({
      id: view.getInt16(at + step * 6),
      length: view.getUint32(at + step * 6 + 2),
    }))
    at += channels * 6 + 12
    at += 4 + view.getUint32(at)
    records.push({ box, lengths })
  }
  return records.map(({ box, lengths }) => {
    const [top = 0, left = 0, bottom = 0, right = 0] = box
    const channels = new Map<number, number[]>()
    for (const { id, length } of lengths) {
      const packed = view.getUint16(at) === 1
      const rows = bottom - top
      const read = packed ? unpacked(bytes, at + 2 + rows * 2, (right - left) * rows).bytes : []
      channels.set(id, read)
      at += length
    }
    return { box, channels }
  })
}

/** The bytes as one hex string, which is how a whole file is pinned. */
const hexOf = (bytes: Uint8Array): string =>
  Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')

const OPAQUE_RED = [255, 0, 0, 255]
const CLEAR = [0, 0, 0, 0]

describe('a layered .psd', () => {
  // Pinned on the writer that packed each row into an array of its own: the faster packing must
  // write the very same file.
  it('writes the same bytes as it always did', () => {
    const rows = [
      [1, 1, 2, 3, 3, 4],
      [5, 5, 5, 5, 6, 7],
      [8, 9, 8, 9, 9, 9],
    ]
    const ground = image(6, 3, (x, y) => {
      const value = rows[y]?.[x] ?? 0
      return [value * 10, value * 20, 255 - value, x === 0 && y === 0 ? 0 : 255]
    })
    const ink = image(6, 3, (x, y) =>
      y === 1 && (x === 2 || x === 3) ? [200, 100, 50, 128] : CLEAR,
    )
    const bytes = psdBytesOf(
      [
        layer('Fond', { image: ground }),
        layer('Encre é', {
          opacity: 0.5,
          hidden: true,
          blend: 'multiply',
          clipped: true,
          image: ink,
        }),
      ],
      ground,
      () => ground,
    )

    expect(hexOf(bytes)).toBe(
      '384250530001000000000000000400000003000000060008000300000000000000000000015000000148fffe000000000000000000000003000000060004ffff0000001000000000001b00010000001b00020000001b3842494d6e6f726dff00000000000028000000000000000004466f6e640000003842494d6c756e690000000c000000040046006f006e0064000000010000000200000002000000040004ffff000000060000000000060001000000060002000000063842494d6d756c208001020000000030000000000000000007456e637265203f3842494d6c756e6900000014000000070045006e006300720065002000e9000000010004000200020000fcfffbfffbff0001000800050006ff0a0014ff1e0028fd32013c4602505a50fe5a0001000800050006ff140028ff3c0050fd6401788c02a0b4a0feb40001000800050006fffe00fdfffc00fbfdfa01f9f802f7f6f7fef600010002ff8000010002ffc800010002ff6400010002ff3200000000000001000800050006000800050006000800050006000400020002ff0a0014ff1e0028fd32013c4602505a50fe5aff140028ff3c0050fd6401788c02a0b4a0feb4fffe00fdfffc00fbfdfa01f9f802f7f6f7fef60000fcfffbfffbff',
    )
  })

  // What a moved group does to its layers: the engine reads each over the part it covers, and
  // the record has to say where that part is in the picture.
  it('places a layer read at an offset where it is in the picture', () => {
    const square = image(3, 2, () => OPAQUE_RED)
    const picture = image(400, 100, () => CLEAR)
    const bytes = psdBytesOf(
      [layer('Moved', { left: 200, top: 40, image: square })],
      picture,
      () => picture,
    )

    const [moved] = readLayers(bytes)
    expect(moved?.box).toEqual([40, 200, 42, 203])
    expect(moved?.channels.get(0)).toEqual([255, 255, 255, 255, 255, 255])
  })

  it('keeps a layer with nothing on it as a layer with no pixels', () => {
    const picture = image(4, 4, () => CLEAR)
    const bytes = psdBytesOf([layer('Empty', { image: picture })], picture, () => picture)

    expect(readLayers(bytes)[0]?.box).toEqual([0, 0, 0, 0])
  })

  // The composite and a layer are each a whole picture's pixels: never both held at once.
  it('asks for the composite only once every layer is packed', () => {
    const read: string[] = []
    const picture = image(2, 2, () => OPAQUE_RED)
    function* layers() {
      for (const name of ['Below', 'Above']) {
        read.push(name)
        yield layer(name, { image: picture })
      }
    }

    psdBytesOf(layers(), picture, () => {
      read.push('composite')
      return picture
    })

    expect(read).toEqual(['Below', 'Above', 'composite'])
  })

  // A literal of one between runs of two is the worst this packing does: 4 bytes for 3.
  it('packs the rows that cost the most, and every one comes back as it went in', () => {
    const worst = [7, 7, 1, 9, 9, 2, 4, 4, 3, 8]
    const random = Array.from({ length: 300 }, (_, at) => (at * 7919) % 5)
    for (const row of [worst, random, [42], new Array<number>(300).fill(3)]) {
      const picture = image(row.length, 2, x => [row[x] ?? 0, 0, 0, 255])
      const [read] = readLayers(
        psdBytesOf([layer('Row', { image: picture })], picture, () => picture),
      )

      expect(read?.channels.get(0)).toEqual([...row, ...row])
    }
  })
})
