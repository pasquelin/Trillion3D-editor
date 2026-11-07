import type { CurvePoint } from '@/model/particleSystem'

/**
 * The curve editor's arithmetic, pure: where a point of the curve lands in the box, which point a
 * press takes, and what an edit leaves — points kept in order of `t`, never a negative multiplier,
 * never fewer than two.
 */

export type CurveBox = {
  width: number
  height: number
  /** Room around the plot, so a point at an edge is not cut. */
  pad: number
  /** The multiplier at the top edge. */
  top: number
}

/** How far from a point, in pixels, a press still takes it. */
const GRAB = 7
/** The finest step a dragged point keeps: two decimals read as what was meant. */
const round = (value: number) => Math.round(value * 100) / 100

export const xOf = (t: number, box: CurveBox) => box.pad + t * (box.width - 2 * box.pad)

export const yOf = (value: number, box: CurveBox) =>
  box.pad + (1 - value / box.top) * (box.height - 2 * box.pad)

/** The point under a pixel, clamped into the plot. */
export function pointAt(x: number, y: number, box: CurveBox): CurvePoint {
  const t = (x - box.pad) / Math.max(1, box.width - 2 * box.pad)
  const share = 1 - (y - box.pad) / Math.max(1, box.height - 2 * box.pad)
  return { t: round(Math.min(1, Math.max(0, t))), value: round(Math.max(0, share * box.top)) }
}

/** The index of the point a press at (x, y) takes, or -1. */
export function hitPoint(points: readonly CurvePoint[], x: number, y: number, box: CurveBox) {
  let best = -1
  let nearest = GRAB
  points.forEach((point, at) => {
    const distance = Math.hypot(xOf(point.t, box) - x, yOf(point.value, box) - y)
    if (distance <= nearest) {
      nearest = distance
      best = at
    }
  })
  return best
}

/** The multiplier the top edge stands for: room above the highest point, 2 at least. */
export function topOf(points: readonly CurvePoint[]): number {
  const highest = Math.max(0, ...points.map(point => point.value))
  return Math.max(2, Math.ceil(highest * 1.25))
}

export const sortedPoints = (points: readonly CurvePoint[]): CurvePoint[] =>
  [...points].sort((a, b) => a.t - b.t)

export function insertPoint(points: readonly CurvePoint[], point: CurvePoint): CurvePoint[] {
  return sortedPoints([...points, point])
}

/** The point at `index` moved to `to`, held between its neighbours so the order never flips. */
export function movePoint(
  points: readonly CurvePoint[],
  index: number,
  to: CurvePoint,
): CurvePoint[] {
  const sorted = sortedPoints(points)
  const before = sorted[index - 1]?.t ?? 0
  const after = sorted[index + 1]?.t ?? 1
  const t = round(Math.min(after, Math.max(before, to.t)))
  return sorted.map((point, at) =>
    at === index ? { t, value: round(Math.max(0, to.value)) } : point,
  )
}

/** The point at `index` taken away; a curve keeps two points. */
export function removePoint(points: readonly CurvePoint[], index: number): CurvePoint[] {
  const sorted = sortedPoints(points)
  return sorted.length <= 2 ? sorted : sorted.filter((_, at) => at !== index)
}

/** What a curve starts as when switched on: flat at 1, the rate unchanged. */
export const FLAT_CURVE: readonly CurvePoint[] = [
  { t: 0, value: 1 },
  { t: 1, value: 1 },
]
