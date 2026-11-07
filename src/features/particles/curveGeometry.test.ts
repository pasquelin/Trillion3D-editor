import { describe, expect, it } from 'vitest'
import {
  hitPoint,
  insertPoint,
  movePoint,
  pointAt,
  removePoint,
  topOf,
  xOf,
  yOf,
  type CurveBox,
} from './curveGeometry'

const BOX: CurveBox = { width: 210, height: 110, pad: 5, top: 2 }
const CURVE = [
  { t: 0, value: 1 },
  { t: 0.5, value: 2 },
  { t: 1, value: 0 },
]

describe('the curve editor geometry', () => {
  it('reads back the point it drew', () => {
    const at = pointAt(xOf(0.25, BOX), yOf(1.5, BOX), BOX)
    expect(at).toEqual({ t: 0.25, value: 1.5 })
  })

  it('takes the point under the press, and none away from every point', () => {
    expect(hitPoint(CURVE, xOf(0.5, BOX) + 2, yOf(2, BOX), BOX)).toBe(1)
    expect(hitPoint(CURVE, xOf(0.25, BOX), yOf(0.1, BOX), BOX)).toBe(-1)
  })

  it('holds a dragged point between its neighbours, never below zero', () => {
    const moved = movePoint(CURVE, 1, { t: 1.4, value: -3 })
    expect(moved[1]).toEqual({ t: 1, value: 0 })
  })

  it('keeps the points in order when one is added', () => {
    expect(insertPoint(CURVE, { t: 0.75, value: 1 }).map(point => point.t)).toEqual([
      0, 0.5, 0.75, 1,
    ])
  })

  it('keeps two points at least', () => {
    expect(removePoint(CURVE, 1)).toHaveLength(2)
    expect(removePoint(removePoint(CURVE, 1), 0)).toHaveLength(2)
  })

  it('leaves room above the highest point', () => {
    expect(topOf(CURVE)).toBe(3)
    expect(topOf([{ t: 0, value: 0.5 }])).toBe(2)
  })
})
