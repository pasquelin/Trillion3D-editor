import type { Rect } from './canvasState'
import type { Point } from '../core/geometry'

/** The two colours a gradient runs between, and how much of what is under it shows through. */
export type GradientInk = { from: number; to: number; opacity: number }

/**
 * How a sheet laying a linear gradient over `frame` is drawn: the gradient's two ends and the
 * rectangle in the sheet's own units, and whether the sheet is mirrored top to bottom to put them
 * back where the hand drew them.
 */
type GradientSheet = { start: Point; end: Point; rect: Rect; mirrored: boolean }

/**
 * The sheet a gradient from `from` to `to` is laid with, or null for a line of no length, which
 * has no direction to run in.
 *
 * Mirrored when the line climbs one axis while it descends the other. Pixi 8 holds a gradient flat
 * past its ends by swapping each axis it runs backwards on separately, which turns such a line
 * about its other diagonal: one from the bottom left to the top right came out from the top left
 * to the bottom right. Drawn upside down, the line runs the same way on both axes, which Pixi
 * swaps whole and gets right.
 */
export function gradientSheet(frame: Rect, from: Point, to: Point): GradientSheet | null {
  const dx = to.x - from.x
  const dy = to.y - from.y
  if (dx === 0 && dy === 0) return null
  if (dx * dy >= 0) return { start: from, end: to, rect: frame, mirrored: false }
  return {
    start: { x: from.x, y: -from.y },
    end: { x: to.x, y: -to.y },
    rect: { ...frame, y: -frame.y - frame.height },
    mirrored: true,
  }
}
