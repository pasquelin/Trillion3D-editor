/**
 * The Sequencer's band, painted: the ruler, one row per line, the keys as diamonds, the camera
 * cuts as the montage's bars, the events as flags, the playback range and the head — AI Desktop
 * Studio's `bandPainter.ts` on a Level Sequence's rows.
 *
 * A canvas rather than the DOM, for ADS's reason: a camera keyed every frame is thousands of
 * diamonds, and that many elements is a scroll that stutters. The header column beside it stays
 * DOM, where the controls belong — see `SequenceHeaders`.
 */
import type { Us } from '@shared/domain/time'
import { lastAtOrBefore } from '@/runtime/animation/curveMath'
import { placeRows } from './band'
import { paintBandEnd } from './bandEnd'
import { paintRuler, readRulerStyle } from './ruler'
import {
  CLIP_INSET,
  EDGE_BAR_WIDTH,
  edgeGrab,
  RULER_HEIGHT,
  timeToX,
  xToTime,
  type Viewport,
} from './timelineGeometry'
import { memoPalette, rootColour, rootFont } from '../core/palette'
import type { Size } from '../core/geometry'
import {
  clipRef,
  keyRefParts,
  tracksOfRow,
  type ClipBar,
  type ClipKind,
  type SequenceRow,
} from './sequenceBandRows'

/** Half the diagonal of a key, in pixels. A diamond reads at this size and crowds beyond it. */
const KEY_REACH = 4

/** A channel's diamonds are drawn smaller than a subject's, as its row is shorter. */
const CHANNEL_REACH = 3

/** Half the width of an event's flag, which a hit test needs as much as the paint does. */
export const EVENT_REACH = 4

/** Below this a name is one clipped letter, which says less than the bar's own colour does. */
const LABEL_MIN = 28

/** Enough to clear the grip at the bar's own edge. */
const LABEL_PAD = 6

const BLOCK_FAMILY = 'ui-sans-serif, system-ui'
const BLOCK_SIZE = '11px'

type Palette = {
  row: string
  rowAlt: string
  border: string
  key: string
  keySelected: string
  block: string
  blockPicked: string
  blockEdge: string
  blockLabel: string
  blockFont: string
  playhead: string
  muted: string
}

const readPalette = memoPalette((): Palette => ({
  row: rootColour('--color-panel'),
  rowAlt: rootColour('--color-surface'),
  border: rootColour('--color-border'),
  key: rootColour('--color-muted'),
  keySelected: rootColour('--color-accent'),
  block: rootColour('--color-elevated'),
  // What is CHOSEN, and a block is a content rather than a control — see the accent rule.
  blockPicked: rootColour('--color-accent-soft'),
  blockEdge: rootColour('--color-muted'),
  blockLabel: rootColour('--color-text'),
  blockFont: rootFont('--text-tiny', BLOCK_SIZE, BLOCK_FAMILY),
  playhead: rootColour('--color-accent'),
  muted: rootColour('--color-muted'),
}))

export type SequencePaint = {
  rows: readonly SequenceRow[]
  viewport: Viewport
  fps: number
  start: Us
  end: Us
  /** What the band holds picked: `<trackId>@<time>`, `cut:<id>`, `event:<id>`. */
  selected: ReadonlySet<string>
}

/** A diamond: a square on its corner, which is what every sheet draws a key as. */
function paintKey(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  reach: number,
  colour: string,
): void {
  context.fillStyle = colour
  context.beginPath()
  context.moveTo(x, y - reach)
  context.lineTo(x + reach, y)
  context.lineTo(x, y + reach)
  context.lineTo(x - reach, y)
  context.closePath()
  context.fill()
}

/** Half a diamond's diagonal on that row; the master rows draw no diamond. */
export function reachOf(row: SequenceRow): number {
  if (row.kind === 'binding') return KEY_REACH
  return row.kind === 'track' ? CHANNEL_REACH : 0
}

/** The picked keys, by track: the instants each has picked. */
type PickedKeys = ReadonlyMap<string, ReadonlySet<Us>>

/** The selection's keys read once a paint, rather than a string built for every key drawn. */
function pickedKeys(selected: ReadonlySet<string>): PickedKeys {
  const picked = new Map<string, Set<Us>>()
  for (const id of selected) {
    const parts = keyRefParts(id)
    if (!parts) continue
    const times = picked.get(parts.trackId) ?? new Set<Us>()
    picked.set(parts.trackId, times.add(parts.time))
  }
  return picked
}

/** The picked instants among a row's tracks: its own, or all of its binding's. */
function pickedOn(row: SequenceRow, picked: PickedKeys): ReadonlySet<Us> | null {
  const sets = tracksOfRow(row).flatMap(track => picked.get(track.id) ?? [])
  if (sets.length <= 1) return sets[0] ?? null
  return new Set(sets.flatMap(times => [...times]))
}

export function paintSequence(
  context: CanvasRenderingContext2D,
  paint: SequencePaint,
  size: Size,
): void {
  const palette = readPalette()
  const picked = pickedKeys(paint.selected)
  context.clearRect(0, 0, size.width, size.height)

  for (const { item: row, offset } of placeRows(paint.rows)) {
    const top = RULER_HEIGHT + offset - paint.viewport.scrollTop
    if (top > size.height || top + row.height < RULER_HEIGHT) continue
    paintRow(context, row, top, size.width, paint, palette, picked)
  }

  paintRuler(context, {
    viewport: paint.viewport,
    width: size.width,
    fps: paint.fps,
    style: readRulerStyle(),
  })

  // The playback range, marked at both ends the way ADS marks where a band stops.
  for (const edge of paint.start > 0 ? [paint.start, paint.end] : [paint.end])
    paintBandEnd(context, {
      end: edge,
      viewport: paint.viewport,
      width: size.width,
      height: size.height,
      colour: palette.muted,
    })
}

/** The head: a one-pixel rule the full height, where the time falls in the view. */
function paintPlayhead(
  context: CanvasRenderingContext2D,
  time: Us,
  viewport: Viewport,
  size: Size,
  colour: string,
): void {
  // The half pixel is what keeps a one-pixel rule from being drawn across two.
  const x = Math.round(timeToX(time, viewport)) + 0.5
  if (x < 0 || x > size.width) return

  context.fillStyle = colour
  context.fillRect(x, 0, 1, size.height)
}

/**
 * The head on a layer of its own above the band: it moves every frame while a sequence plays,
 * and painting the rows, keys and ruler again under it is thousands of draws for one line.
 */
export function paintSequenceHead(
  context: CanvasRenderingContext2D,
  playhead: Us,
  viewport: Viewport,
  size: Size,
): void {
  context.clearRect(0, 0, size.width, size.height)
  paintPlayhead(context, playhead, viewport, size, readPalette().playhead)
}

function paintRow(
  context: CanvasRenderingContext2D,
  row: SequenceRow,
  top: number,
  width: number,
  paint: SequencePaint,
  palette: Palette,
  picked: PickedKeys,
): void {
  context.fillStyle = row.kind === 'track' || row.kind === 'animLane' ? palette.rowAlt : palette.row
  context.fillRect(0, top, width, row.height)
  context.fillStyle = palette.border
  context.fillRect(0, top + row.height - 1, width, 1)

  if (row.kind === 'cuts' || row.kind === 'clips') {
    const kind = row.kind === 'cuts' ? 'cut' : row.id
    for (const bar of row.bars) paintBar(context, bar, kind, top, row.height, paint, palette)
    return
  }
  if (row.kind === 'animLane') {
    for (const bar of row.bars) {
      paintBar(context, bar, 'anim', top, row.height, paint, palette)
      paintFades(context, bar, top, row.height, paint.viewport, palette)
    }
    return
  }
  if (row.kind === 'events') {
    for (const event of row.events) {
      const id = clipRef('event', event.id)
      paintFlag(context, event.at, event.name, top, row.height, paint, palette, id)
    }
    return
  }

  const { keys } = row
  const middle = top + row.height / 2
  const reach = reachOf(row)
  const chosen = pickedOn(row, picked)
  // From the first key in view: a camera keyed every frame is thousands of keys off screen.
  const first = lastAtOrBefore(keys.length, at => keys[at] ?? 0, xToTime(-reach, paint.viewport))
  let column = Number.NaN
  for (let index = first; index < keys.length; index += 1) {
    const time = keys[index] ?? 0
    const x = timeToX(time, paint.viewport)
    if (x > width + reach) break
    if (x < -reach) continue
    const on = chosen?.has(time) ?? false
    // One diamond a pixel: keys closer than that are drawn over each other, a picked one on top.
    if (!on && Math.round(x) === column) continue
    column = Math.round(x)
    paintKey(context, x, middle, reach, on ? palette.keySelected : palette.key)
  }
}

/**
 * A bar of the band — a camera cut, a clip of a lane — as the montage draws a clip: ADS paints its
 * camera shots with the montage's own fill, grips and name, and so does this band. Picked or not
 * under the id the selection knows it by.
 */
function paintBar(
  context: CanvasRenderingContext2D,
  bar: ClipBar,
  kind: ClipKind,
  top: number,
  height: number,
  paint: SequencePaint,
  palette: Palette,
): void {
  const { viewport } = paint
  const chosen = paint.selected.has(clipRef(kind, bar.id))
  const left = timeToX(bar.start, viewport)
  // Never nothing: a cut shorter than a pixel still has to be visible enough to grab.
  const right = Math.max(left + 1, timeToX(bar.start + bar.duration, viewport))
  const box = { top: top + CLIP_INSET, height: height - CLIP_INSET * 2 - 1 }

  context.fillStyle = chosen ? palette.blockPicked : palette.block
  context.fillRect(left, box.top, right - left, box.height)
  if (edgeGrab(right - left) >= EDGE_BAR_WIDTH) {
    context.fillStyle = palette.blockEdge
    context.fillRect(left, box.top, EDGE_BAR_WIDTH, box.height)
    context.fillRect(right - EDGE_BAR_WIDTH, box.top, EDGE_BAR_WIDTH, box.height)
  }
  if (right - left < LABEL_MIN) return

  context.save()
  context.beginPath()
  context.rect(left + LABEL_PAD, box.top, right - left - LABEL_PAD * 2, box.height)
  context.clip()
  context.fillStyle = palette.blockLabel
  context.font = palette.blockFont
  context.textBaseline = 'middle'
  context.fillText(bar.name, left + LABEL_PAD, box.top + box.height / 2)
  context.restore()
}

/**
 * A section's blends, drawn as the wedge they take from its bar — the montage's `paintFades`: a
 * blend nobody can see is a blend nobody remembers setting.
 */
function paintFades(
  context: CanvasRenderingContext2D,
  bar: { start: Us; duration: Us; fadeIn: Us; fadeOut: Us },
  top: number,
  height: number,
  viewport: Viewport,
  palette: Palette,
): void {
  const box = { top: top + CLIP_INSET, bottom: top + height - CLIP_INSET - 1 }
  const left = timeToX(bar.start, viewport)
  const right = timeToX(bar.start + bar.duration, viewport)
  context.fillStyle = palette.rowAlt
  if (bar.fadeIn > 0) {
    context.beginPath()
    context.moveTo(left, box.top)
    context.lineTo(timeToX(bar.start + bar.fadeIn, viewport), box.top)
    context.lineTo(left, box.bottom)
    context.fill()
  }
  if (bar.fadeOut > 0) {
    context.beginPath()
    context.moveTo(timeToX(bar.start + bar.duration - bar.fadeOut, viewport), box.top)
    context.lineTo(right, box.top)
    context.lineTo(right, box.bottom)
    context.fill()
  }
}

/** An event: a rule down its line, a flag at the top, its name beside it. */
function paintFlag(
  context: CanvasRenderingContext2D,
  at: Us,
  name: string,
  top: number,
  height: number,
  paint: SequencePaint,
  palette: Palette,
  id: string,
): void {
  const x = Math.round(timeToX(at, paint.viewport))
  const colour = paint.selected.has(id) ? palette.keySelected : palette.key
  context.fillStyle = colour
  context.fillRect(x, top + CLIP_INSET, 1, height - CLIP_INSET * 2)
  context.beginPath()
  context.moveTo(x, top + CLIP_INSET)
  context.lineTo(x + EVENT_REACH * 2, top + CLIP_INSET + EVENT_REACH)
  context.lineTo(x, top + CLIP_INSET + EVENT_REACH * 2)
  context.closePath()
  context.fill()
  context.fillStyle = palette.blockLabel
  context.font = palette.blockFont
  context.textBaseline = 'middle'
  context.fillText(name, x + EVENT_REACH * 2 + 2, top + height / 2)
}
