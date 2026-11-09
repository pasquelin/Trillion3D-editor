import { clamp } from '@shared/numeric'
import type { PixelLayer, Rect } from './canvasState'
import type { Point, Size } from '../core/geometry'

/**
 * Where the document sits on screen. `x` and `y` are the screen position of the document's
 * top-left corner in CSS pixels; `scale` is how many screen pixels one document pixel takes.
 *
 * Session state, not document state: it is never serialized with the canvas, and ⌘Z does not
 * give a zoom back.
 */
export type Viewport = { x: number; y: number; scale: number }

/** Below 2% a 4096² document is a smear; above 64 a pixel fills a quarter of the screen. */
export const CANVAS_MIN_SCALE = 0.02
export const CANVAS_MAX_SCALE = 64

/** Breathing room around a fitted document, so its edge never touches the panel's. */
const FIT_PADDING = 24

/** How much wheel travel doubles the zoom: a pinch moves every canvas of the editor alike. */
export const WHEEL_PER_DOUBLING = 250

export const IDENTITY_VIEWPORT: Viewport = { x: 0, y: 0, scale: 1 }

/**
 * Everything about how a document is looked at rather than what it holds. Kept out of
 * `CanvasState` deliberately: none of it belongs in a saved file, and none of it belongs in the
 * undo stack — ⌘Z after a pan has to give a brush stroke back, not a scroll position.
 */
export type CanvasView = {
  viewport: Viewport
  rulers: boolean
  guides: boolean
  snap: boolean
  /** The pixel grid, drawn once zoomed in far enough for one pixel to be told from the next. */
  grid: boolean
  /** The active layer's mask shown alone, in greys, in place of the picture. */
  maskAlone: boolean
  /**
   * How a float picture is shown (`CanvasState.depth`): its light scaled by 2^exposure, in stops,
   * then brought under 1 by `toneMap`. The screen's alone: no stored value moves. An ordinary
   * picture is shown as its bytes are.
   */
  exposure: number
  toneMap: ToneMap
}

/**
 * How light past 1 is brought onto the screen: cut at white (`clip`, each value as it is up to 1),
 * rolled off smoothly (`reinhard`, x / (1 + x)), or a film's curve (`aces`, its usual fit).
 */
export type ToneMap = 'clip' | 'reinhard' | 'aces'

export const TONE_MAPS: readonly ToneMap[] = ['clip', 'reinhard', 'aces']

/** The exposure a view of a float picture takes, in stops: the range of a camera's dial. */
export const VIEW_EXPOSURE = { min: -16, max: 16, step: 0.1 }

export const DEFAULT_VIEW: CanvasView = {
  viewport: IDENTITY_VIEWPORT,
  rulers: true,
  guides: true,
  snap: true,
  grid: true,
  maskAlone: false,
  exposure: 0,
  toneMap: 'clip',
}

export function sameViewport(a: Viewport, b: Viewport): boolean {
  return a.x === b.x && a.y === b.y && a.scale === b.scale
}

export function clampCanvasScale(scale: number): number {
  if (!Number.isFinite(scale)) return 1
  return clamp(scale, CANVAS_MIN_SCALE, CANVAS_MAX_SCALE)
}

/**
 * Half-pixel offset, or a one-pixel line spreads over two and comes out grey. Here rather than
 * with the painters: the overlay, the crop chrome and the grips all snap to the same grid, and
 * the convention belongs beside the screen-space maths it applies to.
 */
export function crisp(value: number): number {
  return Math.round(value) + 0.5
}

/** The same convention on a DEVICE pixel, for a hairline one device pixel wide. */
export function crispOn(value: number, resolution: number): number {
  return (Math.round(value * resolution) + 0.5) / resolution
}

export function toScreen(viewport: Viewport, point: Point): Point {
  return { x: point.x * viewport.scale + viewport.x, y: point.y * viewport.scale + viewport.y }
}

export function toDocument(viewport: Viewport, point: Point): Point {
  return { x: (point.x - viewport.x) / viewport.scale, y: (point.y - viewport.y) / viewport.scale }
}

/**
 * Zooms while keeping whatever sits under `anchor` exactly where it is. Anything else makes the
 * wheel feel like it is dragging the image away from the pointer.
 */
export function zoomCanvasAt(viewport: Viewport, scale: number, anchor: Point): Viewport {
  const next = clampCanvasScale(scale)
  const point = toDocument(viewport, anchor)
  return { scale: next, x: anchor.x - point.x * next, y: anchor.y - point.y * next }
}

/**
 * The whole document visible and centred — never magnified.
 *
 * `inset` is what the chrome eats off the top and left — the ruler bands. Without it a document
 * barely smaller than the panel is centred with its first rows under an opaque band, where they
 * cannot be seen and cannot be painted.
 */
export function fitTo(document: Size, host: Size, inset: number = 0): Viewport {
  const width = Math.max(1, host.width - inset - FIT_PADDING * 2)
  const height = Math.max(1, host.height - inset - FIT_PADDING * 2)
  const room = Math.min(width / Math.max(1, document.width), height / Math.max(1, document.height))
  return centerOn(document, host, clampCanvasScale(Math.min(1, room)), inset)
}

/** Where a picture of `source`'s size is laid in a document of `box`'s, as a layer's `fit` says. */
export const laidIn = (source: Size, box: Size, fit: PixelLayer['fit']): Rect =>
  typeof fit === 'object'
    ? { ...fit }
    : fit === 'fill'
      ? { x: 0, y: 0, width: box.width, height: box.height }
      : containIn(source, box, fit !== false)

/**
 * A picture laid inside a box, centred, shrunk to fit but never magnified — the rule `fitTo`
 * keeps for a photograph, in document units rather than screen ones. Magnifying an imported picture to fill the
 * canvas would blur it on arrival, with no way back to its own pixels. `shrink` false keeps it at
 * its own size, centred, what passes the box cut away.
 */
export function containIn(source: Size, box: Size, shrink = true): Rect {
  const scale = shrink
    ? Math.min(1, box.width / Math.max(1, source.width), box.height / Math.max(1, source.height))
    : 1
  const width = source.width * scale
  const height = source.height * scale

  return {
    x: Math.round((box.width - width) / 2),
    y: Math.round((box.height - height) / 2),
    width,
    height,
  }
}

/** Same framing as `fitTo`, at a scale the caller chose — ⌘1 lands here. */
export function centerOn(document: Size, host: Size, scale: number, inset: number = 0): Viewport {
  const next = clampCanvasScale(scale)
  return {
    scale: next,
    x: inset + Math.round((host.width - inset - document.width * next) / 2),
    y: inset + Math.round((host.height - inset - document.height * next) / 2),
  }
}

/**
 * The stops ⌘+ and ⌘− walk through. Photoshop's own ladder: doubling every step above 100% and
 * halving below it, with the odd stop in between where the eye needs one.
 */
const ZOOM_STOPS: readonly number[] = [
  0.02, 0.03, 0.05, 0.0625, 0.0833, 0.125, 0.1667, 0.25, 0.3333, 0.5, 0.6667, 1, 1.5, 2, 3, 4, 5, 6,
  8, 12, 16, 24, 32, 48, 64,
]

/** A hair of tolerance, or a scale of 0.9999999 walks up to the stop it already sits on. */
const EPSILON = 1e-6

export function nextZoom(scale: number): number {
  // The ladder's own top, not the canvas bound: a ladder that ended elsewhere would put a step
  // off itself, and the next step back would jump.
  return ZOOM_STOPS.find(stop => stop > scale + EPSILON) ?? ZOOM_STOPS.at(-1) ?? CANVAS_MAX_SCALE
}

export function previousZoom(scale: number): number {
  return ZOOM_STOPS.findLast(stop => stop < scale - EPSILON) ?? ZOOM_STOPS[0] ?? CANVAS_MIN_SCALE
}

/** The four ways the zoom bar, the keys and an agent move a view. */
export type ZoomStep = 'in' | 'out' | 'fit' | 'actual'

/**
 * A view moved one way: in or out by one stop around the middle of what is seen — a key has no
 * pointer to zoom towards, and the middle of the panel is not the middle of the view when the
 * rulers' `inset` takes a bite out of it —, the whole document fitted, or one document pixel per
 * screen pixel, centred: what ⌘1 means in every editor.
 */
export function zoomedViewport(
  step: ZoomStep,
  viewport: Viewport,
  document: Size,
  host: Size,
  inset: number = 0,
): Viewport {
  if (step === 'fit') return fitTo(document, host, inset)
  if (step === 'actual') return centerOn(document, host, 1, inset)
  const middle = { x: (inset + host.width) / 2, y: (inset + host.height) / 2 }
  const scale = step === 'in' ? nextZoom(viewport.scale) : previousZoom(viewport.scale)
  return zoomCanvasAt(viewport, scale, middle)
}

/**
 * The rectangle of the document that is currently on screen, in document coordinates. Rulers and
 * grids draw from it rather than walking the whole document: at 2% a 4096² canvas would emit
 * thousands of ticks nobody can see.
 */
export function visibleRect(viewport: Viewport, host: Size): Rect {
  const start = toDocument(viewport, { x: 0, y: 0 })
  const end = toDocument(viewport, { x: host.width, y: host.height })
  return { x: start.x, y: start.y, width: end.x - start.x, height: end.y - start.y }
}
