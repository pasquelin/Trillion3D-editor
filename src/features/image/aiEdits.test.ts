import { describe, expect, it } from 'vitest'
import type { RgbaImage } from '@shared/domain/png'
import type { RasterSelection } from '@/engines/canvas/canvasSelection'
import { borderMask, grownFrame, grownSize, selectionMask } from './aiEdits'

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
  it('is white where the selection takes the picture and black elsewhere', () => {
    const mask = selectionMask(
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
  it('keeps the greys of a feathered edge', () => {
    const feathered: RasterSelection = {
      kind: 'raster',
      bounds: { x: 0, y: 0, width: 4, height: 1 },
      width: 4,
      height: 1,
      alpha: Uint8Array.from([0, 64, 191, 255]),
    }
    expect(greys(selectionMask(feathered, { width: 4, height: 1 }))).toEqual([[0, 64, 191, 255]])
  })

  it('covers the whole picture past the selection’s cell cap, each cell a block of pixels', () => {
    const size = { width: 4096, height: 2048 }
    const mask = selectionMask(
      { kind: 'rect', rect: { x: 0, y: 0, width: 2048, height: 2048 } },
      size,
    )
    expect(mask.pixels.length).toBe(4096 * 2048 * 4)
    const grey = (x: number, y: number) => mask.pixels[(y * size.width + x) * 4]
    expect([grey(0, 0), grey(2040, 1000), grey(2060, 1000), grey(4095, 2047)]).toEqual([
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

  it('masks the border it grew by, white, and keeps the picture it had, black', () => {
    expect(greys(borderMask({ width: 3, height: 2 }, margins))).toEqual([
      [255, 255, 255, 255, 255, 255],
      [255, 0, 0, 0, 255, 255],
      [255, 0, 0, 0, 255, 255],
    ])
  })
})
