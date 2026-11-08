import type { GuidePort } from '@/engines/canvas/CanvasEngine'
import { addGuide, moveGuide, removeGuide } from '@/engines/canvas/commands'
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
  const drag = canvasDrag(path)

  return {
    add: (axis, position) => {
      const id = newId()
      created = { id, axis }
      drag.run(addGuide({ id, axis, position }))
      return id
    },

    move: (id, position) =>
      drag.run(
        created?.id === id
          ? addGuide({ id, axis: created.axis, position })
          : moveGuide(id, position),
      ),

    remove: id => {
      // Dropped back on the ruler it was born from: discarding the entry the gesture just pushed
      // leaves no trace at all, where a remove command would leave two.
      if (created?.id === id) discardLastCanvasStep(path())
      else drag.run(removeGuide(id))
    },

    beginDrag: drag.begin,

    endDrag: () => {
      created = null
      drag.end()
    },
  }
}
