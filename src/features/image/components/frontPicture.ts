import type { CanvasState } from '@/engines/canvas/canvasState'
import { useFrontPath } from '@/features/shell/documents'
import { useShallow } from 'zustand/react/shallow'
import { isDecodedPicture } from '@/model/project'
import { useCanvases } from '@/stores/canvases'
import { picksOf, useCanvasViews } from '@/stores/canvasViews'

/**
 * The picture whose tab is in front, when the editor paints it — a film or an HDR is shown, not
 * edited, and holds no stack. The Layers and Text panels follow it: they sit on the edge, outside
 * the tab, and are handed no path.
 */
export function useFrontPicture(): string | null {
  const front = useFrontPath('image')
  return front !== null && isDecodedPicture(front) ? front : null
}

/** What the panels read of a stack: its layers, the armed one, its size — never its guides. */
export type PictureStack = Pick<CanvasState, 'layers' | 'activeLayerId' | 'width' | 'height'>

/**
 * Its stack, once its file is read; null before. Compared field by field: a guide dragged rewrites
 * the state every frame, and the Layers panel and Details have nothing to redraw for it.
 */
export const usePictureStack = (path: string | null): PictureStack | null =>
  useCanvases(
    useShallow(state => {
      const held = path === null ? undefined : state.entries[path]?.state
      return held
        ? {
            layers: held.layers,
            activeLayerId: held.activeLayerId,
            width: held.width,
            height: held.height,
          }
        : null
    }),
  )

/** Its vector paths and slices, apart from the stack: a pen's drag rewrites them every frame. */
export type PictureVectors = Pick<CanvasState, 'paths' | 'slices'>

/** Its paths and slices, once its file is read; null before. Compared field by field too. */
export const usePictureVectors = (path: string): PictureVectors | null =>
  useCanvases(
    useShallow(state => {
      const held = state.entries[path]?.state
      return held ? { paths: held.paths, slices: held.slices } : null
    }),
  )

/**
 * The layers picked in the Layers panel, the active one last (`picksOf`). The same array while
 * they stay the same: a drag or a slider rewrites the stack every frame, and a new array each time
 * would draw every row of Layers again.
 */
export const usePickedLayers = (path: string, stack: PictureStack): readonly string[] =>
  useCanvasViews(useShallow(views => picksOf(views, path, stack)))
