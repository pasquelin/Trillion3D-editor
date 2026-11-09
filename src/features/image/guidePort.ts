import type { GuidePort } from '@/engines/canvas/CanvasEngine'
import {
  addGuide,
  addGuideId,
  moveGuide,
  moveGuideId,
  removeGuide,
} from '@/engines/canvas/commands'
import { newId } from '@/helpers/ids'
import { discardLastCanvasStep } from '@/stores/canvases'
import { canvasDrag } from './canvasDrag'

/**
 * What the engine may do to the guides of one picture — ADS's `guidePort`. It builds no id and
 * runs no command of its own: those belong to the picture's history.
 *
 * `path` is read at each call: the picture's file can move under its engine.
 *
 * Laying a guide down and dragging it is a single gesture, so both ends emit `addGuide` under one
 * command id and coalesce into one history entry. That is also why `addGuide` replaces rather
 * than appends.
 */
export function guidePort(path: () => string): GuidePort {
  let created: { id: string; axis: 'x' | 'y' } | null = null
  /** The guide this drag has moved: its step is the one a drop on the ruler takes back. */
  let moved: string | null = null
  const drag = canvasDrag(path)

  return {
    add: (axis, position) => {
      const id = newId()
      created = { id, axis }
      drag.run(addGuide({ id, axis, position }))
      return id
    },

    move: (id, position) => {
      if (created?.id === id) {
        drag.run(addGuide({ id, axis: created.axis, position }))
        return
      }
      moved = id
      drag.run(moveGuide(id, position))
    },

    remove: id => {
      // Dropped back on the ruler it was born from: discarding the entry the gesture just pushed
      // leaves no trace at all. Only that entry: an agent's edit landing during the drag would
      // otherwise be the step thrown away.
      if (created?.id === id && discardLastCanvasStep(path(), addGuideId(id))) return
      // Dragged onto its ruler: the move taken back, the removal is the drag's one ⌘Z. Not taken
      // back — another edit landed after it, or the history was discarded meanwhile —, the guide
      // still goes, by a step of its own: a drop on the ruler never leaves it there, and no step
      // merges across someone else's, as an agent's edit in mid-drag cuts any drag in two. With
      // the history discarded, that step is the drag's only one.
      if (moved === id) discardLastCanvasStep(path(), moveGuideId(id))
      drag.run(removeGuide(id))
    },

    beginDrag: () => {
      moved = null
      drag.begin()
    },

    endDrag: () => {
      created = null
      moved = null
      drag.end()
    },
  }
}
