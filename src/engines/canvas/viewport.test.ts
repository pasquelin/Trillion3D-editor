import { describe, expect, it } from 'vitest'
import {
  centerOn,
  clampCanvasScale,
  fitTo,
  CANVAS_MAX_SCALE,
  CANVAS_MIN_SCALE,
  nextZoom,
  previousZoom,
  toDocument,
  toScreen,
  zoomCanvasAt,
  type Viewport,
} from './viewport'

// AI Desktop Studio's `engines/canvas/viewport.test.ts`, for the part of the file the editor
// carries: the rulers' inset, the pixel ladder and the device-pixel snapping are not ported.
const VIEWPORT: Viewport = { x: 40, y: 20, scale: 2 }

describe('viewport', () => {
  it('maps a document point to the screen and back', () => {
    const screen = toScreen(VIEWPORT, { x: 10, y: 5 })

    expect(screen).toEqual({ x: 60, y: 30 })
    expect(toDocument(VIEWPORT, screen)).toEqual({ x: 10, y: 5 })
  })

  it('clamps a scale to what the renderer can show', () => {
    expect(clampCanvasScale(1000)).toBe(CANVAS_MAX_SCALE)
    expect(clampCanvasScale(0)).toBe(CANVAS_MIN_SCALE)
    expect(clampCanvasScale(Number.NaN)).toBe(1)
  })

  it('keeps the point under the anchor fixed while zooming', () => {
    const anchor = { x: 300, y: 180 }
    const before = toDocument(VIEWPORT, anchor)

    const zoomed = zoomCanvasAt(VIEWPORT, 8, anchor)

    expect(zoomed.scale).toBe(8)
    expect(toDocument(zoomed, anchor).x).toBeCloseTo(before.x)
    expect(toDocument(zoomed, anchor).y).toBeCloseTo(before.y)
  })

  it('fits a document inside the host with padding, centred', () => {
    const viewport = fitTo({ width: 1000, height: 500 }, { width: 548, height: 400 })

    expect(viewport.scale).toBeCloseTo(0.5)
    expect(viewport.x).toBe(24)
    expect(viewport.y).toBe(75)
  })

  it('never magnifies a small document to fit', () => {
    expect(fitTo({ width: 10, height: 10 }, { width: 800, height: 600 }).scale).toBe(1)
  })

  it('centres at an explicit scale', () => {
    expect(centerOn({ width: 100, height: 100 }, { width: 300, height: 300 }, 1)).toEqual({
      scale: 1,
      x: 100,
      y: 100,
    })
  })

  it('walks the zoom stops in both directions', () => {
    expect(nextZoom(1)).toBe(1.5)
    expect(previousZoom(1)).toBe(0.6667)
    expect(nextZoom(CANVAS_MAX_SCALE)).toBe(CANVAS_MAX_SCALE)
    expect(previousZoom(CANVAS_MIN_SCALE)).toBe(CANVAS_MIN_SCALE)
  })

  it('does not stall on a stop it already sits on', () => {
    expect(nextZoom(0.9999999999)).toBe(1.5)
    expect(previousZoom(1.0000000001)).toBe(0.6667)
  })
})
