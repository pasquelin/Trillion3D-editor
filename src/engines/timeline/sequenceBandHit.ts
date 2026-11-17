import type { Us } from '@shared/domain/time'
import type { Point } from '../core/geometry'
import { rowAtOffset } from './band'
import { EVENT_REACH, reachOf } from './sequenceBandPainter'
import type { ClipBar, ClipLane, SequenceRow } from './sequenceBandRows'
import { edgeGrab, RULER_HEIGHT, timeToX, xToTime, type Viewport } from './timelineGeometry'

/**
 * What the pointer lands on in the Sequence editor's band — ADS's `bandHit.ts` on its rows. Pure, as
 * every hit test of the studio is: jsdom has no usable 2D context, and these are the rules worth
 * testing.
 */
export type SequenceHit =
  | { kind: 'ruler'; time: Us }
  | { kind: 'row'; rowId: string; time: Us }
  | { kind: 'key'; rowId: string; time: Us }
  | { kind: 'cut'; cutId: string; edge: 'start' | 'end' | null; time: Us }
  | { kind: 'event'; eventId: string; time: Us }
  | { kind: 'clip'; lane: ClipLane; clipId: string; edge: 'start' | 'end' | null; time: Us }

export type SequenceHitContext = { rows: readonly SequenceRow[]; viewport: Viewport }

export function hitSequence(context: SequenceHitContext, point: Point): SequenceHit | null {
  const { viewport } = context
  const time = Math.max(0, xToTime(point.x, viewport))
  if (point.y < RULER_HEIGHT) return { kind: 'ruler', time }

  const placed = rowAtOffset(context.rows, point.y + viewport.scrollTop - RULER_HEIGHT)
  if (!placed) return null
  const row = placed.item

  if (row.kind === 'cuts') {
    const bar = barAt(row.bars, viewport, point.x)
    return bar
      ? { kind: 'cut', cutId: bar.id, edge: bar.edge, time }
      : { kind: 'row', rowId: row.id, time }
  }

  if (row.kind === 'clips' || row.kind === 'animLane') {
    const lane: ClipLane = row.kind === 'clips' ? row.id : 'anim'
    // The last laid wins, as it is the one drawn on top.
    const bar = barAt([...row.bars].reverse(), viewport, point.x)
    return bar
      ? { kind: 'clip', lane, clipId: bar.id, edge: bar.edge, time }
      : { kind: 'row', rowId: row.id, time }
  }

  if (row.kind === 'events') {
    const near = row.events
      .map(event => ({ event, x: timeToX(event.at, viewport) }))
      .filter(({ x }) => point.x >= x - EVENT_REACH && point.x <= x + EVENT_REACH * 2)
      .sort((one, other) => Math.abs(one.x - point.x) - Math.abs(other.x - point.x))[0]
    return near
      ? { kind: 'event', eventId: near.event.id, time: near.event.at }
      : { kind: 'row', rowId: row.id, time }
  }

  const reach = reachOf(row) + 1
  let best: Us | null = null
  for (const at of row.keys) {
    const distance = Math.abs(timeToX(at, viewport) - point.x)
    if (distance > reach) continue
    if (best === null || distance < Math.abs(timeToX(best, viewport) - point.x)) best = at
  }
  return best === null
    ? { kind: 'row', rowId: row.id, time }
    : { kind: 'key', rowId: row.id, time: best }
}

/** The first of the bars a press lands on, and which end of it it takes (null: its body). */
function barAt(
  bars: readonly ClipBar[],
  viewport: Viewport,
  x: number,
): { id: string; edge: 'start' | 'end' | null } | null {
  for (const bar of bars) {
    const edge = barEdge(bar.start, bar.start + bar.duration, viewport, x)
    if (edge !== undefined) return { id: bar.id, edge }
  }
  return null
}

/** Which end of a bar a press takes, null for its body, undefined when it misses the bar. */
function barEdge(
  start: Us,
  end: Us,
  viewport: Viewport,
  x: number,
): 'start' | 'end' | null | undefined {
  const left = timeToX(start, viewport)
  const right = timeToX(end, viewport)
  if (x < left || x > right) return undefined
  const grab = edgeGrab(right - left)
  return x <= left + grab ? 'start' : x >= right - grab ? 'end' : null
}

/** The cursor over a point: a cut's edge is pulled sideways, the rest keeps the surface's. */
export function sequenceCursorAt(context: SequenceHitContext, point: Point): string {
  const hit = hitSequence(context, point)
  return (hit?.kind === 'cut' || hit?.kind === 'clip') && hit.edge ? 'ew-resize' : ''
}
