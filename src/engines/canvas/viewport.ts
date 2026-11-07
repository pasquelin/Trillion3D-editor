import { clamp } from '@shared/numeric'
import type { Point, Size } from '../core/geometry'

/**
 * Where a page sits on screen — AI Desktop Studio's canvas viewport (`engines/canvas/viewport.ts`),
 * the part the interface editor and the image viewer zoom and frame with. `x` and `y` are the
 * screen position of the page's top-left corner in CSS pixels; `scale` is how many screen pixels
 * one page pixel takes.
 *
 * Session state, not document state: it is never serialized, and ⌘Z does not give a zoom back.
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

export function sameViewport(a: Viewport, b: Viewport): boolean {
  return a.x === b.x && a.y === b.y && a.scale === b.scale
}

export function clampCanvasScale(scale: number): number {
  if (!Number.isFinite(scale)) return 1
  return clamp(scale, CANVAS_MIN_SCALE, CANVAS_MAX_SCALE)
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

/** The whole document visible and centred — never magnified. */
export function fitTo(document: Size, host: Size): Viewport {
  const width = Math.max(1, host.width - FIT_PADDING * 2)
  const height = Math.max(1, host.height - FIT_PADDING * 2)
  const room = Math.min(width / Math.max(1, document.width), height / Math.max(1, document.height))
  return centerOn(document, host, clampCanvasScale(Math.min(1, room)))
}

/** Same framing as `fitTo`, at a scale the caller chose — ⌘1 lands here. */
export function centerOn(document: Size, host: Size, scale: number): Viewport {
  const next = clampCanvasScale(scale)
  return {
    scale: next,
    x: Math.round((host.width - document.width * next) / 2),
    y: Math.round((host.height - document.height * next) / 2),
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
  return ZOOM_STOPS.find(stop => stop > scale + EPSILON) ?? ZOOM_STOPS.at(-1) ?? CANVAS_MAX_SCALE
}

export function previousZoom(scale: number): number {
  return ZOOM_STOPS.findLast(stop => stop < scale - EPSILON) ?? ZOOM_STOPS[0] ?? CANVAS_MIN_SCALE
}
