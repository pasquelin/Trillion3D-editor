import { describe, expect, it } from 'vitest'
import type { Point } from '../core/geometry'
import {
  isSoftSelection,
  selectionBounds,
  selectionHolds,
  selectionOutlines,
  type CanvasSelection,
  type RasterSelection,
} from './canvasSelection'
import {
  combineSelections,
  invertSelection,
  modeFromKeys,
  SELECTION_MODES,
  translateSelection,
  wholeSelection,
} from './selectionOps'

const SIZE = { width: 100, height: 100 }
/** Two boxes of 40 overlapping on a square of 20: 10–50 and 30–70. */
const LEFT: CanvasSelection = { kind: 'rect', rect: { x: 10, y: 10, width: 40, height: 40 } }
const RIGHT: CanvasSelection = { kind: 'rect', rect: { x: 30, y: 30, width: 40, height: 40 } }
const OVAL: CanvasSelection = { kind: 'ellipse', rect: { x: 0, y: 0, width: 40, height: 40 } }
/** The half of the document above its diagonal, left open as a lasso always is. */
const TRIANGLE: CanvasSelection = {
  kind: 'lasso',
  points: [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 0, y: 100 },
  ],
}
/** Two document pixels per cell: the diagonal of 10–11 × 20–21 and 12–13 × 22–23. */
const RASTER: RasterSelection = {
  kind: 'raster',
  bounds: { x: 10, y: 20, width: 4, height: 4 },
  width: 2,
  height: 2,
  alpha: new Uint8Array([255, 0, 0, 255]),
}

/** Whether the pixel at that corner is selected, read at its centre. */
const holds = (selection: CanvasSelection, x: number, y: number): boolean =>
  selectionHolds(selection, { x: x + 0.5, y: y + 0.5 })

/** How many pixels of the document a selection takes. */
function area(selection: CanvasSelection): number {
  let count = 0
  for (let y = 0; y < SIZE.height; y += 1) {
    for (let x = 0; x < SIZE.width; x += 1) if (holds(selection, x, y)) count += 1
  }
  return count
}

/** A contour's corners in a fixed order, since a hole winds the other way round. */
const cornersOf = (points: readonly Point[]): Point[] =>
  [...points].sort((one, other) => one.y - other.y || one.x - other.x)

describe('the modes', () => {
  it('offers the four every image editor does', () => {
    expect(SELECTION_MODES).toEqual(['replace', 'add', 'subtract', 'intersect'])
  })

  it('lets the keys at the press override the bar', () => {
    const none = { shiftKey: false, altKey: false }

    expect(modeFromKeys(none, 'subtract')).toBe('subtract')
    expect(modeFromKeys({ ...none, shiftKey: true }, 'replace')).toBe('add')
    expect(modeFromKeys({ ...none, altKey: true }, 'replace')).toBe('subtract')
    expect(modeFromKeys({ shiftKey: true, altKey: true }, 'add')).toBe('intersect')
  })
})

describe('combining two regions', () => {
  it('replaces with the new one as it is', () => {
    expect(combineSelections(LEFT, RIGHT, 'replace', SIZE)).toBe(RIGHT)
  })

  it('takes the new region whole when nothing was selected, and subtracts it from nothing', () => {
    expect(combineSelections(null, RIGHT, 'add', SIZE)).toBe(RIGHT)
    expect(combineSelections(null, RIGHT, 'intersect', SIZE)).toBe(RIGHT)
    expect(combineSelections(null, RIGHT, 'subtract', SIZE)).toBeNull()
  })

  it('keeps the selection when the new region is empty, except for an intersection', () => {
    const click: CanvasSelection = { kind: 'rect', rect: { x: 20, y: 20, width: 0, height: 0 } }
    const stroke: CanvasSelection = {
      kind: 'lasso',
      points: [
        { x: 1, y: 1 },
        { x: 9, y: 9 },
      ],
    }

    expect(combineSelections(LEFT, click, 'add', SIZE)).toBe(LEFT)
    expect(combineSelections(LEFT, stroke, 'subtract', SIZE)).toBe(LEFT)
    expect(combineSelections(LEFT, null, 'add', SIZE)).toBe(LEFT)
    expect(combineSelections(LEFT, click, 'intersect', SIZE)).toBeNull()
  })

  it('adds two boxes into their union', () => {
    const union = combineSelections(LEFT, RIGHT, 'add', SIZE)

    expect(union?.kind).toBe('raster')
    expect(area(union)).toBe(1600 + 1600 - 400)
    expect(selectionBounds(union)).toEqual({ x: 10, y: 10, width: 60, height: 60 })
    expect(holds(union, 12, 68)).toBe(false)
  })

  it('subtracts the second box from the first', () => {
    const bitten = combineSelections(LEFT, RIGHT, 'subtract', SIZE)

    expect(area(bitten)).toBe(1600 - 400)
    expect(holds(bitten, 15, 15)).toBe(true)
    expect(holds(bitten, 35, 35)).toBe(false)
  })

  it('keeps only what both boxes hold when intersecting', () => {
    const shared = combineSelections(LEFT, RIGHT, 'intersect', SIZE)

    expect(area(shared)).toBe(400)
    expect(selectionBounds(shared)).toEqual({ x: 30, y: 30, width: 20, height: 20 })
  })

  it('cuts the corners off a box intersected with an ellipse', () => {
    const square: CanvasSelection = { kind: 'rect', rect: { x: 0, y: 0, width: 40, height: 40 } }
    const rounded = combineSelections(square, OVAL, 'intersect', SIZE)

    expect(holds(rounded, 20, 20)).toBe(true)
    expect(holds(rounded, 1, 1)).toBe(false)
    // Within a pixel row of π r², the area of a disc of radius 20.
    expect(Math.abs(area(rounded) - Math.PI * 400)).toBeLessThan(40)
  })

  it('adds an ellipse to a box beside it', () => {
    const both = combineSelections(RIGHT, OVAL, 'add', SIZE)

    expect(holds(both, 20, 20)).toBe(true)
    expect(holds(both, 60, 60)).toBe(true)
    expect(holds(both, 1, 1)).toBe(false)
  })

  it('subtracts a lasso by the even-odd rule a lasso is held by', () => {
    const below = combineSelections(wholeSelection(SIZE), TRIANGLE, 'subtract', SIZE)

    expect(holds(below, 5, 5)).toBe(false)
    expect(holds(below, 95, 95)).toBe(true)
    // The cells whose centre sits ON the diagonal are left out of the lasso, as `selectionHolds`
    // leaves them: 4950 above it.
    expect(area(below)).toBe(10_000 - 4950)
  })

  it('intersects a lasso with a box', () => {
    const corner = combineSelections(TRIANGLE, RIGHT, 'intersect', SIZE)

    expect(holds(corner, 35, 35)).toBe(true)
    expect(holds(corner, 65, 65)).toBe(false)
  })

  it('reads a raster at each of its cells, whatever their size', () => {
    const square: CanvasSelection = { kind: 'rect', rect: { x: 0, y: 0, width: 2, height: 2 } }
    const both = combineSelections(square, RASTER, 'add', SIZE)

    expect(holds(both, 1, 1)).toBe(true)
    expect(holds(both, 11, 21)).toBe(true)
    expect(holds(both, 13, 23)).toBe(true)
    expect(holds(both, 12, 20)).toBe(false)
    expect(area(both)).toBe(4 + 8)
  })

  it('subtracts from a raster too', () => {
    const bitten = combineSelections(
      RASTER,
      { kind: 'rect', rect: { x: 12, y: 22, width: 2, height: 2 } },
      'subtract',
      SIZE,
    )

    expect(area(bitten)).toBe(4)
    expect(selectionBounds(bitten)).toEqual({ x: 10, y: 20, width: 2, height: 2 })
  })

  it('keeps the result inside the document', () => {
    const spilling: CanvasSelection = {
      kind: 'rect',
      rect: { x: 80, y: 80, width: 50, height: 50 },
    }
    const both = combineSelections(LEFT, spilling, 'add', SIZE)

    expect(selectionBounds(both)).toEqual({ x: 10, y: 10, width: 90, height: 90 })
  })

  it('deselects when nothing is left', () => {
    expect(combineSelections(RIGHT, wholeSelection(SIZE), 'subtract', SIZE)).toBeNull()
    const apart: CanvasSelection = { kind: 'rect', rect: { x: 80, y: 80, width: 10, height: 10 } }
    expect(combineSelections(LEFT, apart, 'intersect', SIZE)).toBeNull()
  })

  it('never lays more than about four million cells, and keeps the shape of the document', () => {
    const size = { width: 8192, height: 4096 }
    const half: CanvasSelection = { kind: 'rect', rect: { x: 0, y: 0, width: 4096, height: 4096 } }
    const all = combineSelections(half, wholeSelection(size), 'add', size)

    expect(all?.kind).toBe('raster')
    if (all?.kind !== 'raster') return
    expect(all.width * all.height).toBeLessThanOrEqual(2048 * 2048)
    expect(all.width / all.height).toBeCloseTo(2, 2)
    expect(all.bounds).toEqual({ x: 0, y: 0, width: 8192, height: 4096 })
  })

  // The grid covers what the combine can change, not the picture: on an 8K one, cells fitted to
  // the whole document were four pixels a side, and a marquee snapped to them.
  it('decides two small regions of a huge picture pixel by pixel, whatever the mode', () => {
    const size = { width: 8192, height: 8192 }
    const one: CanvasSelection = { kind: 'rect', rect: { x: 4001, y: 4003, width: 9, height: 7 } }
    const other: CanvasSelection = { kind: 'rect', rect: { x: 4005, y: 4006, width: 9, height: 9 } }
    const pixelsOf = (selection: CanvasSelection) =>
      selection?.kind === 'raster' ? [selection.width, selection.height] : null

    const added = combineSelections(one, other, 'add', size)
    expect(selectionBounds(added)).toEqual({ x: 4001, y: 4003, width: 13, height: 12 })
    expect(pixelsOf(added)).toEqual([13, 12])

    const bitten = combineSelections(one, other, 'subtract', size)
    expect(selectionBounds(bitten)).toEqual({ x: 4001, y: 4003, width: 9, height: 7 })
    expect(holds(bitten, 4004, 4009)).toBe(true)
    expect(holds(bitten, 4005, 4009)).toBe(false)

    const shared = combineSelections(one, other, 'intersect', size)
    expect(selectionBounds(shared)).toEqual({ x: 4005, y: 4006, width: 5, height: 4 })
    expect(pixelsOf(shared)).toEqual([5, 4])
  })

  // Measured at about 35 ms; a pass per cell per cell would take minutes.
  it('combines and outlines on a 4096² document without stalling', () => {
    const size = { width: 4096, height: 4096 }
    const disc: CanvasSelection = {
      kind: 'ellipse',
      rect: { x: 0, y: 0, width: 4096, height: 4096 },
    }
    const middle: CanvasSelection = {
      kind: 'rect',
      rect: { x: 1024, y: 1024, width: 2048, height: 2048 },
    }
    const started = performance.now()

    const ring = combineSelections(disc, middle, 'subtract', size)
    const contours = selectionOutlines(ring)

    expect(contours).toHaveLength(2)
    expect(performance.now() - started).toBeLessThan(3000)
  }, 10_000)
})

describe('inverting a selection', () => {
  it('has nothing to invert when nothing is selected', () => {
    expect(invertSelection(null, SIZE)).toBeNull()
  })

  it('selects everything the selection left out', () => {
    const outside = invertSelection(LEFT, SIZE)

    expect(area(outside)).toBe(10_000 - 1600)
    expect(holds(outside, 5, 5)).toBe(true)
    expect(holds(outside, 20, 20)).toBe(false)
  })

  it('deselects when the whole document was selected', () => {
    expect(invertSelection(wholeSelection(SIZE), SIZE)).toBeNull()
  })
})

describe('selecting all', () => {
  it('is the document edge to edge', () => {
    expect(wholeSelection(SIZE)).toEqual({
      kind: 'rect',
      rect: { x: 0, y: 0, width: 100, height: 100 },
    })
  })
})

describe('moving a selection', () => {
  it('moves the box of a rectangle and of an ellipse', () => {
    expect(translateSelection(LEFT, 5, -3)).toEqual({
      kind: 'rect',
      rect: { x: 15, y: 7, width: 40, height: 40 },
    })
    expect(translateSelection(OVAL, 1, 2)).toEqual({
      kind: 'ellipse',
      rect: { x: 1, y: 2, width: 40, height: 40 },
    })
  })

  it('moves every point of a lasso', () => {
    expect(translateSelection(TRIANGLE, 10, 10)).toEqual({
      kind: 'lasso',
      points: [
        { x: 10, y: 10 },
        { x: 110, y: 10 },
        { x: 10, y: 110 },
      ],
    })
  })

  it('moves the box a raster is laid in, its cells untouched', () => {
    const moved = translateSelection(RASTER, -10, 5)

    expect(moved).toMatchObject({ kind: 'raster', bounds: { x: 0, y: 25, width: 4, height: 4 } })
    expect(moved?.kind === 'raster' && moved.alpha).toBe(RASTER.alpha)
  })

  it('leaves nothing as nothing', () => {
    expect(translateSelection(null, 4, 4)).toBeNull()
  })
})

describe('the contours of a combined selection', () => {
  it('outlines a hole as well as the edge around it', () => {
    const hole: CanvasSelection = { kind: 'rect', rect: { x: 20, y: 20, width: 10, height: 10 } }
    const contours = selectionOutlines(combineSelections(LEFT, hole, 'subtract', SIZE))

    expect(contours.map(cornersOf)).toEqual([
      [
        { x: 10, y: 10 },
        { x: 50, y: 10 },
        { x: 10, y: 50 },
        { x: 50, y: 50 },
      ],
      [
        { x: 20, y: 20 },
        { x: 30, y: 20 },
        { x: 20, y: 30 },
        { x: 30, y: 30 },
      ],
    ])
  })

  it('outlines two islands apart', () => {
    const far: CanvasSelection = { kind: 'rect', rect: { x: 70, y: 70, width: 10, height: 10 } }
    const contours = selectionOutlines(combineSelections(LEFT, far, 'add', SIZE))

    expect(contours).toHaveLength(2)
    expect(contours.map(points => points.length)).toEqual([4, 4])
    expect(contours[1]).toEqual(
      expect.arrayContaining([
        { x: 70, y: 70 },
        { x: 80, y: 80 },
      ]),
    )
  })

  it('keeps two pixels that only touch at a corner on contours of their own', () => {
    const contours = selectionOutlines(RASTER)

    expect(contours.map(cornersOf)).toEqual([
      [
        { x: 10, y: 20 },
        { x: 12, y: 20 },
        { x: 10, y: 22 },
        { x: 12, y: 22 },
      ],
      [
        { x: 12, y: 22 },
        { x: 14, y: 22 },
        { x: 12, y: 24 },
        { x: 14, y: 24 },
      ],
    ])
  })

  it('works the outline out once per selection', () => {
    const union = combineSelections(LEFT, RIGHT, 'add', SIZE)

    expect(selectionOutlines(union)).toBe(selectionOutlines(union))
  })
})

describe('a soft selection', () => {
  /** Ten cells across one row: a fade from nothing up to whole and back, its 50 % line at 3–7. */
  const FADE: RasterSelection = {
    kind: 'raster',
    bounds: { x: 0, y: 0, width: 10, height: 1 },
    width: 10,
    height: 1,
    alpha: Uint8Array.of(0, 60, 120, 200, 255, 255, 200, 120, 60, 0),
  }
  const ROW = { width: 10, height: 1 }

  /** How much of each pixel of the row a selection takes. */
  const row = (selection: CanvasSelection): number[] => {
    if (selection?.kind !== 'raster') return []
    const { bounds, alpha } = selection
    return Array.from({ length: 10 }, (_, x) => {
      const at = x - bounds.x
      return at >= 0 && at < selection.width ? (alpha[at] ?? 0) : 0
    })
  }

  it('is told apart from a hard one', () => {
    expect(isSoftSelection(FADE)).toBe(true)
    expect(isSoftSelection(RASTER)).toBe(false)
    expect(isSoftSelection(LEFT)).toBe(false)
  })

  it('holds a point, and draws its ants, where it takes at least half', () => {
    expect(selectionHolds(FADE, { x: 3.5, y: 0.5 })).toBe(true)
    expect(selectionHolds(FADE, { x: 2.5, y: 0.5 })).toBe(false)
    expect(selectionOutlines(FADE)).toEqual([
      [
        { x: 3, y: 0 },
        { x: 7, y: 0 },
        { x: 7, y: 1 },
        { x: 3, y: 1 },
      ],
    ])
  })

  it('keeps its fade through a union, an overlap and a subtraction', () => {
    const middle: CanvasSelection = { kind: 'rect', rect: { x: 4, y: 0, width: 2, height: 1 } }
    const left: CanvasSelection = { kind: 'rect', rect: { x: 0, y: 0, width: 4, height: 1 } }

    expect(row(combineSelections(FADE, left, 'add', ROW))).toEqual([
      255, 255, 255, 255, 255, 255, 200, 120, 60, 0,
    ])
    expect(row(combineSelections(FADE, left, 'intersect', ROW))).toEqual([
      0, 60, 120, 200, 0, 0, 0, 0, 0, 0,
    ])
    expect(row(combineSelections(FADE, middle, 'subtract', ROW))).toEqual([
      0, 60, 120, 200, 0, 0, 200, 120, 60, 0,
    ])
  })

  it('inverts to what it leaves of each pixel', () => {
    expect(row(invertSelection(FADE, ROW))).toEqual([255, 195, 135, 55, 0, 0, 55, 135, 195, 255])
  })

  it('is cut to the box of every pixel it takes at all, faint ones included', () => {
    const faint: RasterSelection = { ...FADE, alpha: Uint8Array.of(0, 0, 1, 0, 0, 0, 0, 0, 3, 0) }

    expect(combineSelections(faint, null, 'add', ROW)).toBe(faint)
    expect(invertSelection(invertSelection(faint, ROW), ROW)).toMatchObject({
      bounds: { x: 2, y: 0, width: 7, height: 1 },
    })
  })
})
