import type { PathPort, SlicePort } from '@/engines/canvas/CanvasEngine'
import { setPath, setSlice } from '@/engines/canvas/commands'
import { newId } from '@/helpers/ids'
import { canvasEntryOf } from '@/stores/canvases'
import { useCanvasViews } from '@/stores/canvasViews'
import { canvasDrag } from './canvasDrag'
import { numberedName } from './components/layerWords'

/**
 * What the pen may do to the vector paths of one picture — the same line as `guidePort`: the
 * engine knows where the hand went, the picture's history knows what that means. A press and its
 * drag are one gesture, every step the whole path, so they merge into one entry.
 *
 * `path` is read at each call: the picture's file can move under its engine.
 */
export function pathPort(path: () => string): PathPort {
  const drag = canvasDrag(path)
  return {
    create: () => {
      const id = newId()
      useCanvasViews.getState().setActivePath(path(), id)
      return id
    },
    write: (id, subpaths) => {
      const paths = canvasEntryOf(path())?.state.paths
      if (!paths) return
      const name =
        paths.find(one => one.id === id)?.name ?? numberedName('imageTools.pathName', paths)
      drag.run(setPath({ id, name, subpaths: [...subpaths] }))
    },
    beginDrag: drag.begin,
    endDrag: drag.end,
  }
}

/** What the slice tool may do to the slices of one picture — as `pathPort`. */
export function slicePort(path: () => string): SlicePort {
  const drag = canvasDrag(path)
  const select = (id: string): void => useCanvasViews.getState().setActiveSlice(path(), id)
  return {
    create: () => {
      const id = newId()
      select(id)
      return id
    },
    write: (id, rect) => {
      const slices = canvasEntryOf(path())?.state.slices
      if (!slices) return
      const name =
        slices.find(one => one.id === id)?.name ?? numberedName('imageTools.sliceName', slices)
      drag.run(setSlice({ id, name, ...rect }))
    },
    select,
    beginDrag: drag.begin,
    endDrag: drag.end,
  }
}
