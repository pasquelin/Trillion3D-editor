import { z } from 'zod'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import { composed } from '@/core/history'
import { flipImage, flipLayer, rotateImage } from '@/engines/canvas/commands'
import { resampleKeeping } from '@/engines/canvas/commandsSurfaces'
import { useCanvasViews } from '@/stores/canvasViews'
import { noProject } from '@/stores/project'
import { editing, operands, report, SIDE, SOME_LAYERS, together, withPath } from './actionSupport'
import { MAX_PICTURE_SIDE } from './imageFiles'
import { sizeWanted } from './pictureSize'
import { namesOf, resizeRefusal, throwRefusal } from './layerRules'

/**
 * The marquee let go once the whole picture turned or mirrored: it was drawn on the picture as it
 * stood, and left in place it would stencil other pixels than those it was drawn around.
 */
const letGoSelection = (path: string): void => useCanvasViews.getState().setSelection(path, null)

/**
 * The picture turned, mirrored and resampled — ADS's rotate, flip and image size, which its menus
 * never reached. Each one undo step; a quarter turn moves the pixels themselves, exactly, and a
 * flip mirrors by a negative scale, so turning or flipping back is the picture as it was.
 */

export const TRANSFORM_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'image.rotate',
    title: 'actions.image.rotate',
    description:
      'Turns a whole picture, its frame and every layer with it: a quarter turn left or right (a portrait becomes a landscape, every pixel moved exactly), or half a turn. The guides turn with it; the selection is let go. One undo step.',
    input: withPath({ turn: z.enum(['left', 'right', 'half']) }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, turn }) => {
      const edit = await editing(path)
      edit.step(
        () =>
          turn === 'half'
            ? // Mirrored both ways is half a turn, and keeps every pixel where a flip keeps it.
              composed('canvas:rotate:half', [flipImage('horizontal'), flipImage('vertical')])
            : rotateImage(turn === 'right', edit.port),
        'The picture could not be turned',
      )
      letGoSelection(edit.at())
      return report(edit.at())
    },
  }),
  defineAction({
    name: 'image.flip',
    title: 'actions.image.flip',
    description:
      'Mirrors a picture left to right (horizontal) or top to bottom (vertical): the whole picture — its guides with it, the selection let go — or with layers true the layers named (layerId, layerIds; default the selected ones), each about its own centre. A layer with its position locked is refused, named. One undo step.',
    input: withPath({
      axis: z.enum(['horizontal', 'vertical']),
      layers: z.boolean().optional().describe('Mirror layers rather than the whole picture'),
      ...SOME_LAYERS,
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, axis, layers: ofLayers, layerId, layerIds }) => {
      const edit = await editing(path)
      if (!ofLayers) {
        if (layerId !== undefined || layerIds !== undefined)
          throw new Error('layerId and layerIds name layers to mirror: pass layers true')
        edit.step(() => flipImage(axis), 'The picture could not be mirrored')
        letGoSelection(edit.at())
        return report(edit.at())
      }
      const chosen = operands('flipLayers', edit.at(), layerId, layerIds)
      edit.step(
        () =>
          together(
            `layer:flip:${axis}`,
            chosen,
            chosen.map(layer => flipLayer(layer.id, axis)),
          ),
        `${namesOf(chosen)} could not be mirrored`,
      )
      return report(edit.at())
    },
  }),
  defineAction({
    name: 'image.resizeImage',
    title: 'actions.image.resizeImage',
    description: `Image size: resamples a whole picture and every layer to a new size (width and height in pixels, up to ${MAX_PICTURE_SIDE}; one of them alone keeps the proportions; or scale, 0.5 for half). Unlike image.resizeCanvas, nothing is cut and nothing is added: the pixels themselves are scaled, smoothly. ⌘Z gives back the pixels as they were. One undo step.`,
    input: withPath({
      width: SIDE.int().optional(),
      height: SIDE.int().optional(),
      scale: z.number().positive().optional().describe('A factor of the size it has now'),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, width, height, scale }) => {
      const edit = await editing(path)
      const now = edit.stack()
      const size = sizeWanted(now, { width, height, scale })
      throwRefusal(resizeRefusal(now, size), null)
      edit.step(
        () => resampleKeeping(size.width, size.height, edit.port),
        `${edit.at()} is already ${size.width} × ${size.height}`,
      )
      return report(edit.at())
    },
  }),
]
