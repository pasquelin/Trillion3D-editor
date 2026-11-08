import type { LayerPort } from '@/engines/canvas/CanvasEngine'
import type { Point, Size } from '@/engines/core/geometry'
import { resizeCaption, setLayerTransform, translateLayer } from '@/engines/canvas/commands'
import { levelOf, movedBy, vectorBy, type Affine } from '@/engines/canvas/layerSpace'
import { commandId, composed } from '@/core/history'
import { canvasEntryOf } from '@/stores/canvases'
import { pickedInOrderOf, useCanvasViews } from '@/stores/canvasViews'
import { writeLog } from '@/stores/editor'
import { canvasDrag } from './canvasDrag'
import { moveRefusal, nameOf, refusalTip } from './layerRules'

/** A layer the move tool carries: where it starts, and the map of the groups it hangs in. */
type Carried = { from: Point; level: Affine }

/**
 * What a drag of the move tool carries: every layer picked in the Layers panel, each from where it
 * starts — and, when the move rule refuses one of them (`moveRefusal`, as the arrows read it), the
 * sentence that says which, the drag then moving nothing.
 */
function carriedBy(path: string): { carried: Map<string, Carried>; refusal: string | null } {
  const state = canvasEntryOf(path)?.state
  if (!state) return { carried: new Map(), refusal: null }
  const picked = pickedInOrderOf(useCanvasViews.getState(), path, state)
  const refused = picked.length > 0 ? moveRefusal(picked) : null
  return {
    carried: new Map(
      picked.map(layer => [
        layer.id,
        { from: { x: layer.transform.x, y: layer.transform.y }, level: levelOf(state, layer.id) },
      ]),
    ),
    refusal: refused && `${nameOf(refused.layer)} — ${refusalTip(refused)}`,
  }
}

/** The layer port, and the one drag step the engine hands over apart from it. */
type LayerDrags = LayerPort & {
  /** A caption's box pulled by a grip (`onTextBox`): a step of the drag `beginDrag` opened. */
  resizeCaption: (id: string, box: Size, at: Point) => void
}

/**
 * What the engine may do to the stack of one picture — ADS's `layerPort`. Same line as
 * `guidePort`: the engine knows where the pointer went, the history knows what that means.
 *
 * `path` is read at each call: the picture's file can move under its engine.
 *
 * Dragging a layer is one gesture, so every step it emits carries the same command id and merges
 * into a single entry — and each step is an absolute position, because only the last one survives
 * the merge.
 */
export function layerPort(path: () => string): LayerDrags {
  const drag = canvasDrag(path)
  let carried = new Map<string, Carried>()
  let refusal: string | null = null
  // Once per drag, not once per step of the hand.
  let said = false
  return {
    transform: (id, transform) => drag.run(setLayerTransform(id, transform)),
    // The others picked with it follow by as much ON SCREEN, each from where it started: the
    // engine gives the dragged one's place in the space of its own groups, which in a turned or
    // scaled group is not a step the others can take as it is.
    translate: (id, x, y) => {
      if (refusal !== null) {
        if (!said) writeLog('warning', 'image', refusal)
        said = true
        return
      }
      const dragged = carried.get(id)
      if (!dragged || carried.size < 2) return drag.run(translateLayer(id, x, y))
      const step = vectorBy(dragged.level, { x: x - dragged.from.x, y: y - dragged.from.y })
      const moved = [...carried].map(([one, { from, level }]) => {
        const to = one === id ? { x, y } : movedBy(level, from, step)
        return translateLayer(one, to.x, to.y)
      })
      drag.run(composed(commandId('layer:drag', [...carried.keys()]), moved))
    },
    resizeCaption: (id, box, at) => drag.run(resizeCaption(id, box, at)),
    beginDrag: () => {
      drag.begin()
      ;({ carried, refusal } = carriedBy(path()))
    },
    endDrag: () => {
      drag.end()
      carried = new Map()
      refusal = null
      said = false
    },
  }
}
