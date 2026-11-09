import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { decodePng, type RgbaImage } from '@shared/domain/png'
import type { RasterSelection } from '@/engines/canvas/canvasSelection'
import { stubOffscreenCanvas } from '@/testing/offscreenCanvas-fixtures'
import { borderMaskPng, grownFrame, grownPng, grownSize, selectionMaskPng } from './aiEdits'

beforeEach(() => stubOffscreenCanvas())
afterEach(() => vi.unstubAllGlobals())

/** The masks are PNGs, encoded by the browser: read back here. */
const selectionMask = async (...args: Parameters<typeof selectionMaskPng>) =>
  decodePng(await selectionMaskPng(...args))

/** The grey of each pixel of a mask, row by row — and that every one is opaque. */
function greys(image: RgbaImage): number[][] {
  const rows: number[][] = []
  for (let y = 0; y < image.height; y += 1) {
    const row: number[] = []
    for (let x = 0; x < image.width; x += 1) {
      const at = (y * image.width + x) * 4
      const [red, green, blue, alpha] = image.pixels.subarray(at, at + 4)
      expect([green, blue, alpha]).toEqual([red, red, 255])
      row.push(red ?? -1)
    }
    rows.push(row)
  }
  return rows
}

describe('the mask of Regenerate', () => {
  it('is white where the selection takes the picture and black elsewhere', async () => {
    const mask = await selectionMask(
      { kind: 'rect', rect: { x: 1, y: 1, width: 2, height: 1 } },
      {
        width: 4,
        height: 3,
      },
    )
    expect({ width: mask.width, height: mask.height }).toEqual({ width: 4, height: 3 })
    expect(greys(mask)).toEqual([
      [0, 0, 0, 0],
      [0, 255, 255, 0],
      [0, 0, 0, 0],
    ])
  })

  // A feathered or anti-aliased edge is a pixel taken in part: the model blends there.
  it('keeps the greys of a feathered edge', async () => {
    const feathered: RasterSelection = {
      kind: 'raster',
      bounds: { x: 0, y: 0, width: 4, height: 1 },
      width: 4,
      height: 1,
      alpha: Uint8Array.from([0, 64, 191, 255]),
    }
    expect(greys(await selectionMask(feathered, { width: 4, height: 1 }))).toEqual([
      [0, 64, 191, 255],
    ])
  })

  // The largest picture, a pixel a cell: the selection's edge where it is, to the pixel.
  it('covers the largest picture, its edge on the very pixel', async () => {
    const size = { width: 2048, height: 1024 }
    const mask = await selectionMask(
      { kind: 'rect', rect: { x: 0, y: 0, width: 1024, height: 1024 } },
      size,
    )
    expect(mask.pixels.length).toBe(2048 * 1024 * 4)
    const grey = (x: number, y: number) => mask.pixels[(y * size.width + x) * 4]
    expect([grey(0, 0), grey(1023, 500), grey(1024, 500), grey(2047, 1023)]).toEqual([
      255, 255, 0, 0,
    ])
  })
})

describe('Extend', () => {
  const margins = { top: 1, right: 2, bottom: 0, left: 1 }

  it('grows the frame past every edge by its margins', () => {
    expect(grownSize({ width: 3, height: 2 }, margins)).toEqual({ width: 6, height: 3 })
    expect(grownFrame({ width: 3, height: 2 }, margins)).toEqual({
      x: -1,
      y: -1,
      width: 6,
      height: 3,
    })
  })

  it('masks the border it grew by, white, and keeps the picture it had, black', async () => {
    expect(greys(decodePng(await borderMaskPng({ width: 3, height: 2 }, margins)))).toEqual([
      [255, 255, 255, 255, 255, 255],
      [255, 0, 0, 0, 255, 255],
      [255, 0, 0, 0, 255, 255],
    ])
  })

  it('hands the picture laid in the grown frame, the border transparent', async () => {
    const red = [255, 0, 0, 255]
    const flat = { width: 1, height: 1, pixels: Uint8ClampedArray.from(red) }
    const grown = decodePng(await grownPng(flat, margins))

    expect({ width: grown.width, height: grown.height }).toEqual({ width: 4, height: 2 })
    const alpha = (x: number, y: number) => grown.pixels[(y * grown.width + x) * 4 + 3]
    expect([...grown.pixels.subarray((1 * 4 + 1) * 4, (1 * 4 + 1) * 4 + 4)]).toEqual(red)
    expect([alpha(0, 0), alpha(1, 0), alpha(0, 1), alpha(3, 1)]).toEqual([0, 0, 0, 0])
  })
})
