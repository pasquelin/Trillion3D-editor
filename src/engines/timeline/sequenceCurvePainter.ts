/**
 * The Sequence editor's curve editor, painted — the Curve Editor on one track: each channel as the
 * curve the game plays, sampled per pixel from the same evaluation (`sequenceCurve.ts`), its keys
 * as squares, the picked key's tangent handles, the value axis in the words Details reads the
 * field with, the ruler shared with the band — its head on a
 * layer of its own above, as the band's (`paintSequenceHead`). The reference's three views: in the
 * absolute one every channel shares one value scale; in the stacked one each channel keyed has a
 * lane of its own, top to bottom, its curve filling it on its own scale; in the normalized one each
 * channel fills the whole height on its own scale, the curves over one another.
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
/** A stacked lane's pads take at most a quarter of its height each: a short lane keeps its curve. */
const LANE_PADS = 4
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

/** How the Curve Editor lays a track's channels out: the reference editor's three views. */
export type CurveView = 'absolute' | 'stacked' | 'normalized'

export const CURVE_VIEWS: readonly CurveView[] = ['absolute', 'stacked', 'normalized']

/** What the view's height spans: every key and the curve between them, never a flat zero span. */
export type ValueRange = { low: number; high: number }

/**
 * Where a channel is drawn: its range over a band of the view's height, from `top` to `bottom` —
 * the whole height under the ruler, or the channel's lane in the stacked view —, `pad` kept inside
 * at both ends so a key at the extreme is not cut by the edge.
 */
export type ValueScale = ValueRange & { top: number; bottom: number; pad: number }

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

/**
 * Where each channel of `track` is drawn in a view `height` tall, its value scale fitted to what it
 * shows between `from` and `to`: all on the one shared scale (absolute), each on its own over the
 * whole height (normalized) or in its own lane (stacked) — a lane per channel keyed, in the
 * channels' order, sharing the height; a channel without a key takes none.
 */
export function channelScales(
  track: SequenceTrack,
  from: Us,
  to: Us,
  view: CurveView,
  height: number,
): ValueScale[] {
  const whole = (range: ValueRange): ValueScale => ({
    ...range,
    top: RULER_HEIGHT,
    bottom: height,
    pad: PAD,
  })
  if (view === 'absolute') {
    const shared = whole(valueRange(track, from, to))
    return track.channels.map(() => shared)
  }
  if (view === 'normalized')
    return track.channels.map(channel => whole(settled(spanOf(channel, from, to))))
  const lanes = track.channels.filter(channel => channel.keys.length > 0).length
  const tall = (height - RULER_HEIGHT) / Math.max(1, lanes)
  const pad = Math.min(PAD, tall / LANE_PADS)
  let lane = 0
  return track.channels.map(channel => {
    const top = RULER_HEIGHT + lane * tall
    if (channel.keys.length > 0) lane += 1
    return { ...settled(spanOf(channel, from, to)), top, bottom: top + tall, pad }
  })
}

/** The height of the curve's band inside its scale's pads. */
const spanOfScale = (scale: ValueScale) => scale.bottom - scale.top - scale.pad * 2

const yOf = (value: number, scale: ValueScale) =>
  scale.top + scale.pad + ((scale.high - value) / (scale.high - scale.low)) * spanOfScale(scale)

/** Pixels per unit of value on that scale: what turns a slope into a direction on screen. */
const pixelsPerValue = (scale: ValueScale) => spanOfScale(scale) / (scale.high - scale.low)

/** The value under a height of the view on that scale: what a key dragged there takes. */
export function valueOfY(y: number, scale: ValueScale): number {
  const share = (y - scale.top - scale.pad) / Math.max(1, spanOfScale(scale))
  return scale.high - share * (scale.high - scale.low)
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

/** The value axis on `scale`: each mark's height and what it reads, in `words`. */
export function valueMarks(scale: ValueScale, words: ValueWords): { y: number; label: string }[] {
  const { options, factor, format } = words
  if (options) {
    const first = Math.max(0, Math.ceil(scale.low))
    const last = Math.min(options.length - 1, Math.floor(scale.high))
    return options
      .slice(first, last + 1)
      .map((option, at) => ({ y: yOf(first + at, scale), label: option }))
  }
  const step = markStep(MARK_SPACING / (pixelsPerValue(scale) / factor))
  // Counted in whole steps from zero: added up, a step of 0.1 drifts off its own marks.
  const first = Math.ceil((scale.low * factor) / step)
  const last = Math.floor((scale.high * factor) / step)
  // None on a scale with no room (an endless step), where whole steps no longer tell two marks
  // apart (keys near 5e9 a few ulps apart: a step added moves nothing), nor more than the height
  // holds: a count, never a loop without end.
  const most = (scale.bottom - scale.top) / MARK_SPACING + 2
  const counted = Number.isFinite(step) && Number.isSafeInteger(first) && Number.isSafeInteger(last)
  if (!counted || last - first + 1 > most) return []
  const digits = Math.max(0, -Math.floor(Math.log10(step)))
  const marks: { y: number; label: string }[] = []
  for (let at = first; at <= last; at += 1)
    marks.push({ y: yOf((at * step) / factor, scale), label: format(at * step + 0, digits) })
  return marks
}

/** Where a key's two handles end on screen: along its slopes, a fixed length from it. */
export function handlesOf(
  key: SequenceKey,
  scale: ValueScale,
  viewport: Viewport,
): { key: Point; arrive: Point; leave: Point } {
  const centre = { x: timeToX(key.time, viewport), y: yOf(key.value, scale) }
  const perSecond = viewport.scale * SECOND
  const along = (slope: number, side: -1 | 1): Point => {
    // A slope in value per second, as a direction in pixels: y grows downwards.
    const dx = perSecond
    const dy = -slope * pixelsPerValue(scale)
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
  scale: ValueScale,
  viewport: Viewport,
): number {
  const centre = { x: timeToX(key.time, viewport), y: yOf(key.value, scale) }
  const dx = (point.x - centre.x) * (side === 'arrive' ? -1 : 1)
  const dy = (point.y - centre.y) * (side === 'arrive' ? -1 : 1)
  // A handle pulled past its key is held a pixel short of vertical: the slope stays finite.
  const seconds = Math.max(1, dx) / (viewport.scale * SECOND)
  return -dy / pixelsPerValue(scale) / seconds
}

type CurvePaint = {
  track: SequenceTrack
  viewport: Viewport
  fps: number
  view: CurveView
  /** Each channel's (`channelScales`). */
  scales: readonly ValueScale[]
  /** The key picked, drawn in the accent with its handles when it is a cubic one. */
  picked: CurveKeyRef | null
  /** How the value axis reads. */
  words: ValueWords
  /** What each channel is called, at the start of its lane in the stacked view. */
  labels: readonly string[]
}

/** How far from the view's start edge a mark's words stand, and above its line. */
const MARK_INSET = 4
/** How far below its lane's top edge a channel's name stands. */
const LABEL_INSET = 2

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
  // each mark, its value in the field's own words. A stacked lane, as the reference's, reads none:
  // its curve fills it on its own scale, its name says what it is.
  const shared = paint.scales[0]
  if (paint.view !== 'stacked' && shared && paint.scales.every(scale => scale === shared)) {
    const ruler = readRulerStyle()
    context.font = ruler.font
    context.textBaseline = 'bottom'
    for (const mark of valueMarks(shared, paint.words)) {
      context.fillStyle = palette.grid
      context.fillRect(0, Math.round(mark.y), size.width, 1)
      context.fillStyle = ruler.text
      context.fillText(mark.label, MARK_INSET, mark.y - 1)
    }
  }
  if (paint.view === 'stacked') paintLanes(context, paint, size)

  paint.track.channels.forEach((channel, index) => {
    const scale = paint.scales[index]
    if (channel.keys.length === 0 || !scale) return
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
      const y = yOf(value, scale)
      if (drawing) context.lineTo(x, y)
      else context.moveTo(x, y)
      drawing = true
    }
    context.stroke()
    for (const key of channel.keys) {
      const x = timeToX(key.time, paint.viewport)
      if (x < -KEY_HALF || x > size.width + KEY_HALF) continue
      const chosen = paint.picked?.channel === index && paint.picked.time === key.time
      if (chosen && key.interpolation === 'cubic') paintHandles(context, key, scale, paint)
      context.fillStyle = chosen ? palette.keySelected : palette.key
      const y = yOf(key.value, scale)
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

/**
 * The stacked view's lanes: a rule between two, and at each one's start the name of its channel, in
 * its curve's colour.
 */
function paintLanes(context: CanvasRenderingContext2D, paint: CurvePaint, size: Size) {
  const palette = readPalette()
  context.font = readRulerStyle().font
  context.textBaseline = 'top'
  paint.track.channels.forEach((channel, index) => {
    const lane = paint.scales[index]
    if (channel.keys.length === 0 || !lane) return
    if (lane.top > RULER_HEIGHT) {
      context.fillStyle = palette.grid
      context.fillRect(0, Math.round(lane.top), size.width, 1)
    }
    context.fillStyle = channelColour(palette, paint.track, index)
    context.fillText(paint.labels[index] ?? '', MARK_INSET, lane.top + LABEL_INSET)
  })
}

function paintHandles(
  context: CanvasRenderingContext2D,
  key: SequenceKey,
  scale: ValueScale,
  paint: CurvePaint,
) {
  const palette = readPalette()
  const points = handlesOf(key, scale, paint.viewport)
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

/**
 * What a press lands on: the ruler, the picked key's handles, or the nearest key in reach — each
 * channel's on its own scale, in its lane in the stacked view.
 */
export function hitCurves(
  paint: Pick<CurvePaint, 'track' | 'viewport' | 'scales' | 'picked'>,
  point: Point,
): CurveHit {
  const { track, viewport, scales, picked } = paint
  if (point.y < RULER_HEIGHT)
    return { kind: 'ruler', time: Math.max(0, xToTime(point.x, viewport)) }
  const pickedKey = picked
    ? track.channels[picked.channel]?.keys.find(key => key.time === picked.time)
    : undefined
  const pickedScale = picked ? scales[picked.channel] : undefined
  if (picked && pickedKey?.interpolation === 'cubic' && pickedScale) {
    const handles = handlesOf(pickedKey, pickedScale, viewport)
    for (const side of ['arrive', 'leave'] satisfies HandleSide[])
      if (Math.hypot(handles[side].x - point.x, handles[side].y - point.y) <= KEY_GRAB)
        return { kind: 'handle', side, ...picked }
  }
  let best: { channel: number; time: Us; distance: number } | null = null
  for (const [index, channel] of track.channels.entries()) {
    const scale = scales[index]
    if (!scale) continue
    for (const key of channel.keys) {
      const distance = Math.hypot(
        timeToX(key.time, viewport) - point.x,
        yOf(key.value, scale) - point.y,
      )
      if (distance <= KEY_GRAB && (!best || distance < best.distance))
        best = { channel: index, time: key.time, distance }
    }
  }
  return best ? { kind: 'key', channel: best.channel, time: best.time } : null
}
