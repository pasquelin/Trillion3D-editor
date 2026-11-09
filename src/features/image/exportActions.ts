import { z } from 'zod'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import { noProject } from '@/stores/project'
import { withPath } from './actionSupport'
import { exportPicture, type ExportOperation } from './exportPicture'
import { pictureOperation } from './layerRules'
import { LOSSY_QUALITY } from '@/helpers/pictureEncoding'

/**
 * File › Export for a picture — ADS's `exportPicture` and `imageExportFiles`, written into the
 * project beside the picture rather than through a save dialog: one action per format, as an agent
 * asks for it. Saving stays the picture's own (`image.save`: the PNG, and the `.ora` with it).
 */

const QUALITY = z
  .number()
  .min(0.1)
  .max(1)
  .optional()
  .describe(`0.1 small and rough to 1 best; default ${LOSSY_QUALITY}`)

/** Where it lands, said once for the four. */
const LANDS =
  'beside the picture, under a name no file holds yet (Wall.jpg, Wall 2.png): nothing is overwritten, and the picture and its save are left as they are. Returns the path written.'

type Export = {
  /** What it exports as, which names it and refuses it as its row in File › Export is greyed. */
  operation: ExportOperation
  /** Its title key written out whole: the key guards read the bundles' keys off the sources. */
  title: string
  what: string
  withQuality: boolean
}

function exporting({ operation, title, what, withQuality }: Export): ActionDef {
  return defineAction({
    name: pictureOperation(operation).action,
    title,
    description: `Exports a picture as its tab shows it (default the picture in front), ${what}, ${LANDS}`,
    input: withPath(withQuality ? { quality: QUALITY } : {}),
    risk: 'files',
    unavailable: noProject,
    run: async ({ path, quality }: { path?: string; quality?: number }) =>
      exportPicture(path, operation, quality ?? LOSSY_QUALITY),
  })
}

export const EXPORT_ACTIONS: ActionDef[] = [
  exporting({
    operation: 'exportPng',
    title: 'actions.image.exportPng',
    what: 'flattened into a PNG',
    withQuality: false,
  }),
  exporting({
    operation: 'exportJpeg',
    title: 'actions.image.exportJpeg',
    what: 'flattened into a JPEG at a quality, what is transparent on white',
    withQuality: true,
  }),
  exporting({
    operation: 'exportWebp',
    title: 'actions.image.exportWebp',
    what: 'flattened into a WebP at a quality',
    withQuality: true,
  }),
  exporting({
    operation: 'exportPsd',
    title: 'actions.image.exportPsd',
    what: 'as a Photoshop .psd with its layers — each placed and masked as it shows, its adjustments graded into its pixels, with its name, opacity, blend, visibility and clip; groups unfolded into their layers; adjustment layers of the old kind, and a group’s adjustments, which a .psd written here cannot carry, only in the composite (the adjustment layers’ and the groups’ names come back as skipped); a layer’s styles, which it cannot carry as effects either, drawn into that layer’s pixels with its fill opacity (their names come back as rasterized)',
    withQuality: false,
  }),
]
