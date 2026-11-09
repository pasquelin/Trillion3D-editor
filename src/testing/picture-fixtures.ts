import { DEFAULT_CANVAS } from '@/engines/canvas/canvasState'
import { paintPixels } from '@/engines/canvas/commands'
import { holdCanvas, runCanvasCommand } from '@/stores/canvases'

/** A picture held with a stroke its file lacks: unsaved work its kind knows of, its tab unmarked. */
export function paintedPicture(path: string): void {
  holdCanvas(path, DEFAULT_CANVAS, [])
  runCanvasCommand(path, paintPixels('p', { sync: () => undefined, restore: () => true }))
}
