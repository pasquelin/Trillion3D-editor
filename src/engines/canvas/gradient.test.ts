// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it } from 'vitest'
import type { Point } from '../core/geometry'
import { gradientPixels, gradientSheet, reflectedLine, type GradientKind } from './gradient'

const FRAME = { x: 0, y: 0, width: 200, height: 100 }

/** Where a point of the sheet's own units lands in the document, the sheet drawn as told. */
const placed = (point: Point, mirrored: boolean): Point =>
  mirrored ? { x: point.x, y: -point.y } : point

describe('the sheet a gradient is laid with', () => {
  it('lays nothing for a line of no length, which runs nowhere', () => {
    expect(gradientSheet(FRAME, { x: 5, y: 5 }, { x: 5, y: 5 })).toBeNull()
  })

  it('hands a line running the same way on both axes over as it is', () => {
    for (const [from, to] of [
      [
        { x: 10, y: 10 },
        { x: 90, y: 60 },
      ],
      [
        { x: 90, y: 60 },
        { x: 10, y: 10 },
      ],
      [
        { x: 10, y: 50 },
        { x: 90, y: 50 },
      ],
      [
        { x: 50, y: 90 },
        { x: 50, y: 10 },
      ],
    ] satisfies [Point, Point][]) {
      expect(gradientSheet(FRAME, from, to)).toEqual({
        start: from,
        end: to,
        rect: FRAME,
        mirrored: false,
      })
    }
  })

  /**
   * Pixi swaps each axis a gradient runs backwards on by itself: a line climbing to the right came
   * out turned about its other diagonal. Drawn mirrored, it runs down to the right — which Pixi
   * leaves alone — and lands, mirrored back, where the hand drew it.
   */
  it('mirrors a line that climbs one axis while it descends the other, and lands it back', () => {
    const from = { x: 10, y: 90 }
    const to = { x: 190, y: 10 }
    const sheet = gradientSheet(FRAME, from, to)

    expect(sheet?.mirrored).toBe(true)
    if (!sheet) return
    expect(sheet.end.x - sheet.start.x).toBeGreaterThan(0)
    expect(sheet.end.y - sheet.start.y).toBeGreaterThan(0)
    expect(placed(sheet.start, true)).toEqual(from)
    expect(placed(sheet.end, true)).toEqual(to)
    // The document, mirrored: flipped back, it covers the whole of it and nothing else.
    expect(sheet.rect).toEqual({ x: 0, y: -100, width: 200, height: 100 })
  })
})

/** Black to white, so a cell's red byte reads how far along the gradient its centre lies. */
const GREYS = { from: 0x000000, to: 0xffffff }

/** How far along a gradient `kind` from `from` to `to` the point is, 0 to 1, as laid there. */
function along(kind: GradientKind, from: Point, to: Point, point: Point): number {
  const cell = { x: point.x - 0.5, y: point.y - 0.5, width: 1, height: 1 }
  const [red] = gradientPixels(kind, { from, to }, GREYS, cell, { width: 1, height: 1 })
  return (red ?? 0) / 255
}

const CENTRE = { x: 50, y: 50 }
/** Twenty pixels to the right of the centre: the line every case below is drawn along. */
const RIGHT = { x: 70, y: 50 }

describe('the five kinds of gradient', () => {
  it('runs a linear one along the line only, held flat past both ends', () => {
    expect(along('linear', CENTRE, RIGHT, { x: 60, y: 10 })).toBeCloseTo(0.5, 1)
    expect(along('linear', CENTRE, RIGHT, { x: 20, y: 50 })).toBe(0)
    expect(along('linear', CENTRE, RIGHT, { x: 99, y: 50 })).toBe(1)
  })

  it('lays a radial one in rings about the start, the line its radius', () => {
    expect(along('radial', CENTRE, RIGHT, { x: 50, y: 60 })).toBeCloseTo(0.5, 1)
    expect(along('radial', CENTRE, RIGHT, { x: 40, y: 50 })).toBeCloseTo(0.5, 1)
    expect(along('radial', CENTRE, RIGHT, { x: 50, y: 80 })).toBe(1)
  })

  it('mirrors a reflected one either side of the start', () => {
    expect(along('reflected', CENTRE, RIGHT, { x: 40, y: 50 })).toBeCloseTo(0.5, 1)
    expect(along('reflected', CENTRE, RIGHT, { x: 60, y: 50 })).toBeCloseTo(0.5, 1)
    expect(along('reflected', CENTRE, RIGHT, { x: 50, y: 0 })).toBe(0)
  })

  it('lays a diamond in squares turned to the line, its corner where the line ends', () => {
    expect(along('diamond', CENTRE, RIGHT, { x: 55, y: 55 })).toBeCloseTo(0.5, 1)
    expect(along('diamond', CENTRE, RIGHT, { x: 60, y: 50 })).toBeCloseTo(0.5, 1)
    // Half the line out along the diagonal is past the diamond's side already.
    expect(along('diamond', CENTRE, RIGHT, { x: 60, y: 60 })).toBe(1)
  })

  it('sweeps an angle counterclockwise on screen from the line, all the way round', () => {
    // A quarter turn counterclockwise on screen is straight up, y growing down.
    expect(along('angle', CENTRE, RIGHT, { x: 50, y: 30 })).toBeCloseTo(0.25, 1)
    expect(along('angle', CENTRE, RIGHT, { x: 30, y: 50 })).toBeCloseTo(0.5, 1)
    expect(along('angle', CENTRE, RIGHT, { x: 50, y: 70 })).toBeCloseTo(0.75, 1)
    // Just past the line, either way: the start of the sweep and its end.
    expect(along('angle', CENTRE, RIGHT, { x: 90, y: 49 })).toBeLessThan(0.05)
    expect(along('angle', CENTRE, RIGHT, { x: 90, y: 51 })).toBeGreaterThan(0.95)
  })

  it('holds the first colour for a line of no length', () => {
    expect(along('radial', CENTRE, CENTRE, { x: 90, y: 90 })).toBe(0)
  })

  it('lays its cells at their centres over the area, opaque, the two colours mixed', () => {
    const area = { x: 0, y: 0, width: 4, height: 1 }
    const pixels = gradientPixels(
      'radial',
      { from: { x: 0, y: 0.5 }, to: { x: 4, y: 0.5 } },
      { from: 0xff0000, to: 0x0000ff },
      area,
      { width: 2, height: 1 },
    )

    // Two cells two pixels wide: centres at 1 and 3, a quarter and three quarters along.
    expect([...pixels]).toEqual([191, 0, 64, 255, 64, 0, 191, 255])
  })
})

describe('a reflected gradient as Pixi lays it', () => {
  it('runs from the mirror of its end through its start', () => {
    expect(reflectedLine({ x: 10, y: 20 }, { x: 30, y: 25 })).toEqual({
      from: { x: -10, y: 15 },
      to: { x: 30, y: 25 },
    })
  })
})
