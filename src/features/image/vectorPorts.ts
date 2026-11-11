import { newEditGesture, type EditGesture } from '@/core/gesture'
import type { PathPort, SlicePort } from '@/engines/canvas/CanvasEngine'
import type { Rect, Subpath } from '@/engines/canvas/canvasState'
import {
  maskShiftPort,
  setEntry,
  setShapeOutline,
  type EntryField,
  type EntryOf,
  type MaskShiftPort,
} from '@/engines/canvas/commands'
import { newId } from '@/helpers/ids'
import { canvasEntryOf } from '@/stores/canvases'
import { useCanvasViews } from '@/stores/canvasViews'
import { canvasDrag } from './canvasDrag'
import { canvasHost } from './canvasHosts'
import { numberedName } from './components/layerWords'

/** What a new entry of each list is named after: « Path n », « Slice n ». */
const NEW_NAMES: Record<EntryField, 'imageTools.pathName' | 'imageTools.sliceName'> = {
  paths: 'imageTools.pathName',
  slices: 'imageTools.sliceName',
}

/**
 * What a tool may do to one of a picture's lists — the pen to its vector paths, the slice tool to
 * its slices — on the same line as `guidePort`: the engine knows where the hand went, the
 * picture's history knows what that means. A press and its drag are one gesture, every step the
 * whole entry, so they merge into one history entry; an entry made is the session's active one.
 *
 * `path` is read at each call: the picture's file can move under its engine; `drag` is handed in
 * when its caller runs other steps in the same gesture.
 */
function entryPort<F extends EntryField, Drawn>(
  path: () => string,
  field: F,
  made: (id: string, name: string, drawn: Drawn) => EntryOf<F>,
  drag = canvasDrag(path),
) {
  const select = (id: string): void => useCanvasViews.getState().setActive(path(), field, id)
  return {
    create: () => {
      const id = newId()
      select(id)
      return id
    },
    write: (id: string, drawn: Drawn) => {
      const list: readonly EntryOf<F>[] | undefined = canvasEntryOf(path())?.state[field]
      if (!list) return
      const name = list.find(one => one.id === id)?.name ?? numberedName(NEW_NAMES[field], list)
      drag.run(setEntry(field, made(id, name, drawn)))
    },
    select,
    beginDrag: drag.begin,
    endDrag: drag.end,
  }
}

/**
 * The engine's half of a shape's outline laid from a corner further out (`MaskShiftPort`), for the
 * gesture `gesture` — one of its own by default, an agent's call: its linked mask moved, or given
 * back (`CanvasMasks.shiftMask`). The engine read at each call, as `structurePort` reads it: an
 * undo may reach an engine built since, which holds nothing for it.
 */
export const maskShifter = (
  path: () => string,
  gesture: EditGesture = newEditGesture(),
): MaskShiftPort =>
  maskShiftPort(gesture, {
    shiftMask: (...move) => {
      const host = canvasHost(path())
      host?.shiftMask(...move)
      return host !== undefined
    },
    holdsMask: (...asked) => canvasHost(path())?.holdsMask(...asked) ?? false,
  })

/**
 * What the pen may do to the vector paths of one picture (`entryPort`), and to a shape layer's
 * outline, a step of the same gesture: each drag's steps handed the mask port of its gesture
 * (`canvasDrag.gesture`), so they merge into one entry that owns what the engine keeps of the mask.
 */
export function pathPort(path: () => string): PathPort {
  const drag = canvasDrag(path)
  const made = (id: string, name: string, subpaths: readonly Subpath[]) => ({
    id,
    name,
    subpaths: [...subpaths],
  })
  const paths = entryPort(path, 'paths', made, drag)
  let shiftMask: MaskShiftPort | null = null
  /** The drag's port, made by its first step; a step outside any drag, one of its own. */
  const portOf = (gesture: EditGesture | null): MaskShiftPort => {
    if (gesture === null) return maskShifter(path)
    if (shiftMask?.gesture !== gesture) shiftMask = maskShifter(path, gesture)
    return shiftMask
  }
  return {
    ...paths,
    outline: (layerId, subpaths) =>
      drag.run(setShapeOutline(layerId, subpaths, portOf(drag.gesture()))),
  }
}

/** What the slice tool may do to the slices of one picture (`entryPort`). */
export const slicePort = (path: () => string): SlicePort =>
  entryPort(path, 'slices', (id, name, rect: Rect) => ({ id, name, ...rect }))
