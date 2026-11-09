import { RULER_SIZE } from '@/engines/canvas/CanvasOverlay'
import { zoomedViewport, type ZoomStep } from '@/engines/canvas/viewport'
import { canvasEntryOf } from '@/stores/canvases'
import { canvasViewOf, hostOf, useCanvasViews } from '@/stores/canvasViews'

/**
 * Navigating a picture, from wherever the gesture comes: the zoom bar, a key or an agent — ADS's
 * `canvasView`. Written once here rather than in each of them: a zoom step that centres
 * differently depending on which button was pressed is a bug nobody thinks to look for.
 */

/**
 * Moves the view of `path` one way, inside the panel the rulers leave it. Nothing before its tab
 * has measured its panel: a zoom with no panel to zoom inside has no honest answer — computed
 * anyway, it lands at 2% in a corner.
 */
export function zoomCanvas(path: string, zoom: ZoomStep): void {
  const views = useCanvasViews.getState()
  const host = hostOf(views, path)
  const entry = canvasEntryOf(path)
  if (!entry || host.width === 0 || host.height === 0) return
  const { viewport, rulers } = canvasViewOf(views, path)
  const { width, height } = entry.state
  const inset = rulers ? RULER_SIZE : 0
  views.setViewport(path, zoomedViewport(zoom, viewport, { width, height }, host, inset))
}
