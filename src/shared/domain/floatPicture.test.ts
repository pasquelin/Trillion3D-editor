import { describe, expect, it } from 'vitest'
import {
  decodeFloatPicture,
  encodeFloatPicture,
  floatFormatOf,
  floatHeaderOf,
  isFloatFile,
  type FloatPicture,
  type PixelDepth,
} from './floatPicture'
import { exrHeaderOf, pictureFromExr, type ExrLayout } from './openExr'
import { encodeRgbe } from './rgbe'

/** A 3 × 2 picture far past one, its rows unlike so a flip cannot hide itself. */
const SKY = new Float32Array([
  ...[24000, 1200, 30, 1, 2.5, 1.25, 0.5, 1, 0.01, 0.02, 0.04, 1],
  ...[0, 0, 0, 1, 1, 1, 1, 1, 9.75, 3.5, 0.125, 1],
])

/** `SKY`, or `pixels`, of `depth` — a copy each time: a save's pixels are its writer's. */
const sky = (depth: PixelDepth, pixels = SKY, exr?: ExrLayout): FloatPicture => ({
  width: 3,
  height: 2,
  pixels: Float32Array.from(pixels),
  depth,
  ...(exr ? { exr } : {}),
})

/** Each colour of premultiplied RGBA taken back out of its alpha, as the engine reads light. */
const straight = (pixels: Float32Array): Float32Array<ArrayBuffer> =>
  Float32Array.from(pixels, (value, at) => {
    const alpha = pixels[at - (at % 4) + 3]
    return at % 4 === 3 || alpha === 1 ? value : alpha > 0 ? value / alpha : 0
  })

describe('a float picture', () => {
  it('is known by what its file opens on, and saved as its extension says', () => {
    expect(isFloatFile(encodeRgbe(SKY, 3, 2))).toBe(true)
    expect(isFloatFile(encodeFloatPicture('exr', sky('float')).bytes)).toBe(true)
    expect(isFloatFile(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe(false)
    expect(floatFormatOf('.hdr')).toBe('rgbe')
    expect(floatFormatOf('.exr')).toBe('exr')
    expect(floatFormatOf('.png')).toBeNull()
  })

  it('reads its size and depth off the header: a .hdr is full floats, its range past a half', () => {
    expect(floatHeaderOf(encodeRgbe(SKY, 3, 2))).toEqual({ width: 3, height: 2, depth: 'float' })
    const half = encodeFloatPicture('exr', sky('half')).bytes
    expect(floatHeaderOf(half)).toMatchObject({ width: 3, height: 2, depth: 'half' })
  })

  it('is held in full floats when one channel it reads is, an alpha of floats over halves', () => {
    const { exr } = floatHeaderOf(encodeFloatPicture('exr', sky('half')).bytes)
    const alpha: ExrLayout['channels'][number] = { name: 'A', type: 'float', from: 3 }
    const mixed = exr && { ...exr, channels: [alpha, ...exr.channels] }

    const file = encodeFloatPicture('exr', sky('half', SKY, mixed)).bytes

    expect(floatHeaderOf(file)).toMatchObject({ depth: 'float', exr: mixed })
  })

  it('comes back from its .hdr as it was read, to the very values', () => {
    const file = encodeRgbe(SKY, 3, 2)
    const read = decodeFloatPicture(file)
    const again = decodeFloatPicture(
      encodeFloatPicture('rgbe', { ...read, ...floatHeaderOf(file) }).bytes,
    )

    expect([...again.pixels]).toEqual([...read.pixels])
    expect(again.pixels[0]).toBeGreaterThan(20000)
  })

  // OpenEXR stores colours multiplied by their alpha: read so, written so, never twice.
  it('comes back from its .exr in the depth it was read in, its alpha premultiplied as stored', () => {
    const clear = Float32Array.from(SKY, (value, at) => (at === 7 ? 0.5 : value))
    const depths: PixelDepth[] = ['half', 'float']
    for (const depth of depths) {
      const file = encodeFloatPicture('exr', sky(depth, clear)).bytes
      const header = floatHeaderOf(file)
      const read = decodeFloatPicture(file)
      // The engine reads light back straight; the save multiplies it again, once.
      const again = decodeFloatPicture(
        encodeFloatPicture('exr', { ...read, pixels: straight(read.pixels), ...header }).bytes,
      )

      expect(header.depth).toBe(depth)
      expect([...read.pixels.subarray(4, 8)]).toEqual([1.25, 0.625, 0.25, 0.5])
      expect([...again.pixels]).toEqual([...read.pixels])
    }
  })

  it('takes a file another writer premultiplied as its colours are: half a white at half', () => {
    const half = Float32Array.of(0.5, 0.5, 0.5, 0.5)
    const file = encodeFloatPicture('exr', {
      width: 1,
      height: 1,
      pixels: Float32Array.of(1, 1, 1, 0.5),
      depth: 'half',
    }).bytes

    expect([...decodeFloatPicture(file).pixels]).toEqual([...half])
    expect([...pictureFromExr(file).pixels]).toEqual([0.5, 0.5, 0.5, 1])
  })

  it('writes no alpha for an opaque picture, and says it was', () => {
    const opaque = encodeFloatPicture('exr', sky('float'))
    expect(opaque.transparent).toBe(false)
    expect(exrHeaderOf(opaque.bytes).layout.channels.map(({ name }) => name)).toEqual([
      'B',
      'G',
      'R',
    ])
  })

  it('gains an alpha in a layout read without one once some pixel is not opaque, and says so', () => {
    const { exr } = floatHeaderOf(encodeFloatPicture('exr', sky('half')).bytes)
    const holed = Float32Array.from(SKY, (value, at) => (at === 3 ? 0 : value))

    const written = encodeFloatPicture('exr', sky('half', holed, exr))
    const radiance = encodeFloatPicture('rgbe', sky('float', holed))

    expect(written.transparent).toBe(true)
    expect(exrHeaderOf(written.bytes).layout.channels).toEqual([
      { name: 'A', type: 'half', from: 3 },
      ...(exr?.channels ?? []),
    ])
    expect(decodeFloatPicture(written.bytes).pixels.subarray(0, 4)).toEqual(
      Float32Array.of(0, 0, 0, 0),
    )
    expect(radiance.transparent).toBe(true)
  })
})
