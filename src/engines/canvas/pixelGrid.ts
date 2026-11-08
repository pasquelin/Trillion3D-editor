import { snap } from '@shared/numeric'
import type { Point } from '../core/geometry'

/** A point moved onto whole pixels — where a dragged selection's corner lands. */
export function onWholePixels(at: Point): Point {
  return { x: snap(at.x, 1), y: snap(at.y, 1) }
}

/** Under this a hairline covers a sixth of the gap, and the grid reads as a grey wash. */
const MIN_GRID_PX = 6

/** Whether the pixel grid can be told from a grey wash at `scale` screen pixels per pixel. */
export function gridIsLegible(scale: number): boolean {
  return scale >= MIN_GRID_PX
}
