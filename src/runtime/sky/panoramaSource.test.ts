import { afterEach, describe, expect, it, vi } from 'vitest'
import { exrFromPicture, pictureFromExr } from '@shared/domain/openExr'
import { toSrgb } from '@shared/domain/color'
import { decodeRgbe, encodeRgbe } from '@shared/domain/rgbe'
import { encodeBytes, reduceLinear } from './grading'
import { openPicture, paintedPanorama } from './panoramaSource'

const WIDTH = 64
const HEIGHT = 40
/** Past white and between, every few steps a different value, so a misplaced row shows. */
const PIXELS = Float32Array.from({ length: WIDTH * HEIGHT * 4 }, (_, at) =>
  at % 4 === 3 ? 1 : ((at * 37) % 101) / 10,
)

// A viewer asks for 2048 of an 8K picture of range: decoded whole first, it held 512 MB of floats.
describe('a picture of range opened for a viewer', () => {
  it('is reduced as a Radiance file decodes, to the values of a reduction after the fact', async () => {
    const file = encodeRgbe(PIXELS, WIDTH, HEIGHT)
    expect(await openPicture('Sky/dusk.hdr', file, 24)).toEqual(reduceLinear(decodeRgbe(file), 24))
  })

  it('is reduced as an OpenEXR file decodes, block after block', async () => {
    const file = exrFromPicture(WIDTH, HEIGHT, PIXELS)
    expect(await openPicture('Sky/dusk.exr', file, 24)).toMatchObject(
      reduceLinear(pictureFromExr(file), 24),
    )
  })

  it('is a picture painted unsaved hung as painted: reduced as a file is, and opaque', () => {
    const clear = Float32Array.from(PIXELS, (value, at) => (at % 4 === 3 ? 0.5 : value))
    const { image } = paintedPanorama({ width: WIDTH, height: HEIGHT, pixels: clear }, 24)
    const opaque = Float32Array.from(PIXELS)

    expect(image).toEqual(reduceLinear({ width: WIDTH, height: HEIGHT, pixels: opaque }, 24))
    const small = paintedPanorama({ width: 1, height: 1, pixels: Float32Array.of(5, 4, 3, 0) }, 24)
    expect([...small.image.pixels]).toEqual([5, 4, 3, 1])
  })

  it('is decoded whole for an export, which asks for no width', async () => {
    const file = exrFromPicture(WIDTH, HEIGHT, PIXELS)
    expect(await openPicture('Sky/dusk.exr', file)).toMatchObject({ width: WIDTH, height: HEIGHT })
    expect(await openPicture('Sky/dusk.exr', file, WIDTH)).toMatchObject({ width: WIDTH })
  })
})

/** A decoded picture: its bytes, as the stubbed canvas below copies them. */
type FakeBitmap = { width: number; height: number; pixels: Uint8ClampedArray; close(): void }

/**
 * The browser's decoding and canvas, reduced to what a band read back needs: a node test has
 * neither, and a canvas copying rows 1:1 is all `decodedPicture` asks of one.
 */
function stubDecoding(picture: FakeBitmap) {
  vi.stubGlobal('createImageBitmap', async () => picture)
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      constructor(
        readonly width: number,
        readonly height: number,
      ) {}
      getContext() {
        const { width } = this
        const held = new Uint8ClampedArray(this.width * this.height * 4)
        return {
          canvas: this,
          globalCompositeOperation: 'source-over',
          drawImage(from: FakeBitmap, x: number, y: number, across: number, down: number) {
            for (let row = 0; row < down; row++) {
              const start = ((y + row) * from.width + x) * 4
              held.set(from.pixels.subarray(start, start + across * 4), row * width * 4)
            }
          },
          getImageData: (_x: number, y: number, _across: number, down: number) => ({
            data: held.slice(y * width * 4, (y + down) * width * 4),
          }),
        }
      }
    },
  )
}

describe('an 8-bit picture opened for a viewer', () => {
  afterEach(() => vi.unstubAllGlobals())

  // Black, a white pixel every fourth column: four columns to a cell keep a quarter of white.
  const width = 16
  const height = 150
  const pixels = Uint8ClampedArray.from({ length: width * height * 4 }, (_, at) =>
    at % 4 === 3 || (at >> 2) % 4 === 0 ? 255 : 0,
  )

  it('is reduced in linear light, a band of rows after the other, and kept as bytes', async () => {
    stubDecoding({ width, height, pixels, close: () => undefined })
    const opened = await openPicture('Sky/noon.png', new Uint8Array(), 4)
    const reduced = reduceLinear({ width, height, pixels }, 4)
    expect(opened).toEqual({ ...reduced, pixels: encodeBytes(reduced.pixels) })
    // A quarter of white's light; averaged as sRGB bytes, it would be byte 64: 0.05 of it.
    const quarter = Math.round(toSrgb(0.25) * 255)
    expect(opened.pixels[0]).toBe(quarter)
    expect(opened.pixels.at(-4)).toBe(quarter)
  })
})
