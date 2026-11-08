// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it } from 'vitest'
import type { Point } from '../core/geometry'
import { gradientSheet } from './gradient'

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
