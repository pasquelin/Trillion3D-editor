import { z } from 'zod'
import { PICTURES } from '@shared/domain/asset'
import { act, defineAction, type ActionDef } from '@/core/actions/registry'
import { IDENTITY, pixelLayer, type PixelLayer } from '@/engines/canvas/canvasState'
import { addLayer } from '@/engines/canvas/commands'
import { containIn } from '@/engines/canvas/viewport'
import type { Point } from '@/engines/core/geometry'
import { mountedAssetPicker } from '@/features/shell/assetPicker'
import { frontPathOf } from '@/features/shell/documents'
import { newId } from '@/helpers/ids'
import { i18n } from '@/i18n/i18n'
import { isDecodedPicture } from '@/model/project'
import { useCanvasViews } from '@/stores/canvasViews'
import { noProject, projectFs } from '@/stores/project'
import { normalizePath } from '@/vfs/types'
import { COORDINATE, editing, report, withPath } from './actionSupport'
import { fittedSize, MAX_PICTURE_SIDE, stemOf } from './imageFiles'
import { PICTURE_KINDS } from './pictureKinds'
import { pictureSizeOf } from './pictureSize'

/**
 * A picture of the project placed in another as a layer — Photoshop's Place, the shape group's
 * « Image… » row. The layer names its picture (`PixelLayer.source`), which the engine draws into
 * it when it is born: a picture larger than the one it lands in is shrunk to fit inside it.
 */

/**
 * A new pixel layer drawing the project's picture `source`, named `name`, moved by `shift` from
 * where the engine lays it as `fit` says (`PixelLayer.fit`) — by default centred, shrunk to fit
 * inside the picture. What Place adds, and a generation's result landing in a picture
 * (`aiLanding.ts`).
 */
export const placedLayer = (
  source: string,
  name: string,
  { fit, shift = { x: 0, y: 0 } }: { fit?: PixelLayer['fit']; shift?: Point } = {},
): PixelLayer => ({
  ...pixelLayer(newId(), name),
  source,
  ...(fit === undefined ? {} : { fit }),
  transform: { ...IDENTITY, ...shift },
})

export const PLACE_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'image.placeImage',
    title: 'actions.image.placeImage',
    description: `Places a picture of the project (source: ${PICTURE_KINDS}) in a picture as a new pixel layer above the active one, named after its file — Photoshop’s Place: centred, or its top-left corner at x, y (picture pixels); fit true (default) shrinks one larger than the picture to fit inside it, its proportions kept, false keeps it at its own size, what passes the picture’s edges cut away. A source past ${MAX_PICTURE_SIDE} pixels a side is decoded already reduced to fit that, never held whole. Then arms the move tool, whose box moves, scales and turns it. One undo step. Returns its id.`,
    input: withPath({
      source: z
        .string()
        .min(1)
        .describe('The picture placed, a path of the project (`Sprites/Coin.png`)'),
      x: COORDINATE.optional(),
      y: COORDINATE.optional(),
      fit: z.boolean().optional().describe('Default true'),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, source, x, y, fit = true }) => {
      const placed = normalizePath(source)
      if (!isDecodedPicture(placed))
        throw new Error(`${placed} is not a picture the image editor places (${PICTURE_KINDS})`)
      if ((await projectFs().stat(placed))?.kind !== 'file')
        throw new Error(`No picture at ${placed}`)
      // Where the engine will lay it, so a corner asked lands there: read off its header alone.
      const size = pictureSizeOf(await projectFs().read(placed))
      // Laid centred until its pixels arrive, a corner asked cannot be honoured without its size.
      if (!size && (x !== undefined || y !== undefined))
        throw new Error(
          `${placed} does not say its size in its header, which x and y are counted from: place it centred (leave x and y out), then move it (image.setLayer x, y)`,
        )
      const edit = await editing(path)
      // Laid at the size the engine decodes it at: past the largest side, reduced to fit it.
      const laid = size && containIn(fittedSize(size), edit.stack(), fit)
      const shift = {
        x: x !== undefined && laid ? x - laid.x : 0,
        y: y !== undefined && laid ? y - laid.y : 0,
      }
      const layer = placedLayer(placed, stemOf(placed), { fit: fit ? undefined : false, shift })
      edit.step(() => addLayer(layer), `${placed} could not be placed`)
      useCanvasViews.getState().setTool(edit.at(), 'move')
      return { layerId: layer.id, ...(await report(edit.at())) }
    },
  }),
]

/**
 * « Image… » and Image › Place an image: the picture picker the slots of Details open, then the
 * picture chosen placed in the picture in front, as `image.placeImage` places it for an agent.
 */
export async function placeChosenPicture(): Promise<void> {
  const path = frontPathOf('image')
  const pick = mountedAssetPicker()
  if (!path || !pick) return
  const chosen = await pick({ accepts: PICTURES, label: i18n.t('imageTools.placeTitle') })
  if (chosen !== null) act('image.placeImage', { path, source: chosen }, 'ui')
}
