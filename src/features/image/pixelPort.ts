import { paintPixels, paintPixelsId } from '@/engines/canvas/commands'
import type { PatchSide } from '@/engines/canvas/PixelPatches'
import { forgetCanvasStep, runCanvasCommand } from '@/stores/canvases'
import { canvasHost } from './canvasHosts'

type PixelPortActions = {
  /** A finished stroke becomes a history entry that knows which patch undoes it. */
  record: (patchId: string) => void
  /** Its tiles are gone: the entry has to leave the stack rather than sit there doing nothing. */
  drop: (patchId: string) => void
}

/**
 * The bridge between a finished stroke and the picture's history — ADS's `pixelPort`. The patch
 * id is all that crosses: the tiles stay on the engine's side, where the GPU context that owns
 * them is.
 *
 * `path` and the engine are read at call time rather than captured — the picture's file can move
 * under its engine, and an undo can land long after the engine that recorded the patch was
 * replaced: the current one is the one holding the textures.
 */
export function pixelPort(path: () => string): PixelPortActions {
  const restore = (patchId: string, side: PatchSide): boolean =>
    canvasHost(path())?.restorePixels(patchId, side) ?? false
  const drop = (patchId: string): void => forgetCanvasStep(path(), paintPixelsId(patchId))
  // Deferred, because this is answered from inside the store's own apply: cutting the stack
  // there would be a `set` within a `set`, and the entry being replayed is still on it.
  const lost = (patchId: string): void => queueMicrotask(() => drop(patchId))

  return {
    record: patchId => runCanvasCommand(path(), paintPixels(patchId, { restore, lost })),
    drop,
  }
}
