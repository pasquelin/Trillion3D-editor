import { z } from 'zod'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import type { MaskFill } from '@/engines/canvas/canvasEngineSupport1'
import { setLayerMask } from '@/engines/canvas/commands'
import {
  addMaskKeeping,
  applyMaskKeeping,
  deleteMaskKeeping,
  invertMaskStep,
} from '@/engines/canvas/commandsSurfaces'
import { selectionOf, useCanvasViews } from '@/stores/canvasViews'
import { noProject } from '@/stores/project'
import { editing, LAYER_ID, layerOf, report, withPath } from './actionSupport'
import { cleared, maskRefusal, throwRefusal, type PictureOperationId } from './layerRules'

/**
 * The layer a mask operation acts on — the one named, or the active one — refused first, as
 * Details' mask buttons are greyed (`cleared`).
 */
async function masking(
  operation: PictureOperationId,
  path: string | undefined,
  layerId: string | undefined,
) {
  const edit = await editing(path)
  const layer = layerOf(edit.at(), layerId)
  cleared(operation, edit.at(), edit.stack(), { layer })
  return { edit, layer }
}

/**
 * A layer's mask, as agents drive it — ADS's `maskActions` (a mask from the selection), and what
 * every image editor does with one besides: given showing or hiding everything, switched off,
 * unlinked from the layer, inverted, applied to the pixels, deleted. Each is ONE undo step of the
 * picture, pixels included. Painting it is the brush's (`image.setTool` mask), seeing it alone the
 * view's (`image.setView` maskAlone).
 */

export const MASK_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'image.addMask',
    title: 'actions.image.addMask',
    description:
      'Gives a layer of a picture (default the active one) a mask: fill reveal shows the whole layer (default), hide hides it whole, selection shows only what is selected. Black in a mask hides, white shows, greys fade; paint it with image.setTool mask true. Pixel, text and shape layers take one. One undo step.',
    input: withPath({
      layerId: LAYER_ID,
      fill: z.enum(['reveal', 'hide', 'selection']).optional(),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, layerId, fill = 'reveal' }) => {
      const { edit, layer } = await masking(
        fill === 'selection' ? 'addMaskFromSelection' : 'addMask',
        path,
        layerId,
      )
      const selection = selectionOf(useCanvasViews.getState(), edit.at())
      // The outline as it is now: a redo fills the mask with what was selected when it was made.
      const filled: MaskFill =
        fill === 'selection' && selection ? selection : fill === 'hide' ? 'hide' : 'reveal'
      edit.step(
        () => addMaskKeeping(layer.id, filled, edit.port),
        `${layer.name} could not be given a mask`,
      )
      return report(edit.at())
    },
  }),
  defineAction({
    name: 'image.setMask',
    title: 'actions.image.setMask',
    description:
      'Sets the mask of a layer of a picture (default the active one): enabled false switches it off without losing it, linked false leaves it in place when the layer moves. One undo step.',
    input: withPath({
      layerId: LAYER_ID,
      enabled: z.boolean().optional(),
      linked: z.boolean().optional(),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, layerId, enabled, linked }) => {
      const edit = await editing(path)
      const chosen = edit.at()
      const layer = layerOf(chosen, layerId)
      throwRefusal(maskRefusal(layer), layer)
      const mask = layer.mask
      if (!mask) return report(edit.at())
      const next = { enabled: enabled ?? mask.enabled, linked: linked ?? mask.linked }
      if (next.enabled === mask.enabled && next.linked === mask.linked) return report(edit.at())
      edit.step(() => setLayerMask(layer.id, next), `${layer.name}’s mask did not change`)
      return report(edit.at())
    },
  }),
  defineAction({
    name: 'image.invertMask',
    title: 'actions.image.invertMask',
    description:
      'Inverts the mask of a layer of a picture (default the active one): what it showed it hides, and the other way round. One undo step.',
    input: withPath({ layerId: LAYER_ID }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, layerId }) => {
      const { edit, layer } = await masking('invertMask', path, layerId)
      edit.step(
        () => invertMaskStep(layer.id, edit.port),
        `${layer.name}’s mask could not be inverted`,
      )
      return report(edit.at())
    },
  }),
  defineAction({
    name: 'image.applyMask',
    title: 'actions.image.applyMask',
    description:
      'Applies the mask of a pixel layer of a picture (default the active one): its pixels are cut by the mask for good, and the mask goes. ⌘Z gives both back. One undo step.',
    input: withPath({ layerId: LAYER_ID }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, layerId }) => {
      const { edit, layer } = await masking('applyMask', path, layerId)
      edit.step(
        () => applyMaskKeeping(layer.id, edit.port),
        `${layer.name}’s mask could not be applied`,
      )
      return report(edit.at())
    },
  }),
  defineAction({
    name: 'image.deleteMask',
    title: 'actions.image.deleteMask',
    description:
      'Deletes the mask of a layer of a picture (default the active one): the layer shows whole again. ⌘Z gives the mask back. One undo step.',
    input: withPath({ layerId: LAYER_ID }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, layerId }) => {
      const { edit, layer } = await masking('deleteMask', path, layerId)
      edit.step(
        () => deleteMaskKeeping(layer.id, edit.port),
        `${layer.name}’s mask could not be deleted`,
      )
      return report(edit.at())
    },
  }),
]
