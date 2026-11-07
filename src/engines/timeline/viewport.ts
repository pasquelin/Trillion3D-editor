/**
 * AI Desktop Studio's `engines/timeline/viewport.ts`, measured on a duration rather than on a
 * montage: the editor's Sequencer has a playback range where ADS has a last clip.
 *
 * What the user can see of a sequence, and how the wheel and the zoom keys move it. Pure, and
 * kept out of the document on purpose: where one is looking is not an edit, and pushing it
 * through the history would make undo step back through scroll positions.
 */
import { clamp } from '@shared/numeric'
import type { Us } from '@shared/domain/time'
import { maxOffsetFor, maxScrollTopFor } from './band'
import { RULER_HEIGHT, type Viewport } from './timelineGeometry'
import type { Size } from '../core/geometry'

/** One pixel a second: a twenty-minute rush still fits across a wide strip. */
export const MIN_SCALE = 1 / 1_000_000
/** Two thousand pixels a second: a couple of frames fill the strip, which is as far as trimming needs. */
export const MAX_SCALE = 2_000 / 1_000_000
const DEFAULT_SCALE = 100 / 1_000_000

export const DEFAULT_VIEWPORT: Viewport = { scale: DEFAULT_SCALE, offset: 0, scrollTop: 0 }

export function clampScale(scale: number): number {
  return clamp(scale, MIN_SCALE, MAX_SCALE)
}

/**
 * Whether two viewports show the same thing. The wheel hands over a new one even against an edge:
 * one that moved nothing is not written, or every reader of the view renders again on each step.
 */
export const sameViewport = (one: Viewport, other: Viewport): boolean =>
  one.scale === other.scale && one.offset === other.offset && one.scrollTop === other.scrollTop

/**
 * The viewport kept inside what there is to see: the end of the band no further left than the
 * middle of the strip, and the rows no further up than their last one.
 */
export function clampViewport(
  viewport: Viewport,
  duration: Us,
  rowsHeight: number,
  size: Size,
): Viewport {
  const scale = clampScale(viewport.scale)
  const offset = clamp(Math.round(viewport.offset), 0, maxOffsetFor(duration, scale, size.width))
  const scrollTop = clamp(
    Math.round(viewport.scrollTop),
    0,
    maxScrollTopFor(rowsHeight, size.height, RULER_HEIGHT),
  )

  // The same viewport back when nothing moved: panning against an edge would otherwise write to
  // the store and repaint the strip on every pixel.
  const kept = { scale, offset, scrollTop }
  return sameViewport(kept, viewport) ? viewport : kept
}

/**
 * Zoom around a pixel: the instant under the cursor stays under the cursor. Zooming around the
 * left edge instead is what makes a timeline feel like it runs away while you look at it.
 */
export function zoomAt(viewport: Viewport, factor: number, anchorX: number): Viewport {
  const scale = clampScale(viewport.scale * factor)
  if (scale === viewport.scale) return viewport

  const anchored = viewport.offset + anchorX / viewport.scale
  return { ...viewport, scale, offset: Math.max(0, Math.round(anchored - anchorX / scale)) }
}

export function scrollBy(viewport: Viewport, deltaX: number, deltaY: number): Viewport {
  return {
    ...viewport,
    offset: Math.max(0, Math.round(viewport.offset + deltaX / viewport.scale)),
    scrollTop: Math.max(0, Math.round(viewport.scrollTop + deltaY)),
  }
}

/** The whole band across the strip, with a margin so the last frame is not flush to the edge. */
export function fitToWidth(duration: Us, width: number): Viewport {
  if (duration <= 0 || width <= 0) return DEFAULT_VIEWPORT

  return { scale: clampScale((width * 0.96) / duration), offset: 0, scrollTop: 0 }
}
