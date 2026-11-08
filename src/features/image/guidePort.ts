import { markOf } from '@/core/history'
import type { GuidePort } from '@/engines/canvas/CanvasEngine'
import {
  addGuide,
  addGuideId,
  moveGuide,
  moveGuideId,
  removeGuide,
} from '@/engines/canvas/commands'
import { newId } from '@/helpers/ids'
import { canvasEntryOf, discardLastCanvasStep } from '@/stores/canvases'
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

  /**
   * Whether the last step of the picture is `stepId` — checked before discarding it: an agent's
   * edit landing during the drag would otherwise be the step thrown away.
   */
  const lastStepIs = (stepId: string): boolean => {
    const entry = canvasEntryOf(path())
    return entry !== null && markOf(entry.history)?.id === stepId
  }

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
      // leaves no trace at all, where a remove command would leave two.
      if (created?.id === id && lastStepIs(addGuideId(id))) {
        discardLastCanvasStep(path())
        return
      }
      // Dragged onto its ruler: the drag and the removal are one gesture, so one ⌘Z.
      if (moved === id && lastStepIs(moveGuideId(id))) discardLastCanvasStep(path())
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
