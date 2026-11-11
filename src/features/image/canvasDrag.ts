import type { Command } from '@/core/history'
import { inEditGesture, newEditGesture, type EditGesture } from '@/core/gesture'
import type { CanvasState } from '@/engines/canvas/canvasState'
import { runCanvasCommand } from '@/stores/canvases'

/**
 * A drag of one picture's engine, as its history sees it — what `layerPort` and `guidePort` share.
 * Every command run between `begin` and `end` carries the same gesture, so the steps of one drag
 * merge into a single entry; what a step hands the engine for that entry is named after the same
 * gesture (`gesture`, `maskShifter`). `path` is read at each call: the file can move under its
 * engine.
 */
export function canvasDrag(path: () => string) {
  let gesture: EditGesture | null = null
  return {
    run: (command: Command<CanvasState>): void =>
      void inEditGesture(gesture, () => runCanvasCommand(path(), command)),
    /** The drag under way, null between two. */
    gesture: (): EditGesture | null => gesture,
    begin: (): void => {
      gesture = newEditGesture()
    },
    end: (): void => {
      gesture = null
    },
  }
}
