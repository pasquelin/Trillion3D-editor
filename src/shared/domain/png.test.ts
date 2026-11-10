import { unzlibSync, zlibSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { decodePng, encodePng, isPng, shownBox, type RgbaImage } from './png'

// Pixels of the fixtures below, from the formulas the script that made them used.
function sample(x: number, y: number, c: number): number {
  return (x * 37 + y * 91 + c * 59 + x * y * 13) % 256
}

function weight(x: number, y: number): number {
  return (x + 2 * y) % 4 === 0 ? 0 : sample(x, y, 3)
}

/** The low byte of a 16-bit fixture sample, which the decoder drops. */
function low(x: number, y: number, c: number): number {
  return (x * 11 + y * 7 + c * 3 + 101) % 256
}

type PixelOf = (x: number, y: number) => number[]

const rgba: PixelOf = (x, y) => [sample(x, y, 0), sample(x, y, 1), sample(x, y, 2), weight(x, y)]
const rgb: PixelOf = (x, y) => [sample(x, y, 0), sample(x, y, 1), sample(x, y, 2), 255]
const gray: PixelOf = (x, y) => [sample(x, y, 0), sample(x, y, 0), sample(x, y, 0), 255]
const grayAlpha: PixelOf = (x, y) => [
  sample(x, y, 0),
  sample(x, y, 0),
  sample(x, y, 0),
  weight(x, y),
]

function packedGray(depth: number): PixelOf {
  return (x, y) => {
    const value = ((x + 2 * y) % (1 << depth)) * (255 / ((1 << depth) - 1))
    return [value, value, value, 255]
  }
}

/** `colours` palette entries, the first `alphas` of them with a tRNS alpha. */
function palette(colours: number, alphas: number): PixelOf {
  return (x, y) => {
    const i = (x * 3 + y * 5) % colours
    return [
      (i * 67 + 13) % 256,
      (i * 29 + 200) % 256,
      (i * 151 + 7) % 256,
      i < alphas ? (i * 85) % 256 : 255,
    ]
  }
}

/** A tRNS key colour: pixels whose source samples all equal it are transparent. */
function keyed(pixel: PixelOf, sourceOf: PixelOf, key: number[]): PixelOf {
  return (x, y) => {
    const source = sourceOf(x, y)
    const hit = key.every((value, c) => source[c] === value)
    return hit ? [...pixel(x, y).slice(0, 3), 0] : pixel(x, y)
  }
}

const rgb16: PixelOf = (x, y) => [0, 1, 2].map(c => sample(x, y, c) * 256 + low(x, y, c))

function imageOf(width: number, height: number, pixel: PixelOf): RgbaImage {
  const pixels = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) pixels.set(pixel(x, y), (y * width + x) * 4)
  }
  return { width, height, pixels }
}

/** Seeded, so a failure replays. */
function randomImage(width: number, height: number, seed: number): RgbaImage {
  const pixels = new Uint8ClampedArray(width * height * 4)
  let state = seed
  for (let at = 0; at < pixels.length; at++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    pixels[at] = state >>> 24
  }
  return { width, height, pixels }
}

function bytesOf(base64: string): Uint8Array {
  return Uint8Array.from(atob(base64), char => char.charCodeAt(0))
}

function fixture(name: string): Uint8Array {
  return bytesOf(FIXTURES[name].join(''))
}

// Chunk framing, enough to tamper with a file and keep its CRCs right.
type Chunk = [string, Uint8Array]

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (const byte of bytes) {
    crc ^= byte
    for (let k = 0; k < 8; k++) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1
  }
  return (crc ^ 0xffffffff) >>> 0
}

function chunksOf(png: Uint8Array): Chunk[] {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength)
  const chunks: Chunk[] = []
  for (let at = 8; at < png.length;) {
    const length = view.getUint32(at)
    const type = String.fromCharCode(...png.subarray(at + 4, at + 8))
    chunks.push([type, png.slice(at + 8, at + 8 + length)])
    at += length + 12
  }
  return chunks
}

function pngOf(chunks: Chunk[]): Uint8Array {
  const parts: number[] = [137, 80, 78, 71, 13, 10, 26, 10]
  for (const [type, data] of chunks) {
    const body = Uint8Array.from([...type].map(char => char.charCodeAt(0)).concat(...data))
    parts.push(...uint32(data.length), ...body, ...uint32(crc32(body)))
  }
  return Uint8Array.from(parts)
}

function uint32(value: number): number[] {
  return [value >>> 24, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff]
}

function withChunk(
  png: Uint8Array,
  type: string,
  replace: (data: Uint8Array) => Uint8Array,
): Uint8Array {
  return pngOf(
    chunksOf(png).map(([name, data]): Chunk => [name, name === type ? replace(data) : data]),
  )
}

function header(width: number, height: number, depth: number, colorType: number): Uint8Array {
  return Uint8Array.from([...uint32(width), ...uint32(height), depth, colorType, 0, 0, 0])
}

describe('isPng', () => {
  it('knows a PNG by its signature', () => {
    expect(isPng(encodePng(imageOf(1, 1, rgba)))).toBe(true)
  })

  it('refuses bytes that are not a PNG', () => {
    expect(isPng(new Uint8Array(0))).toBe(false)
    expect(isPng(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70]))).toBe(false)
    expect(isPng(new TextEncoder().encode('PNG, honestly'))).toBe(false)
    expect(isPng(Uint8Array.from([137, 80, 78, 71, 13, 10, 26]))).toBe(false)
  })
})

describe('encodePng then decodePng', () => {
  it('keeps R, G and B where alpha is 0, the reason this codec exists', () => {
    const image: RgbaImage = {
      width: 3,
      height: 1,
      pixels: Uint8ClampedArray.from([200, 100, 50, 0, 1, 2, 3, 0, 255, 255, 255, 0]),
    }

    expect(decodePng(encodePng(image))).toEqual(image)
  })

  it('keeps random pixels exact, on non-square images', () => {
    for (const [width, height, seed] of [
      [37, 19, 1],
      [1, 64, 2],
      [257, 3, 3],
      [1, 1, 4],
    ]) {
      const image = randomImage(width, height, seed)

      expect(decodePng(encodePng(image))).toEqual(image)
    }
  })

  it('keeps a smooth image exact, its rows filtered other than with None', () => {
    const image = imageOf(64, 48, (x, y) => [x * 4, y * 5, (x + y) * 2, 255 - x - y])
    const png = encodePng(image)
    const raw = unzlibSync(chunksOf(png).find(([type]) => type === 'IDAT')?.[1] ?? new Uint8Array())
    const filters = new Set(Array.from({ length: 48 }, (_, y) => raw[y * (64 * 4 + 1)]))

    expect(decodePng(png)).toEqual(image)
    expect([...filters].some(filter => filter !== 0)).toBe(true)
  })

  it('writes 8-bit RGBA, non-interlaced', () => {
    const [[type, data]] = chunksOf(encodePng(imageOf(5, 3, rgba)))

    expect(type).toBe('IHDR')
    expect([...data]).toEqual([...header(5, 3, 8, 6)])
  })
})

describe('encodePng', () => {
  it('refuses pixels that do not match the size', () => {
    expect(() => encodePng({ width: 2, height: 2, pixels: new Uint8ClampedArray(15) })).toThrow(
      'The pixels hold 15 bytes; a 2 x 2 RGBA image needs 16',
    )
  })

  it('refuses an empty image', () => {
    expect(() => encodePng({ width: 0, height: 4, pixels: new Uint8ClampedArray(0) })).toThrow(
      'A PNG needs a whole width and height of at least 1, not 0 x 4',
    )
  })
})

describe('decodePng, on files from other encoders', () => {
  // ffmpeg 9 (its -pred forces a filter, after a Sub first row), Pillow 12 and ImageMagick 7
  // (libpng), plus chunk surgery for tRNS keys and a split IDAT. Each file was checked to decode
  // to these pixels with ffmpeg and Pillow (16-bit ones: to the exact 16-bit samples, with ffmpeg).
  const cases: [string, number, number, PixelOf][] = [
    ['rgba8-none', 7, 5, rgba],
    ['rgba8-sub', 7, 5, rgba],
    ['rgba8-up', 7, 5, rgba],
    ['rgba8-avg', 7, 5, rgba],
    ['rgba8-paeth', 7, 5, rgba],
    ['rgba8-mixed', 7, 5, rgba],
    ['rgba8-split', 7, 5, rgba],
    ['rgb8', 7, 5, rgb],
    ['gray8', 7, 5, gray],
    ['graya8', 7, 5, grayAlpha],
    ['rgba16', 7, 5, rgba],
    ['rgb16', 7, 5, rgb],
    ['gray16', 7, 5, gray],
    ['graya16', 7, 5, grayAlpha],
    ['gray1', 7, 5, packedGray(1)],
    ['gray2', 7, 5, packedGray(2)],
    ['gray4', 7, 5, packedGray(4)],
    ['palette8', 7, 5, palette(20, 6)],
    ['palette4', 7, 5, palette(11, 3)],
    ['palette2', 7, 5, palette(3, 2)],
    ['palette1', 7, 5, palette(2, 1)],
    ['adam7-rgba8', 13, 9, rgba],
    ['adam7-rgba16', 13, 9, rgba],
    ['adam7-tiny', 3, 2, rgba],
    ['adam7-gray1', 11, 6, packedGray(1)],
    ['gray8-trns', 7, 5, keyed(gray, gray, [sample(2, 1, 0)])],
    ['rgb8-trns', 7, 5, keyed(rgb, rgb, rgb(2, 1).slice(0, 3))],
    ['rgb16-trns', 7, 5, keyed(rgb, rgb16, rgb16(2, 1))],
  ]

  it.each(cases)('reads %s', (name, width, height, pixel) => {
    expect(decodePng(fixture(name))).toEqual(imageOf(width, height, pixel))
  })

  it('keeps the colour of a pixel whose alpha is 0', () => {
    const { pixels } = decodePng(fixture('rgba8-paeth'))
    // Pixel (2, 1) of the 7-wide fixture, a weight of 0 over a bright colour.
    const at = (1 * 7 + 2) * 4

    expect([...pixels.subarray(at, at + 4)]).toEqual([191, 250, 53, 0])
  })

  it('matches a 16-bit tRNS key at full precision, not by its high byte', () => {
    // The key of rgb16-trns with one low byte changed: no pixel is that colour any more.
    const key = rgb16(2, 1).flatMap(value => [value >>> 8, value & 0xff])
    key[5] ^= 1
    const chunks = chunksOf(fixture('rgb16'))
    const near = pngOf([
      ...chunks.slice(0, -2),
      ['tRNS', Uint8Array.from(key)],
      ...chunks.slice(-2),
    ])

    expect(decodePng(near)).toEqual(imageOf(7, 5, rgb))
  })
})

describe('decodePng, refusals', () => {
  const png = encodePng(randomImage(6, 4, 9))

  it('refuses bytes that are not a PNG', () => {
    expect(() => decodePng(new TextEncoder().encode('not an image'))).toThrow(
      'These bytes are not a PNG: the PNG signature is missing',
    )
  })

  it('refuses a truncated file', () => {
    expect(() => decodePng(png.subarray(0, png.length - 20))).toThrow('The PNG is truncated')
  })

  it('refuses a chunk whose CRC does not match', () => {
    const corrupt = png.slice()
    corrupt[corrupt.length - 20] ^= 0x40

    expect(() => decodePng(corrupt)).toThrow(
      'The PNG IDAT chunk is corrupt: its CRC does not match',
    )
  })

  it('refuses an unknown critical chunk, skips an unknown ancillary one', () => {
    const [head, ...rest] = chunksOf(png)
    const extra = (type: string) => pngOf([head, [type, Uint8Array.from([1, 2, 3])], ...rest])

    expect(() => decodePng(extra('ZZZZ'))).toThrow(
      'The PNG uses a critical chunk this reader does not know: ZZZZ',
    )
    expect(decodePng(extra('zzZZ'))).toEqual(decodePng(png))
  })

  it('refuses an unknown row filter', () => {
    const bad = withChunk(png, 'IDAT', data => {
      const raw = unzlibSync(data)
      raw[0] = 5
      return zlibSync(raw)
    })

    expect(() => decodePng(bad)).toThrow('The PNG uses an unknown row filter: 5')
  })

  it('refuses image data shorter than its header asks for', () => {
    const short = withChunk(png, 'IDAT', data => zlibSync(unzlibSync(data).subarray(0, 40)))

    expect(() => decodePng(short)).toThrow(
      'The PNG image data holds 40 bytes of scanlines, not 100',
    )
  })

  it('refuses image data that is not zlib', () => {
    const bad = withChunk(png, 'IDAT', () => Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8]))

    expect(() => decodePng(bad)).toThrow('The PNG image data does not inflate')
  })

  it('refuses a bit depth its colour type cannot have', () => {
    const bad = withChunk(png, 'IHDR', () => header(6, 4, 4, 6))

    expect(() => decodePng(bad)).toThrow('The PNG colour type 6 cannot have a bit depth of 4')
  })

  it('refuses a file with no IEND', () => {
    const chunks = chunksOf(png)

    expect(() => decodePng(pngOf(chunks.slice(0, -1)))).toThrow(
      'The PNG is truncated: it has no IEND chunk',
    )
  })

  it('refuses a palette image without its palette', () => {
    const bad = pngOf([
      ['IHDR', header(1, 1, 8, 3)],
      ['IDAT', zlibSync(Uint8Array.from([0, 0]))],
      ['IEND', new Uint8Array(0)],
    ])

    expect(() => decodePng(bad)).toThrow('The PNG is palette-based but has no PLTE chunk')
  })

  it('refuses a palette index past the palette', () => {
    const bad = pngOf([
      ['IHDR', header(2, 1, 8, 3)],
      ['PLTE', Uint8Array.from([10, 20, 30])],
      ['IDAT', zlibSync(Uint8Array.from([0, 0, 1]))],
      ['IEND', new Uint8Array(0)],
    ])

    expect(() => decodePng(bad)).toThrow('The PNG uses palette index 1, past its 1-colour palette')
  })
})

/** Base64 PNGs made by ffmpeg, Pillow and ImageMagick from the formulas at the top of this file. */
const FIXTURES: Record<string, string[]> = {
  'rgba8-none': [
    'iVBORw0KGgoAAAANSUhEUgAAAAcAAAAFCAYAAACJmvbYAAAACXBIWXMAAAAAAAAAAQCEeRdzAAAAk0lEQVR4nGNg',
    'sC5jUE2Yfc2r9cDv/FVPFaac52LY+UU/655kSD9D9LSLPL0nmO32/zJl+KiTvkg5buaV0Amn2doP/WVg2PZRh+Gr',
    'QfYyE6C24nUvVTa91QArAgo9ZBD0aT8UO+My38on8mBFjjXbP4FMuiniz8CQs/wRw1GgxXKRU86XA7Vd4HZj0EyZ',
    'f6tp7w9jAMgdQmGhbYTxAAAAAElFTkSuQmCC',
  ],
  'rgba8-sub': [
    'iVBORw0KGgoAAAANSUhEUgAAAAcAAAAFCAYAAACJmvbYAAAACXBIWXMAAAAAAAAAAQCEeRdzAAAAWUlEQVR4nGNk',
    'sC5jUFVVvaaKAA+AOAvEYIyedpHHCAIOAfEiIwT4xbjtow6Dvb39MnsEuAPEi0AMRkGf9kM+EPAJiJf5IMAhxpzl',
    'jxgiIyPLIhHgBhDfAjEAR/8s7hLtTXwAAAAASUVORK5CYII=',
  ],
  'rgba8-up': [
    'iVBORw0KGgoAAAANSUhEUgAAAAcAAAAFCAYAAACJmvbYAAAACXBIWXMAAAAAAAAAAQCEeRdzAAAAVUlEQVR4nGNk',
    'sC5jUFVVvaaKAA+AOAvEYIqOjubJAILS0lLWJiDo7++/MgcIVq5cWQiS/AKVfAqV1IFKPgRJHoJKSkMlP0El5UGS',
    'dlDJ81BJPqikMQCFBT4c+HKG+wAAAABJRU5ErkJggg==',
  ],
  'rgba8-avg': [
    'iVBORw0KGgoAAAANSUhEUgAAAAcAAAAFCAYAAACJmvbYAAAACXBIWXMAAAAAAAAAAQCEeRdzAAAAjUlEQVR4nGNk',
    'sC5jUFVVvaaKAA+AOAvEYI6unMbj6+t7NiTkSkpU1K1JiQ8Tm58/T09/l5e3jblz2ZFfISEh7VG3oiY9TExMTE9P',
    'b8nLeze/5MuXCczbrhQeuhUVFQUUb09Pfz4l713e/C8lJSXV1b8LmVMa588HSuSnP0+fAjQqDyheXP27ejdjY+Mx',
    'AIHQQiNN5V9+AAAAAElFTkSuQmCC',
  ],
  'rgba8-paeth': [
    'iVBORw0KGgoAAAANSUhEUgAAAAcAAAAFCAYAAACJmvbYAAAACXBIWXMAAAAAAAAAAQCEeRdzAAAAgElEQVR4nGNk',
    'sC5jUFVVvaaKAA+AOAvEYImOjuYxMjLKAOJDQLzIyKjfCAxWGv0CSX6xt8/IsLe3X27fZG/fb29/B8heBMT2IMlD',
    'Phk+PqU+Pp98fHyW+fj0+9ye4+Oz0udFHEjSLjIysiwysjTyXFNkZH9kZFTkizm3vq6MjAQABngyHjSzyHkAAAAA',
    'SUVORK5CYII=',
  ],
  'rgba8-mixed': [
    'iVBORw0KGgoAAAANSUhEUgAAAAcAAAAFCAYAAACJmvbYAAAACXBIWXMAAAAAAAAAAQCEeRdzAAAAfUlEQVR4nGNk',
    'sC5jUFVVvaaKAA+AOAvEYIyedpHHCAIOAfEiIwT4xbDtow7DV4PsZSb5q54Wr3upsumtBsNHnfRFQKGHDII+7Ydi',
    'Z1zmW/lEHqzIsWb7p94TzHY3RfwZGHKWP2I4CrRYLnLK+XKgtgvcbgyaKfNvNe39YQwAQQM2Ra3462sAAAAASUVO',
    'RK5CYII=',
  ],
  rgb8: [
    'iVBORw0KGgoAAAANSUhEUgAAAAcAAAAFCAIAAAAG+GGPAAAACXBIWXMAAAAAAAAAAQCEeRdzAAAASklEQVR4nGNk',
    'sC5TxQCM0dMuGmEAxm0fdewxAIOgT3vsjMsrn8h/Nch2rNnee4L5pog/Q87yR0cZrOUip5RvenuB200zZX7T3h8A',
    'BMYjYHK3UPkAAAAASUVORK5CYII=',
  ],
  gray8: [
    'iVBORw0KGgoAAAANSUhEUgAAAAcAAAAFCAAAAACs8akEAAAACXBIWXMAAAAAAAAAAQCEeRdzAAAAKklEQVR4nGNk',
    'UAUDxmgjMGDY9tWkeNNHAwbB2JVfHXtvMuQclSu/oNkEANXUDYEm9fLxAAAAAElFTkSuQmCC',
  ],
  graya8: [
    'iVBORw0KGgoAAAANSUhEUgAAAAcAAAAFCAQAAAAjkz5TAAAACXBIWXMAAAAAAAAAAQCEeRdzAAAAT0lEQVR4nGNk',
    'YFC9pgoCD1SzVFUZo3mMjIwOGS0yAoFfDNsYvi4zeVqssonh4yKDhwyCh2L5VgKFHD/12t1kYMhhOFomd75c4wKD',
    '5q0mYwCZPhtiTLH8uQAAAABJRU5ErkJggg==',
  ],
  rgba16: [
    'iVBORw0KGgoAAAANSUhEUgAAAAcAAAAFEAYAAADZCiqbAAAACXBIWXMAAAAAAAAAAQCEeRdzAAAAlElEQVR4nGNk',
    'SLXOKMtmyFPlBsFr3KpY4QMonQUXYYlmB0EediMwzIDSh6D0IjDZD+VB4Eog/sUO1fiF3R4IM4DQHgyXA3ETmNUP',
    'Ju9AxRdBaXuYxkPsPkBNPkBYCiY/gUkf9mVgsh+Ib7PPAbNXAvEL9jiYRjv2SDAsA5OlQHwOaCOI3Q8mo4D4BVDr',
    'LfavQK0gEQDntzfc2RILRQAAAABJRU5ErkJggg==',
  ],
  rgb16: [
    'iVBORw0KGgoAAAANSUhEUgAAAAcAAAAFEAIAAABWaL3MAAAACXBIWXMAAAAAAAAAAQCEeRdzAAAAW0lEQVR4nGNk',
    'SLXOKMtW5SYMWaLZQdAIK+yHs1YCMVSpPRBmgEkQbALifjgPBqFKfYAKfdhLgRgZ9rPfZp8DpFcC8QuY0kg4LGU/',
    'BzQ1EqgMwn8BVPwVqDiSHQCgQSYVw7FnOQAAAABJRU5ErkJggg==',
  ],
  gray16: [
    'iVBORw0KGgoAAAANSUhEUgAAAAcAAAAFEAAAAAD8YXVHAAAACXBIWXMAAAAAAAAAAQCEeRdzAAAAMklEQVR4nGNk',
    'SFXlRkCWaHYjJAjk2oNhP5gEcn3YS4HYh/02+0oQNxIIzwFlI9m/sgMAhO8M91w25CkAAAAASUVORK5CYII=',
  ],
  graya16: [
    'iVBORw0KGgoAAAANSUhEUgAAAAcAAAAFEAQAAABzA+IQAAAACXBIWXMAAAAAAAAAAQCEeRdzAAAAa0lEQVR4nGNk',
    'SGXIUOW+xq0Khw+AOAvMYolm52E3Ys8A4kNAvAiIYfAXO1DyC7s9UNKefTkQ27P3s98BkovAbKDkIXYfICxl/wQk',
    'l4HZt4F4JXscSNKOPZK9DIgj2c8BcT97FJC8xf4VSAIA8rMeuFb+Es0AAAAASUVORK5CYII=',
  ],
  palette8: [
    'iVBORw0KGgoAAAANSUhEUgAAAAcAAAAFCAMAAAC+RAbqAAADAFBMVEUNyAdQ5Z6TAjXWH8wZPGNcWfqfdpHikygl',
    'sL9ozVar6u3uB4QxJBt0QbK3Xkn6e+A9mHeAtQ7D0qUG7zwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAACEXzknAAAABnRSTlMAVar/VKlzxgm6AAAAK0lEQVR4nGNgYGbj5OEXYmDl4OYTZGBm',
    '4OIVEGZi5WDgF2JkYefiZYDKAwAY2AFGnibe7AAAAABJRU5ErkJggg==',
  ],
  palette4: [
    'iVBORw0KGgoAAAANSUhEUgAAAAcAAAAFBAMAAAB7tOvrAAAAMFBMVEUNyAdQ5Z6TAjXWH8wZPGNcWfqfdpHikygl',
    'sL9ozVar6u0AAAAAAAAAAAAAAAAAAADfcgOMAAAAA3RSTlMAVaoLuSc5AAAAIUlEQVR4nGNgzhQpYIhgzhRg8WKY',
    'FcvgviiCgcVrafQPAEG+BpECakAAAAAAAElFTkSuQmCC',
  ],
  palette2: [
    'iVBORw0KGgoAAAANSUhEUgAAAAcAAAAFAgMAAAD09B5LAAAADFBMVEUNyAdQ5Z6TAjUAAAByorg4AAAAAnRSTlMA',
    'VW2SaEMAAAAUSURBVHicY2BgYFz1jzH0PwOYAQAdVASoaOnFkQAAAABJRU5ErkJggg==',
  ],
  palette1: [
    'iVBORw0KGgoAAAANSUhEUgAAAAcAAAAFAQMAAACzVGSbAAAABlBMVEUNyAdQ5Z4FSaboAAAAAXRSTlMAQObYZgAA',
    'AA5JREFUeJxjCGFYxQDGAAuaAlE2QUokAAAAAElFTkSuQmCC',
  ],
  gray1: [
    'iVBORw0KGgoAAAANSUhEUgAAAAcAAAAFAQAAAACh4ct1AAAAAmJLR0QAAd2KE6QAAAAHdElNRQfqCwUNAylaQgub',
    'AAAAJXRFWHRkYXRlOmNyZWF0ZQAyMDI2LTExLTA1VDEzOjAzOjQxKzAwOjAwX35pjwAAACV0RVh0ZGF0ZTptb2Rp',
    'ZnkAMjAyNi0xMS0wNVQxMzowMzo0MSswMDowMC4j0TMAAAAodEVYdGRhdGU6dGltZXN0YW1wADIwMjYtMTEtMDVU',
    'MTM6MDM6NDErMDA6MDB5NvDsAAAADElEQVQI12MIYYBCAAg+AaVp/RdBAAAAAElFTkSuQmCC',
  ],
  gray2: [
    'iVBORw0KGgoAAAANSUhEUgAAAAcAAAAFAgAAAADmQbGlAAAAAmJLR0QAAzOEcogAAAAHdElNRQfqCwUNAylaQgub',
    'AAAAJXRFWHRkYXRlOmNyZWF0ZQAyMDI2LTExLTA1VDEzOjAzOjQxKzAwOjAwX35pjwAAACV0RVh0ZGF0ZTptb2Rp',
    'ZnkAMjAyNi0xMS0wNVQxMzowMzo0MSswMDowMC4j0TMAAAAodEVYdGRhdGU6dGltZXN0YW1wADIwMjYtMTEtMDVU',
    'MTM6MDM6NDErMDA6MDB5NvDsAAAAEUlEQVQI12OQlmDYuIEBRgIAGT8DXGBdQ+kAAAAASUVORK5CYII=',
  ],
  gray4: [
    'iVBORw0KGgoAAAANSUhEUgAAAAcAAAAFBAAAAABpAUQFAAAAAmJLR0QADzoyPqMAAAAHdElNRQfqCwUNAyrDS1oh',
    'AAAAJXRFWHRkYXRlOmNyZWF0ZQAyMDI2LTExLTA1VDEzOjAzOjQyKzAwOjAwbpZzEgAAACV0RVh0ZGF0ZTptb2Rp',
    'ZnkAMjAyNi0xMS0wNVQxMzowMzo0MiswMDowMB/Ly64AAAAodEVYdGRhdGU6dGltZXN0YW1wADIwMjYtMTEtMDVU',
    'MTM6MDM6NDIrMDA6MDBI3upxAAAAIUlEQVQI12NgVHZNYFB2TW9gcE3vXMCQ3rn6AEPn6rMPAFVuCSruFp0lAAAA',
    'AElFTkSuQmCC',
  ],
  'adam7-rgba8': [
    'iVBORw0KGgoAAAANSUhEUgAAAA0AAAAJCAYAAAGefZb8AAAAIGNIUk0AAHomAACAhAAA+gAAAIDoAAB1MAAA6mAA',
    'ADqYAAAXcJy6UTwAAAAGYktHRAD/AP8A/6C9p5MAAAAldEVYdGRhdGU6Y3JlYXRlADIwMjYtMTEtMDVUMTM6MDM6',
    'NDIrMDA6MDBulnMSAAAAJXRFWHRkYXRlOm1vZGlmeQAyMDI2LTExLTA1VDEzOjAzOjQyKzAwOjAwH8vLrgAAACh0',
    'RVh0ZGF0ZTp0aW1lc3RhbXAAMjAyNi0xMS0wNVQxMzowMzo0MiswMDowMEje6nEAAAFYSURBVBjTncvPK4RBGMDx',
    '53132oNFctAmvb1EvYcVjT28pRyXNA72JpSLiKm9KclF7Zujw/pRLoOi9kBJU7tFWn/ADia2UKh9ysZbtAdRcqCk',
    '1sXn+u1rQPcMOI4DZqFQgHA4DEYqXwWO40AgdzsPdXVLAHznHlQoBtFEGtbOayHQnzx+z1yW6wMbR9dgDaXyC4ev',
    'Xdg8smq8tE9uRb+BfI5ANJEu7j850Dm9fbf70AqRic2bdNEGo2V0DRAxg4i9iJhExDlEHETEPWgbW79IpIt2ptwx',
    'FeiZPRhYPPlYPavpM5VSihBCXNd1OedcCCG01vrPYCyrUAwrMMbFVUNjBcbwymk1/ZKjlG7SH2+U0ilaAZFSStNU',
    'rKmJASGEWJZlua7rMsZyjHHOPMYEY4yxRwgGg9q2fduUUkqllCqVSr+meDwOnHPueZ4nhBDZbBa01tr3ff9f0ye9',
    'Wc8SeFADwwAAAABJRU5ErkJggg==',
  ],
  'adam7-rgba16': [
    'iVBORw0KGgoAAAANSUhEUgAAAA0AAAAJEAYAAAHO7Uq/AAAAIGNIUk0AAHomAACAhAAA+gAAAIDoAAB1MAAA6mAA',
    'ADqYAAAXcJy6UTwAAAAGYktHRP///////wlY99wAAAAldEVYdGRhdGU6Y3JlYXRlADIwMjYtMTEtMDVUMTM6MDM6',
    'NDIrMDA6MDBulnMSAAAAJXRFWHRkYXRlOm1vZGlmeQAyMDI2LTExLTA1VDEzOjAzOjQyKzAwOjAwH8vLrgAAACh0',
    'RVh0ZGF0ZTp0aW1lc3RhbXAAMjAyNi0xMS0wNVQxMzowMzo0MiswMDowMEje6nEAAAHlSURBVCjPvdFPSBRxFAfw',
    't8O0RE/ecdiGH8uWRkt4iGUPP+ieIL9LQ4eFCDooRQ5t6LQgRqCoUQRLYrXUoWWpjIVVKVpqiwhvUeSai6xghZJT',
    'DqbURTCCDvN2+g91ic/he3h8efBeCDr3Hct0wYl4Kp6KpyCl1WVd1iXIiIzIiAQJoxenR7ddgauPVjZWE+vwCZqe',
    'tj0fmIaXzo6JFm837AG7f2xw6Sycr5Zwcv9dKCfn0wvFN7CU2zK7lRAI2vuGzjzp/zz4emx78WApO9k9W5p7P9+8',
    'oNeE7wZzRIfoEI4IBkke1IUjHJEUUO75mGnthdPJc+kLxezyyJ3rHwrxm3B7772u+7ceLj4ef7byomUGaq2LR98W',
    '3r3yihvLm7EvAKGd2cMjuUuQcw3XcI0Hhp9tnEOcfZwHOCeM0K6TR3quZeZ6242/o1XJpzPJbJZnNfbPBf1bwf2p',
    'EKUoueRSniyyyCX3x4JJJulkBgWTTDLJ5jTJNHyhQ/bl9Ex306kEfm+Ks4CJ39rkPP6H+a/0Mvk01LCKCgUKVAio',
    'syiTTKFChVOoUKGNNiocRoUK8zxRqHAVAcMYxjDWMIYxXMMYao1FjVN45JFHEBw9yhqnscgiiyB4wjBrPKNCFaoQ',
    'BE9ZY/9t0Vef1xkQMVzF8wAAAABJRU5ErkJggg==',
  ],
  'adam7-tiny': [
    'iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAYAAAHqc1aMAAAAIGNIUk0AAHomAACAhAAA+gAAAIDoAAB1MAAA6mAA',
    'ADqYAAAXcJy6UTwAAAAGYktHRAD/AP8A/6C9p5MAAAAldEVYdGRhdGU6Y3JlYXRlADIwMjYtMTEtMDVUMTM6MDM6',
    'NDIrMDA6MDBulnMSAAAAJXRFWHRkYXRlOm1vZGlmeQAyMDI2LTExLTA1VDEzOjAzOjQyKzAwOjAwH8vLrgAAACh0',
    'RVh0ZGF0ZTp0aW1lc3RhbXAAMjAyNi0xMS0wNVQxMzowMzo0MiswMDowMEje6nEAAAAlSURBVAjXY2CwLmNg8Go9',
    '8JtBNWH2NYboaRd5ek8w2+3/ZcoAAIaMCoSQAlo6AAAAAElFTkSuQmCC',
  ],
  'adam7-gray1': [
    'iVBORw0KGgoAAAANSUhEUgAAAAsAAAAGAQAAAAFKTmnDAAAAAmJLR0QAAd2KE6QAAAAHdElNRQfqCwUNAyrDS1oh',
    'AAAAJXRFWHRkYXRlOmNyZWF0ZQAyMDI2LTExLTA1VDEzOjAzOjQyKzAwOjAwbpZzEgAAACV0RVh0ZGF0ZTptb2Rp',
    'ZnkAMjAyNi0xMS0wNVQxMzowMzo0MiswMDowMB/Ly64AAAAodEVYdGRhdGU6dGltZXN0YW1wADIwMjYtMTEtMDVU',
    'MTM6MDM6NDIrMDA6MDBI3upxAAAAEUlEQVQI12NgQAI/wDDUAYIAKvYEqCgy+uEAAAAASUVORK5CYII=',
  ],
  'rgb8-trns': [
    'iVBORw0KGgoAAAANSUhEUgAAAAcAAAAFCAIAAAAG+GGPAAAACXBIWXMAAAAAAAAAAQCEeRdzAAAABnRSTlMAvwD6',
    'ADUS0apxAAAASklEQVR4nGNksC5TxQCM0dMuGmEAxm0fdewxAIOgT3vsjMsrn8h/Nch2rNnee4L5pog/Q87yR0cZ',
    'rOUip5RvenuB200zZX7T3h8ABMYjYHK3UPkAAAAASUVORK5CYII=',
  ],
  'rgb16-trns': [
    'iVBORw0KGgoAAAANSUhEUgAAAAcAAAAFEAIAAABWaL3MAAAACXBIWXMAAAAAAAAAAQCEeRdzAAAABnRSTlO/gvqF',
    'NYgBa6PPAAAAW0lEQVR4nGNkSLXOKMtW5SYMWaLZQdAIK+yHs1YCMVSpPRBmgEkQbALifjgPBqFKfYAKfdhLgRgZ',
    '9rPfZp8DpFcC8QuY0kg4LGU/BzQ1EqgMwn8BVPwVqDiSHQCgQSYVw7FnOQAAAABJRU5ErkJggg==',
  ],
  'gray8-trns': [
    'iVBORw0KGgoAAAANSUhEUgAAAAcAAAAFCAAAAACs8akEAAAACXBIWXMAAAAAAAAAAQCEeRdzAAAAAnRSTlMAvy1N',
    'YyUAAAAqSURBVHicY2RQBQPGaCMwYNj21aR400cDBsHYlV8de28y5ByVK7+g2QQA1dQNgSb18vEAAAAASUVORK5C',
    'YII=',
  ],
  'rgba8-split': [
    'iVBORw0KGgoAAAANSUhEUgAAAAcAAAAFCAYAAACJmvbYAAAACXBIWXMAAAAAAAAAAQCEeRdzAAAAKUlEQVR4nGNk',
    'sC5jUFVVvaaKAA+AOAvEYIyedpHHCAIOAfEiIwT4xbDtow7DV1WcOT8AAAApSURBVIPsZSb5q54Wr3upsumtBsNH',
    'nfRFQKGHDII+7YdiZ1zmW/lEHqzIsWb7xHMzdAAAACtJREFUp94TzHY3RfwZGHKWP2I4CrRYLnLK+XKgtgvcbgya',
    'KfNvNe39YQwAQQM2ReEBuLsAAAAASUVORK5CYII=',
  ],
}

describe('the box of what a picture shows', () => {
  /** A `width` × `height` picture showing the pixels `shown` names, at alpha 1 of 255. */
  function showing(width: number, height: number, shown: readonly [number, number][]) {
    const pixels = new Uint8ClampedArray(width * height * 4)
    for (const [x, y] of shown) pixels[(y * width + x) * 4 + 3] = 1
    return { width, height, pixels }
  }

  it('is the box of every pixel whose alpha is past 0, in whole pixels', () => {
    const picture = showing(8, 6, [
      [2, 1],
      [5, 4],
      [1, 3],
    ])

    expect(shownBox(picture)).toEqual({ x: 1, y: 1, width: 5, height: 4 })
  })

  it('is nothing for a picture showing nothing', () => {
    expect(shownBox(showing(4, 4, []))).toBeNull()
  })
})
