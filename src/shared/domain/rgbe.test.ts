import { describe, expect, it } from 'vitest'
import { decodeRgbe, encodeRgbe, isRgbe } from './rgbe'

/**
 * What the four bytes of one pixel decode back to — the reader's half of the format, at the scale
 * three's `RGBELoader` reads them with (a mantissa over 255), as `decodeRgbe` does.
 */
function decoded(file: Uint8Array, at: number): [number, number, number] {
  const exponent = file[at + 3]
  if (exponent === 0) return [0, 0, 0]
  const scale = 2 ** (exponent - 128) / 255
  return [file[at] * scale, file[at + 1] * scale, file[at + 2] * scale]
}

const bodyAt = (file: Uint8Array): number => file.indexOf(0x0a, file.indexOf(0x59)) + 1

describe('a Radiance file', () => {
  it('opens on the two lines every reader looks for', () => {
    const header = new TextDecoder().decode(encodeRgbe(new Float32Array(4), 1, 1).subarray(0, 64))

    expect(header).toContain('#?RADIANCE')
    expect(header).toContain('FORMAT=32-bit_rle_rgbe')
    expect(header).toContain('-Y 1 +X 1')
  })

  it('is four bytes a pixel after its header, and nothing more', () => {
    const file = encodeRgbe(new Float32Array(4 * 6), 3, 2)

    expect(file.length - bodyAt(file)).toBe(3 * 2 * 4)
  })

  /** The whole point of the format: a value far past one survives. */
  it('carries a value no ordinary picture could hold', () => {
    const file = encodeRgbe(new Float32Array([12, 6, 3, 1]), 1, 1)

    const [red, green, blue] = decoded(file, bodyAt(file))
    expect(red).toBeCloseTo(12, 1)
    expect(green).toBeCloseTo(6, 1)
    expect(blue).toBeCloseTo(3, 1)
  })

  it('keeps the ratio between channels, which is what a colour is', () => {
    const file = encodeRgbe(new Float32Array([0.5, 0.25, 0.125, 1]), 1, 1)

    const [red, green, blue] = decoded(file, bodyAt(file))
    expect(green / red).toBeCloseTo(0.5, 2)
    expect(blue / red).toBeCloseTo(0.25, 2)
  })

  it('spells black as the four zeros the format reserves for it', () => {
    const file = encodeRgbe(new Float32Array([0, 0, 0, 1]), 1, 1)

    expect([...file.subarray(bodyAt(file))]).toEqual([0, 0, 0, 0])
  })

  it('writes black rather than a value that is not one', () => {
    const file = encodeRgbe(new Float32Array([NaN, NaN, NaN, 1]), 1, 1)

    expect([...file.subarray(bodyAt(file))]).toEqual([0, 0, 0, 0])
  })

  it('writes infinity as the brightest it holds, a NaN beside it as nothing', () => {
    const file = encodeRgbe(new Float32Array([Infinity, NaN, 3e38, 1, -Infinity, 2, 0, 1]), 2, 1)

    expect([...file.subarray(bodyAt(file))]).toEqual([255, 0, 255, 255, 0, 255, 0, 129])
    expect(decodeRgbe(file).pixels[0]).toBe(2 ** 127)
  })

  /** A sky written the other way up is the defect a viewer shows and no other test would. */
  it('writes the rows the way up the header says', () => {
    const file = encodeRgbe(new Float32Array([4, 4, 4, 1, 0, 0, 0, 1]), 1, 2)

    expect(decoded(file, bodyAt(file))[0]).toBeCloseTo(4, 1)
    expect(decoded(file, bodyAt(file) + 4)[0]).toBe(0)
  })
})

describe('reading a Radiance file back', () => {
  it('knows the file by what it opens on', () => {
    expect(isRgbe(encodeRgbe(new Float32Array(4), 1, 1))).toBe(true)
    expect(isRgbe(new TextEncoder().encode('#?RGBE\n'))).toBe(true)
    expect(isRgbe(new Uint8Array([0x89, 0x50]))).toBe(false)
  })

  it('reads back what it wrote, to the precision of the format', () => {
    const pixels = new Float32Array([12, 6, 3, 1, 0, 0, 0, 1, 0.5, 0.25, 0.125, 1, 1, 1, 1, 1])
    const back = decodeRgbe(encodeRgbe(pixels, 2, 2))

    expect(back.width).toBe(2)
    expect(back.height).toBe(2)
    for (let at = 0; at < pixels.length; at++) {
      expect(Math.abs(back.pixels[at] - pixels[at])).toBeLessThan(pixels[at] * 0.02 + 1e-6)
    }
  })

  /**
   * The image editor saves a sky it opened: every pixel it did not touch must come back as the
   * file held it, a sun far past one included — the writer is the reader's exact inverse.
   */
  it('writes what it read back to the very same values', () => {
    const header = new TextEncoder().encode('#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 1 +X 6\n')
    // A mantissa under 128 too, which a writer of its own never makes but files in the wild hold.
    const body = [255, 3, 0, 140, 128, 128, 128, 129, 7, 200, 90, 120, 60, 1, 255, 136, 0, 0, 0, 0]
    body.push(...[17, 254, 33, 150])
    const read = decodeRgbe(new Uint8Array([...header, ...body]))
    const again = decodeRgbe(encodeRgbe(read.pixels, read.width, read.height))

    expect([...again.pixels]).toEqual([...read.pixels])
    expect(read.pixels[21]).toBeGreaterThan(1000)
  })

  /** Most files in the wild run-length encode their scanlines; the two-byte code announces it. */
  it('reads a run-length encoded scanline', () => {
    const header = new TextEncoder().encode('#?RGBE\nFORMAT=32-bit_rle_rgbe\n\n-Y 1 +X 8\n')
    const line = [
      2,
      2,
      0,
      8,
      // red: a run of eight 128s; green: eight literals; blue and exponent: runs.
      128 + 8,
      128,
      8,
      0,
      32,
      64,
      96,
      128,
      160,
      192,
      224,
      128 + 8,
      0,
      128 + 8,
      129,
    ]
    const back = decodeRgbe(new Uint8Array([...header, ...line]))

    expect(back.width).toBe(8)
    expect(back.pixels[0]).toBeCloseTo((128 * 2) / 255, 5)
    expect(back.pixels[4 + 1]).toBeCloseTo((32 * 2) / 255, 5)
    expect(back.pixels[2]).toBe(0)
  })

  it('refuses a file cut short rather than reading garbage', () => {
    const file = encodeRgbe(new Float32Array(16), 2, 2)
    expect(() => decodeRgbe(file.slice(0, file.length - 3))).toThrow(/truncated/)
  })

  it('refuses a file that is not one', () => {
    expect(() => decodeRgbe(new Uint8Array([1, 2, 3]))).toThrow(/not a Radiance/)
  })
})
