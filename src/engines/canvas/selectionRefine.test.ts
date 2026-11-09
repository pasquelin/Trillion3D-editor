import { describe, expect, it } from 'vitest'
import {
  isSoftSelection,
  selectionBounds,
  selectionHolds,
  type CanvasSelection,
  type RasterSelection,
} from './canvasSelection'
import { refineSelection } from './selectionRefine'
import { wholeSelection } from './selectionOps'

const SIZE = { width: 60, height: 60 }

/** Twenty pixels a side, from 20 to 40 on both axes. */
const SQUARE: CanvasSelection = { kind: 'rect', rect: { x: 20, y: 20, width: 20, height: 20 } }

/** How much of the pixel at that corner is taken, 0 to 255, read off the raster's cells. */
function taken(selection: CanvasSelection, x: number, y: number): number {
  if (!selection) return 0
  if (selection.kind !== 'raster')
    return selectionHolds(selection, { x: x + 0.5, y: y + 0.5 }) ? 255 : 0
  const { bounds, width, height, alpha } = selection
  const column = Math.floor(((x + 0.5 - bounds.x) / bounds.width) * width)
  const row = Math.floor(((y + 0.5 - bounds.y) / bounds.height) * height)
  if (column < 0 || row < 0 || column >= width || row >= height) return 0
  return alpha[row * width + column]
}

const raster = (selection: CanvasSelection): RasterSelection => {
  if (selection?.kind !== 'raster') throw new Error('not a raster')
  return selection
}

describe('feathering a selection', () => {
  it('fades its edge over about the radius either side, its half-taken line where the edge was', () => {
    const soft = refineSelection(SQUARE, 'feather', 4, SIZE)

    expect(isSoftSelection(soft)).toBe(true)
    expect(taken(soft, 30, 30)).toBe(255)
    // Either side of the edge at 20: just inside more than half taken, just outside less.
    expect(taken(soft, 20, 30)).toBeGreaterThan(128)
    expect(taken(soft, 20, 30)).toBeLessThan(230)
    expect(taken(soft, 19, 30)).toBeLessThan(128)
    expect(taken(soft, 19, 30)).toBeGreaterThan(25)
    expect(taken(soft, 14, 30)).toBeLessThan(5)
    // The ants still run along the square's own sides.
    expect(selectionHolds(soft, { x: 20.5, y: 30 })).toBe(true)
    expect(selectionHolds(soft, { x: 19.5, y: 30 })).toBe(false)
  })

  it('reaches only as far as the fade does', () => {
    const bounds = selectionBounds(refineSelection(SQUARE, 'feather', 4, SIZE))

    expect(bounds?.x).toBeGreaterThanOrEqual(12)
    expect(bounds?.x).toBeLessThanOrEqual(17)
  })

  it('leaves the picture’s own edge alone: a whole picture stays whole', () => {
    const soft = refineSelection(wholeSelection(SIZE), 'feather', 6, SIZE)

    expect(taken(soft, 0, 0)).toBe(255)
    expect(taken(soft, 59, 30)).toBe(255)
  })

  it('softens an edge already soft further', () => {
    const once = refineSelection(SQUARE, 'feather', 2, SIZE)
    const twice = refineSelection(once, 'feather', 4, SIZE)

    expect(taken(twice, 15, 30)).toBeGreaterThan(taken(once, 15, 30))
  })
})

describe('expanding and contracting a selection', () => {
  it('pushes every side out by the distance, its corners rounded', () => {
    const grown = refineSelection(SQUARE, 'expand', 3, SIZE)

    expect(isSoftSelection(grown)).toBe(false)
    expect(selectionBounds(grown)).toEqual({ x: 17, y: 17, width: 26, height: 26 })
    expect(taken(grown, 17, 30)).toBe(255)
    // Two pixels off the corner on both axes is within three of it; three and two is not.
    expect(taken(grown, 18, 18)).toBe(255)
    expect(taken(grown, 17, 18)).toBe(0)
  })

  it('draws every side in by the distance', () => {
    expect(selectionBounds(refineSelection(SQUARE, 'contract', 2, SIZE))).toEqual({
      x: 22,
      y: 22,
      width: 16,
      height: 16,
    })
  })

  it('never draws in from the picture’s edge', () => {
    const drawn = refineSelection(wholeSelection(SIZE), 'contract', 5, SIZE)

    expect(selectionBounds(drawn)).toEqual({ x: 0, y: 0, width: 60, height: 60 })
  })

  it('leaves nothing of a selection narrower than twice the distance', () => {
    const thin: CanvasSelection = { kind: 'rect', rect: { x: 10, y: 10, width: 3, height: 30 } }

    expect(refineSelection(thin, 'contract', 2, SIZE)).toBeNull()
  })

  it('works on the half-taken line of a soft selection, and hands back a hard one', () => {
    const soft = refineSelection(SQUARE, 'feather', 4, SIZE)
    const grown = refineSelection(soft, 'expand', 2, SIZE)

    expect(isSoftSelection(grown)).toBe(false)
    expect(selectionBounds(grown)).toEqual({ x: 18, y: 18, width: 24, height: 24 })
  })
})

describe('smoothing a selection', () => {
  it('drops specks, fills pinholes and rounds corners', () => {
    const cells = new Uint8Array(30 * 30)
    // A 20 × 20 block at 5–25 with a pinhole at 15, 15, and a lone speck at 28, 2.
    for (let y = 5; y < 25; y += 1) for (let x = 5; x < 25; x += 1) cells[y * 30 + x] = 255
    cells[15 * 30 + 15] = 0
    cells[2 * 30 + 28] = 255
    const rough: RasterSelection = {
      kind: 'raster',
      bounds: { x: 0, y: 0, width: 30, height: 30 },
      width: 30,
      height: 30,
      alpha: cells,
    }

    const smooth = refineSelection(rough, 'smooth', 2, { width: 30, height: 30 })

    expect(taken(smooth, 15, 15)).toBe(255)
    expect(taken(smooth, 28, 2)).toBe(0)
    expect(taken(smooth, 10, 5)).toBe(255)
    expect(taken(smooth, 5, 5)).toBe(0)
  })
})

describe('bordering a selection', () => {
  it('takes a band straddling its edge, soft along both sides, and leaves its middle out', () => {
    const band = refineSelection(SQUARE, 'border', 8, SIZE)

    expect(isSoftSelection(band)).toBe(true)
    expect(taken(band, 30, 30)).toBe(0)
    expect(taken(band, 20, 30)).toBeGreaterThan(200)
    expect(taken(band, 18, 30)).toBeGreaterThan(128)
    expect(taken(band, 26, 30)).toBeLessThan(128)
    expect(taken(band, 12, 30)).toBeLessThan(40)
    expect(raster(band).bounds.x).toBeLessThan(16)
  })
})

describe('refining nothing', () => {
  it('refines no selection into none', () => {
    expect(refineSelection(null, 'feather', 4, SIZE)).toBeNull()
    expect(refineSelection(SQUARE, 'expand', 4, { width: 0, height: 0 })).toBeNull()
  })
})
