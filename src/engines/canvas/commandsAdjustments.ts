import { clamp } from '@shared/numeric'
import { commandId, fieldsId, type Command } from '@/core/history'
import { sameValues } from '@/helpers/objects'
import { readParams } from './adjustmentParams'
import {
  adjustmentsOf,
  carrying,
  clampOpacity,
  holdsAdjustments,
  layerById,
  mapLayer,
  type CanvasState,
  type CarriedAdjustments,
  type LayerAdjustment,
} from './canvasState'

/**
 * The adjustments of a layer as the history moves them: one laid on, one taken off, one set, one
 * moved — each its own step, reverted by giving the layer back the list it had. The list is
 * small and whole, so putting it back is exact where an inverse worked out by hand would not be.
 *
 * `change` answers null when there is nothing to do — no such layer, no such adjustment, a place
 * it already holds, a setting it already has — and the step is refused rather than pushed: a ⌘Z
 * that visibly does nothing.
 */
function onAdjustments(
  id: string,
  layerId: string,
  change: (list: readonly LayerAdjustment[]) => LayerAdjustment[] | null,
): Command<CanvasState> {
  // Taken at the first apply only: a slider dragged merges its steps, and the first one's revert
  // has to give back what was there before the drag — the fold too, which the last one deleted
  // takes with it.
  let previous: CarriedAdjustments | null = null
  const next = (state: CanvasState): LayerAdjustment[] | null => {
    const layer = layerById(state, layerId)
    return layer && holdsAdjustments(layer) ? change(adjustmentsOf(layer)) : null
  }

  return {
    id,
    refuses: state => next(state) === null,
    apply: state => {
      const list = next(state)
      if (list === null) return state
      return mapLayer(state, layerId, layer => {
        previous ??= { adjustments: layer.adjustments, adjustmentsFolded: layer.adjustmentsFolded }
        return carrying(layer, { adjustments: list, adjustmentsFolded: layer.adjustmentsFolded })
      })
    },
    revert: state => {
      const held = previous
      return held ? mapLayer(state, layerId, layer => carrying(layer, held)) : state
    },
  }
}

/** An adjustment laid on top of a layer's: the last one it grades with, the first row under it. */
export function addLayerAdjustment(
  layerId: string,
  adjustment: LayerAdjustment,
): Command<CanvasState> {
  const held = heldTo(adjustment)
  return onAdjustments(
    commandId('layer:adjustment:add', [layerId, adjustment.id]),
    layerId,
    list => (list.some(one => one.id === adjustment.id) ? null : [...list, held]),
  )
}

export function removeLayerAdjustment(layerId: string, adjustmentId: string): Command<CanvasState> {
  return onAdjustments(
    commandId('layer:adjustment:remove', [layerId, adjustmentId]),
    layerId,
    list =>
      list.some(one => one.id === adjustmentId)
        ? list.filter(one => one.id !== adjustmentId)
        : null,
  )
}

/** What an adjustment shows, each part optional: its settings, its eye, its opacity. */
type AdjustmentChanges = Partial<Pick<LayerAdjustment, 'params' | 'visible' | 'opacity'>>

/**
 * An adjustment's settings, eye or opacity — refused when it already shows so. Named by the fields
 * it sets, like a caption's: two steps merge on their id keeping the last one's apply, which is
 * exact only when both set the same ones.
 */
export function changeLayerAdjustment(
  layerId: string,
  adjustmentId: string,
  changes: AdjustmentChanges,
): Command<CanvasState> {
  const label = commandId('layer:adjustment:set', [layerId, adjustmentId])
  return onAdjustments(fieldsId(label, changes), layerId, list => {
    const at = list.findIndex(one => one.id === adjustmentId)
    const now = list[at]
    const next = now && heldTo({ ...now, ...changes })
    return now && next && !sameValues(now, next) ? list.with(at, next) : null
  })
}

/** An adjustment moved to `index` of its layer's list, bottom first: the order it grades in. */
export function moveLayerAdjustment(
  layerId: string,
  adjustmentId: string,
  index: number,
): Command<CanvasState> {
  return onAdjustments(
    commandId('layer:adjustment:move', [layerId, adjustmentId]),
    layerId,
    list => {
      const at = list.findIndex(one => one.id === adjustmentId)
      const moved = list[at]
      const to = clamp(Math.round(index), 0, list.length - 1)
      if (!moved || to === at) return null
      return list.filter(one => one !== moved).toSpliced(to, 0, moved)
    },
  )
}

/** Held to its ranges whoever sets it: the `.ora` writes what the layer holds. */
function heldTo(adjustment: LayerAdjustment): LayerAdjustment {
  return {
    ...adjustment,
    params: readParams(adjustment.params),
    opacity: clampOpacity(adjustment.opacity),
  }
}
