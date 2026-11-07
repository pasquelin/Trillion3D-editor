import type { Us } from '@shared/domain/time'

/**
 * AI Desktop Studio's `engines/timeline/timelineGeometry.ts`, the half every band shares: the
 * viewport, the ruler's height, the row padding and the time ↔ pixel arithmetic. The montage's
 * own hit test, fades and badges stay in ADS: the editor has no montage, and its Sequencer reads
 * its rows through `sequenceBandHit.ts`.
 *
 * What the timeline canvas paints and what the pointer lands on, as pure functions: jsdom has
 * no usable 2D context, and these are the rules worth testing.
 */
export type Viewport = {
  /** Pixels per microsecond. */
  scale: number
  /** Time at the left edge. */
  offset: Us
  scrollTop: number
}

export const RULER_HEIGHT = 24
/**
 * Both halves of the padding a header row sits in.
 *
 * Here rather than in the component that draws it, because the CANVAS has to agree with it: row
 * heights are derived from what a header must hold, and the band is painted from those same
 * heights. Two independent numbers would drift the DOM column and the painted rows apart by a
 * line — cumulatively, with nothing red anywhere.
 */
export const ROW_PADDING = 8
/** Pixels around a clip edge that grab the edge rather than the body. */
export const EDGE_GRAB = 8
/** Share of a clip's width its body keeps, however narrow it gets: a clip must stay draggable. */
const BODY_SHARE = 1 / 3
/** Inset of a clip's rectangle inside its row, so neighbouring rows stay readable. */
export const CLIP_INSET = 2
/**
 * Width of the bar drawn at each end of a clip. Narrower than the zone that grabs it — the
 * target is meant to be forgiving, the mark is meant to say where the end is.
 */
export const EDGE_BAR_WIDTH = 3

export function timeToX(time: Us, viewport: Viewport): number {
  return (time - viewport.offset) * viewport.scale
}

export function xToTime(x: number, viewport: Viewport): Us {
  return Math.round(x / viewport.scale + viewport.offset)
}

export function visibleRange(viewport: Viewport, width: number): [Us, Us] {
  return [viewport.offset, viewport.offset + Math.round(width / viewport.scale)]
}

/**
 * How wide each edge's grab zone is on a clip of this width. Full width on any ordinary clip;
 * on a narrow one the two zones would meet and swallow the body, and a clip that cannot be
 * dragged is worse than one that is awkward to trim.
 */
export function edgeGrab(width: number): number {
  return Math.min(EDGE_GRAB, (width * (1 - BODY_SHARE)) / 2)
}
