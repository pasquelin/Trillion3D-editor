import { describe, expect, it } from 'vitest'
import { NEUTRAL_ADJUSTMENTS, type AdjustmentStack } from '@shared/domain/adjustments'
import { linearToSrgb, srgbToLinear } from '#engine/packages/math/src/color/color.ts'
import {
  encodeBytes,
  gradeForDisplay,
  gradeLinear,
  reduceLinear,
  samePixels,
  sameColours,
  turnOf,
  type GradeScratch,
} from './grading'

const stack = (patch: Partial<AdjustmentStack>): AdjustmentStack => ({
  ...NEUTRAL_ADJUSTMENTS,
  ...patch,
})

/** One linear pixel through the float path. */
function graded(pixel: [number, number, number], patch: Partial<AdjustmentStack>): Float32Array {
  const image = { width: 1, height: 1, pixels: new Float32Array([...pixel, 1]) }
  return gradeLinear(image, stack(patch))
}

const byteFor = (linear: number) => Math.round(linearToSrgb(Math.min(1, Math.max(0, linear))) * 255)

const close = (value: number, expected: number) => expect(value).toBeCloseTo(expected, 5)

describe('the grading, against the shader it ports', () => {
  it('doubles the light for every stop up, halves it for every stop down', () => {
    close(graded([0.18, 0.18, 0.18], { exposure: 1 })[0], 0.36)
    close(graded([0.18, 0.18, 0.18], { exposure: -2 })[0], 0.045)
  })

  it('warms by a quarter of the swing, cools the blue by as much', () => {
    const warm = graded([0.5, 0.5, 0.5], { temperature: 1 })
    close(warm[0], 0.5 * 1.25)
    close(warm[1], 0.5)
    close(warm[2], 0.5 * 0.75)
  })

  it('tints the green by fifteen percent of the swing', () => {
    close(graded([0.5, 0.5, 0.5], { tint: 1 })[1], 0.5 * 0.85)
    close(graded([0.5, 0.5, 0.5], { tint: -1 })[1], 0.5 * 1.15)
  })

  it('leaves the pivot where it is under any contrast', () => {
    close(graded([0.18, 0.18, 0.18], { contrast: 1.7 })[0], 0.18)
    close(graded([0.5, 0.5, 0.5], { contrast: 2 })[0], (0.5 - 0.18) * 2 + 0.18)
  })

  it('floors what contrast pushes below black: a negative channel is anti-light', () => {
    expect(graded([0, 0, 0], { contrast: 2 })[0]).toBe(0)
  })

  it('takes colour out towards the luma, in these weights', () => {
    const grey = graded([1, 0, 0], { saturation: 0 })
    close(grey[0], 0.2126)
    close(grey[1], 0.2126)
    close(grey[2], 0.2126)
    close(graded([0, 1, 0], { saturation: 0 })[0], 0.7152)
    close(graded([0, 0, 1], { saturation: 0 })[0], 0.0722)
  })

  it('applies them in the order of the shader: gain, then contrast, then saturation', () => {
    const [r, g, b] = graded([0.4, 0.2, 0.1], { exposure: 1, contrast: 1.5, saturation: 0.5 })
    const red = (0.8 - 0.18) * 1.5 + 0.18
    const green = (0.4 - 0.18) * 1.5 + 0.18
    const blue = (0.2 - 0.18) * 1.5 + 0.18
    const luma = red * 0.2126 + green * 0.7152 + blue * 0.0722
    close(r, luma + (red - luma) * 0.5)
    close(g, luma + (green - luma) * 0.5)
    close(b, luma + (blue - luma) * 0.5)
  })

  it('keeps range past white in the linear path, where a file of range wants it', () => {
    close(graded([1, 1, 1], { exposure: 2 })[0], 4)
  })
})

describe('the bytes a canvas shows', () => {
  const pixels = () => {
    const bytes = new Uint8ClampedArray(256 * 4)
    for (let byte = 0; byte < 256; byte++) {
      bytes.set([byte, 255 - byte, (byte * 7) % 256, 255], byte * 4)
    }
    return bytes
  }

  it('cost nothing under a neutral stack: the same array comes back', () => {
    const image = { width: 256, height: 1, pixels: pixels() }
    expect(gradeForDisplay(image, NEUTRAL_ADJUSTMENTS)).toBe(image.pixels)
    expect(gradeForDisplay(image, stack({ rotationY: 2 }))).toBe(image.pixels)
  })

  /** The tables are a shortcut, not another grade: the two paths land on the same bytes. */
  it('agree with the long way, to within one byte', () => {
    const image = { width: 256, height: 1, pixels: pixels() }
    const cases: Partial<AdjustmentStack>[] = [
      { exposure: 1.3 },
      { contrast: 1.4, temperature: -0.6 },
      { saturation: 0.3, tint: 0.5 },
      { exposure: -1, contrast: 0.7, saturation: 1.6, temperature: 0.4, tint: -0.4 },
    ]
    for (const patch of cases) {
      const fast = gradeForDisplay(image, stack(patch))
      const long = encodeBytes(gradeLinear(image, stack(patch)))
      for (let at = 0; at < fast.length; at++) {
        expect(Math.abs(fast[at] - long[at])).toBeLessThanOrEqual(1)
      }
    }
  })

  it('come out at the byte the transfer curve gives', () => {
    const image = { width: 1, height: 1, pixels: new Uint8ClampedArray([128, 128, 128, 255]) }
    const out = gradeForDisplay(image, stack({ exposure: 1 }))
    const expected = byteFor(srgbToLinear(128 / 255) * 2)
    expect(Math.abs(out[0] - expected)).toBeLessThanOrEqual(1)
    expect(out[3]).toBe(255)
  })

  it('stop at white rather than wrapping', () => {
    const image = { width: 1, height: 1, pixels: new Uint8ClampedArray([255, 255, 255, 255]) }
    expect(gradeForDisplay(image, stack({ exposure: 3 }))[0]).toBe(255)
  })

  it('come from a picture of range straight, on the long way’s bytes, keeping none of its range', () => {
    // Past white, below black and between, every few steps a different value.
    const pixels = Float32Array.from({ length: 64 * 4 }, (_, at) =>
      at % 4 === 3 ? 1 : ((at * 37) % 101) / 25 - 0.5,
    )
    const image = { width: 64, height: 1, pixels }
    const cases: Partial<AdjustmentStack>[] = [
      {},
      { exposure: 1.3, contrast: 1.4, saturation: 1.6, temperature: 0.4, tint: -0.4 },
      { saturation: 0 },
    ]
    for (const patch of cases) {
      const scratch: GradeScratch = { linear: new Float32Array(4) }
      const fast = gradeForDisplay(image, stack(patch), scratch)
      expect([...fast]).toEqual([...encodeBytes(gradeLinear(image, stack(patch)))])
      expect(scratch.linear).toBeUndefined()
    }
  })

  it('come back to the same byte from sRGB to linear and back', () => {
    const image = { width: 256, height: 1, pixels: pixels() }
    const back = encodeBytes(gradeLinear(image, NEUTRAL_ADJUSTMENTS))
    for (let at = 0; at < back.length; at++) expect(back[at]).toBe(image.pixels[at])
  })
})

describe('the blur', () => {
  /** A black panorama with one bright column at the left edge. */
  const seam = (width: number, height: number) => {
    const pixels = new Float32Array(width * height * 4)
    for (let y = 0; y < height; y++) pixels.fill(1, (y * width + 0) * 4, (y * width + 0) * 4 + 3)
    return { width, height, pixels }
  }

  it('wraps the horizontal seam: the far edge receives what the near edge holds', () => {
    const image = seam(64, 32)
    const out = gradeLinear(image, stack({ blur: 0.5 }))
    const left = out[(16 * 64 + 1) * 4]
    const right = out[(16 * 64 + 63) * 4]
    expect(right).toBeGreaterThan(0)
    expect(Math.abs(left - right)).toBeLessThan(left * 0.1)
  })

  it('wraps on a wide blur too, through the reduced copy', () => {
    const image = seam(256, 128)
    const out = gradeLinear(image, stack({ blur: 1 }))
    const left = out[(64 * 256 + 2) * 4]
    const right = out[(64 * 256 + 253) * 4]
    expect(right).toBeGreaterThan(0)
    expect(Math.abs(left - right)).toBeLessThan(left * 0.15)
  })

  it('keeps the light: a soft picture is as bright as a sharp one', () => {
    const image = seam(64, 32)
    const out = gradeLinear(image, stack({ blur: 0.5 }))
    let sum = 0
    for (let at = 0; at < out.length; at += 4) sum += out[at]
    expect(sum).toBeCloseTo(32, 0)
  })

  it('does not fold the top of the picture into the bottom', () => {
    const width = 64
    const height = 32
    const pixels = new Float32Array(width * height * 4)
    pixels.fill(1, 0, width * 4)
    const out = gradeLinear({ width, height, pixels }, stack({ blur: 0.5 }))
    expect(out[(height - 1) * width * 4]).toBe(0)
    expect(out[0]).toBeGreaterThan(0)
  })

  // On screen a wide blur grades into its reduced copy, never a picture of range at full size: the
  // same sums, boxes and enlargement, each value stored as the long way stores it.
  it('shows a wide blur on the very bytes of the long way, keeping no picture of range', () => {
    const width = 512
    const height = 256
    const sources = [
      Uint8ClampedArray.from(
        { length: width * height * 4 },
        (_, at) => (at * 97 + (at >> 11)) % 256,
      ),
      Float32Array.from({ length: width * height * 4 }, (_, at) => ((at * 37) % 101) / 25 - 0.5),
    ]
    const cases: Partial<AdjustmentStack>[] = [
      { blur: 0.4 },
      { blur: 1, exposure: 0.7, contrast: 1.3, saturation: 1.4, temperature: 0.3, tint: -0.2 },
    ]
    for (const pixels of sources) {
      for (const patch of cases) {
        const image = { width, height, pixels }
        const scratch: GradeScratch = { linear: new Float32Array(4) }
        const shown = gradeForDisplay(image, stack(patch), scratch)
        const long = encodeBytes(gradeLinear(image, stack(patch)))
        let differing = 0
        for (let at = 0; at < long.length; at++) if (shown[at] !== long[at]) differing++
        expect(differing).toBe(0)
        expect(scratch.linear).toBeUndefined()
      }
    }
  })

  it('reaches the canvas through the long way', () => {
    const image = { width: 2, height: 1, pixels: new Uint8ClampedArray(8).fill(128) }
    const out = gradeForDisplay(image, stack({ blur: 1 }))
    expect(out).not.toBe(image.pixels)
    expect(out.length).toBe(8)
  })
})

describe('reducing a panorama', () => {
  it('averages in linear light, so a bright pixel keeps its energy', () => {
    const bytes = new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255])
    const small = reduceLinear({ width: 2, height: 1, pixels: bytes }, 1)
    close(small.pixels[0], 0.5)
    expect(small.height).toBe(1)
    expect(small.pixels[3]).toBe(1)
  })

  // Bytes are read linear in the loop that adds them: the same sums as from a row made linear first.
  it('reduces bytes exactly as it reduces their linear light', () => {
    const width = 37
    const height = 23
    const bytes = Uint8ClampedArray.from({ length: width * height * 4 }, (_, at) => (at * 53) % 256)
    const linear = Float32Array.from(bytes, byte => srgbToLinear(byte / 255))
    expect(reduceLinear({ width, height, pixels: bytes }, 9)).toEqual(
      reduceLinear({ width, height, pixels: linear }, 9),
    )
  })

  /** Asked for more than it holds, half the pixels would have nothing to average: black stripes. */
  it('never enlarges', () => {
    const small = reduceLinear({ width: 2, height: 1, pixels: new Float32Array(8).fill(0.5) }, 512)
    expect(small.width).toBe(2)
    expect(small.pixels[4]).toBeCloseTo(0.5, 5)
  })

  it('keeps the proportions of the picture', () => {
    const small = reduceLinear({ width: 8, height: 4, pixels: new Float32Array(8 * 4 * 4) }, 4)
    expect(small.width).toBe(4)
    expect(small.height).toBe(2)
  })
})

describe('what a stack changes', () => {
  it('turns the horizon by a share of the row', () => {
    expect(turnOf(stack({ rotationY: Math.PI }))).toBe(0.5)
    expect(turnOf(stack({ rotationY: Math.PI * 2 }))).toBe(1)
    expect(turnOf(stack({ rotationY: -Math.PI }))).toBe(-0.5)
  })

  it('has no pixel to redo for a turn alone', () => {
    expect(samePixels(stack({ rotationY: 1 }), NEUTRAL_ADJUSTMENTS)).toBe(true)
    expect(samePixels(stack({ exposure: 1 }), NEUTRAL_ADJUSTMENTS)).toBe(false)
    expect(samePixels(stack({ blur: 0.2 }), NEUTRAL_ADJUSTMENTS)).toBe(false)
  })

  it('lights the same under a blur: the blur softens the picture, not what it lights', () => {
    expect(sameColours(stack({ blur: 0.2 }), NEUTRAL_ADJUSTMENTS)).toBe(true)
    expect(sameColours(stack({ tint: 0.2 }), NEUTRAL_ADJUSTMENTS)).toBe(false)
  })
})
