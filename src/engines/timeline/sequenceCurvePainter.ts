/**
 * The Sequencer's curve editor, painted — the Curve Editor on one track: each channel as the
 * curve the game plays, sampled per pixel from the same evaluation (`sequenceCurve.ts`), its keys
 * as squares, the picked key's tangent handles, the value axis in the words Details reads the
 * field with, the ruler shared with the band — its head on a
 * layer of its own above, as the band's (`paintSequenceHead`). In the absolute view every channel
 * shares one value scale; in the normalized view each channel fills the height on its own, as a
 * « Normalized » view does.
 */
import { SECOND, type Us } from '@shared/domain/time'
import type { HandleSide, SequenceChannel, SequenceKey, SequenceTrack } from '@/model/sequence'
import { valueAt } from '@/runtime/sequenceCurve'
import { paintRuler, readRulerStyle } from './ruler'
import { RULER_HEIGHT, timeToX, xToTime, type Viewport } from './timelineGeometry'
import { memoPalette, rootColour } from '../core/palette'
import type { Point, Size } from '../core/geometry'

/** Room above and below the curves, so a key at the extreme is not cut by the edge. */
const PAD = 16
/** Half the side of a key's square, and how far from it a press still takes it. */
const KEY_HALF = 3
const KEY_GRAB = 6
/** How long a tangent handle is drawn, in pixels, whatever its slope. */
const HANDLE_LENGTH = 40
const HANDLE_RADIUS = 3

/** How many points of the visible span a scale reads, keys aside: enough for a curve's bulge. */
const SAMPLES = 64

type Palette = {
  background: string
  grid: string
  key: string
  keySelected: string
  channels: readonly string[]
}

const readPalette = memoPalette((): Palette => ({
  background: rootColour('--color-panel'),
  grid: rootColour('--color-border'),
  key: rootColour('--color-text'),
  keySelected: rootColour('--color-accent'),
  // X, Y and Z as the gizmo and the fields draw them; red, green and blue are the same three.
  channels: [
    rootColour('--color-axis-x'),
    rootColour('--color-axis-y'),
    rootColour('--color-axis-z'),
  ],
}))

/** What the view's height spans: every key and the curve between them, never a flat zero span. */
export type ValueRange = { low: number; high: number }

/** What one channel's height spans: its keys, and the curve drawn between `from` and `to`. */
function spanOf(channel: SequenceChannel, from: Us, to: Us) {
  const keys = channel.keys
  let low = Number.POSITIVE_INFINITY
  let high = Number.NEGATIVE_INFINITY
  for (const key of keys) {
    low = Math.min(low, key.value)
    high = Math.max(high, key.value)
  }
  for (let step = 0; keys.length > 0 && step <= SAMPLES; step += 1) {
    const value = valueAt(keys, from + ((to - from) * step) / SAMPLES, channel)
    if (value === undefined) continue
    low = Math.min(low, value)
    high = Math.max(high, value)
  }
  return { low, high }
}

const settled = ({ low, high }: ValueRange): ValueRange => {
  if (!Number.isFinite(low)) return { low: 0, high: 1 }
  return high - low < 1e-6 ? { low: low - 0.5, high: high + 0.5 } : { low, high }
}

/** One scale for every channel: the absolute view. */
export function valueRange(track: SequenceTrack, from: Us, to: Us): ValueRange {
  const spans = track.channels.map(channel => spanOf(channel, from, to))
  return settled({
    low: Math.min(...spans.map(span => span.low)),
    high: Math.max(...spans.map(span => span.high)),
  })
}

/** The scale of each channel: the shared one, or each its own in the normalized view. */
export function channelRanges(
  track: SequenceTrack,
  from: Us,
  to: Us,
  normalized: boolean,
): ValueRange[] {
  if (!normalized) {
    const shared = valueRange(track, from, to)
    return track.channels.map(() => shared)
  }
  return track.channels.map(channel => settled(spanOf(channel, from, to)))
}

const yOf = (value: number, range: ValueRange, size: Size) =>
  RULER_HEIGHT +
  PAD +
  ((range.high - value) / (range.high - range.low)) * (size.height - RULER_HEIGHT - PAD * 2)

/** Pixels per unit of value on that scale: what turns a slope into a direction on screen. */
const pixelsPerValue = (range: ValueRange, size: Size) =>
  (size.height - RULER_HEIGHT - PAD * 2) / (range.high - range.low)

/** The value under a height of the view: what a key dragged there takes. */
export function valueOfY(y: number, range: ValueRange, size: Size): number {
  const share = (y - RULER_HEIGHT - PAD) / Math.max(1, size.height - RULER_HEIGHT - PAD * 2)
  return range.high - share * (range.high - range.low)
}

export type CurveKeyRef = { channel: number; time: Us }

/**
 * How the value axis reads a track's values, in the words its field's row in Details shows it
 * with: an option of an enum by its name at each rank in view, any other value times `factor` —
 * degrees for an angle the engine counts in radians —, written by `format` with `digits` decimals
 * at most and its unit.
 */
export type ValueWords = {
  options?: readonly string[]
  factor: number
  format: (shown: number, digits: number) => string
}

/** Value marks never crowd below this, in pixels. */
const MARK_SPACING = 32

/** The step between two marks: a 1, 2 or 5 of a power of ten, at least `least`. */
function markStep(least: number): number {
  const power = 10 ** Math.floor(Math.log10(least))
  return [1, 2, 5, 10].map(factor => factor * power).find(step => step >= least) ?? 10 * power
}

/** The value axis over `range`: each mark's height and what it reads, in `words`. */
export function valueMarks(
  range: ValueRange,
  size: Size,
  words: ValueWords,
): { y: number; label: string }[] {
  const { options, factor, format } = words
  if (options) {
    const first = Math.max(0, Math.ceil(range.low))
    const last = Math.min(options.length - 1, Math.floor(range.high))
    return options
      .slice(first, last + 1)
      .map((option, at) => ({ y: yOf(first + at, range, size), label: option }))
  }
  const step = markStep(MARK_SPACING / (pixelsPerValue(range, size) / factor))
  const digits = Math.max(0, -Math.floor(Math.log10(step)))
  const marks: { y: number; label: string }[] = []
  // Counted in whole steps from zero: added up, a step of 0.1 drifts off its own marks.
  for (let at = Math.ceil((range.low * factor) / step); at * step <= range.high * factor; at += 1)
    marks.push({ y: yOf((at * step) / factor, range, size), label: format(at * step + 0, digits) })
  return marks
}

/** Where a key's two handles end on screen: along its slopes, a fixed length from it. */
export function handlesOf(
  key: SequenceKey,
  range: ValueRange,
  viewport: Viewport,
  size: Size,
): { key: Point; arrive: Point; leave: Point } {
  const centre = { x: timeToX(key.time, viewport), y: yOf(key.value, range, size) }
  const perSecond = viewport.scale * SECOND
  const along = (slope: number, side: -1 | 1): Point => {
    // A slope in value per second, as a direction in pixels: y grows downwards.
    const dx = perSecond
    const dy = -slope * pixelsPerValue(range, size)
    const length = Math.hypot(dx, dy) || 1
    return {
      x: centre.x + (side * dx * HANDLE_LENGTH) / length,
      y: centre.y + (side * dy * HANDLE_LENGTH) / length,
    }
  }
  return { key: centre, arrive: along(key.arrive, -1), leave: along(key.leave, 1) }
}

/** The slope a handle dragged to `point` gives its key, in value per second. */
export function slopeOfHandle(
  key: SequenceKey,
  point: Point,
  side: HandleSide,
  range: ValueRange,
  viewport: Viewport,
  size: Size,
): number {
  const centre = { x: timeToX(key.time, viewport), y: yOf(key.value, range, size) }
  const dx = (point.x - centre.x) * (side === 'arrive' ? -1 : 1)
  const dy = (point.y - centre.y) * (side === 'arrive' ? -1 : 1)
  // A handle pulled past its key is held a pixel short of vertical: the slope stays finite.
  const seconds = Math.max(1, dx) / (viewport.scale * SECOND)
  return -dy / pixelsPerValue(range, size) / seconds
}

type CurvePaint = {
  track: SequenceTrack
  viewport: Viewport
  fps: number
  ranges: readonly ValueRange[]
  /** The key picked, drawn in the accent with its handles when it is a cubic one. */
  picked: CurveKeyRef | null
  /** How the value axis reads. */
  words: ValueWords
}

/** How far from the view's start edge a mark's words stand, and above its line. */
const MARK_INSET = 4

const channelColour = (palette: Palette, track: SequenceTrack, index: number) =>
  track.channels.length === 1
    ? palette.keySelected
    : (palette.channels[index % palette.channels.length] ?? palette.key)

export function paintCurves(context: CanvasRenderingContext2D, paint: CurvePaint, size: Size) {
  const palette = readPalette()
  context.clearRect(0, 0, size.width, size.height)
  context.fillStyle = palette.background
  context.fillRect(0, RULER_HEIGHT, size.width, size.height - RULER_HEIGHT)

  // On a shared scale, the value axis — what a rotation or a slope is read against —: a line at
  // each mark, its value in the field's own words.
  const shared = paint.ranges[0]
  if (shared && paint.ranges.every(range => range === shared)) {
    const ruler = readRulerStyle()
    context.font = ruler.font
    context.textBaseline = 'bottom'
    for (const mark of valueMarks(shared, size, paint.words)) {
      context.fillStyle = palette.grid
      context.fillRect(0, Math.round(mark.y), size.width, 1)
      context.fillStyle = ruler.text
      context.fillText(mark.label, MARK_INSET, mark.y - 1)
    }
  }

  paint.track.channels.forEach((channel, index) => {
    const range = paint.ranges[index]
    if (channel.keys.length === 0 || !range) return
    context.strokeStyle = channelColour(palette, paint.track, index)
    context.lineWidth = 1.5
    context.beginPath()
    // Where the channel gives no value (an extrapolation of `none`) the line stops: a gap, not 0.
    let drawing = false
    for (let x = 0; x <= size.width; x += 2) {
      const value = valueAt(channel.keys, xToTime(x, paint.viewport), channel)
      if (value === undefined) {
        drawing = false
        continue
      }
      const y = yOf(value, range, size)
      if (drawing) context.lineTo(x, y)
      else context.moveTo(x, y)
      drawing = true
    }
    context.stroke()
    for (const key of channel.keys) {
      const x = timeToX(key.time, paint.viewport)
      if (x < -KEY_HALF || x > size.width + KEY_HALF) continue
      const chosen = paint.picked?.channel === index && paint.picked.time === key.time
      if (chosen && key.interpolation === 'cubic') paintHandles(context, key, range, paint, size)
      context.fillStyle = chosen ? palette.keySelected : palette.key
      const y = yOf(key.value, range, size)
      context.fillRect(x - KEY_HALF, y - KEY_HALF, KEY_HALF * 2, KEY_HALF * 2)
    }
  })

  paintRuler(context, {
    viewport: paint.viewport,
    width: size.width,
    fps: paint.fps,
    style: readRulerStyle(),
  })
}

function paintHandles(
  context: CanvasRenderingContext2D,
  key: SequenceKey,
  range: ValueRange,
  paint: CurvePaint,
  size: Size,
) {
  const palette = readPalette()
  const points = handlesOf(key, range, paint.viewport, size)
  context.strokeStyle = palette.key
  context.fillStyle = palette.key
  context.lineWidth = 1
  for (const end of [points.arrive, points.leave]) {
    context.beginPath()
    context.moveTo(points.key.x, points.key.y)
    context.lineTo(end.x, end.y)
    context.stroke()
    context.beginPath()
    context.arc(end.x, end.y, HANDLE_RADIUS, 0, Math.PI * 2)
    context.fill()
  }
}

type CurveHit =
  | { kind: 'ruler'; time: Us }
  | { kind: 'key'; channel: number; time: Us }
  | { kind: 'handle'; side: HandleSide; channel: number; time: Us }
  | null

/** What a press lands on: the ruler, the picked key's handles, or the nearest key in reach. */
export function hitCurves(
  paint: Pick<CurvePaint, 'track' | 'viewport' | 'ranges' | 'picked'>,
  size: Size,
  point: Point,
): CurveHit {
  const { track, viewport, ranges, picked } = paint
  if (point.y < RULER_HEIGHT)
    return { kind: 'ruler', time: Math.max(0, xToTime(point.x, viewport)) }
  const pickedKey = picked
    ? track.channels[picked.channel]?.keys.find(key => key.time === picked.time)
    : undefined
  const pickedRange = picked ? ranges[picked.channel] : undefined
  if (picked && pickedKey?.interpolation === 'cubic' && pickedRange) {
    const handles = handlesOf(pickedKey, pickedRange, viewport, size)
    for (const side of ['arrive', 'leave'] satisfies HandleSide[])
      if (Math.hypot(handles[side].x - point.x, handles[side].y - point.y) <= KEY_GRAB)
        return { kind: 'handle', side, ...picked }
  }
  let best: { channel: number; time: Us; distance: number } | null = null
  for (const [index, channel] of track.channels.entries()) {
    const range = ranges[index]
    if (!range) continue
    for (const key of channel.keys) {
      const distance = Math.hypot(
        timeToX(key.time, viewport) - point.x,
        yOf(key.value, range, size) - point.y,
      )
      if (distance <= KEY_GRAB && (!best || distance < best.distance))
        best = { channel: index, time: key.time, distance }
    }
  }
  return best ? { kind: 'key', channel: best.channel, time: best.time } : null
}
