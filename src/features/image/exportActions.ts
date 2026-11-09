import { z } from 'zod'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import { noProject } from '@/stores/project'
import { withPath } from './actionSupport'
import { exportPicture, type ExportFormat } from './exportPicture'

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
  .describe('0.1 small and rough to 1 best; default 0.9')

/** Where it lands, said once for the four. */
const LANDS =
  'beside the picture, under a name no file holds yet (Wall.jpg, Wall 2.png): nothing is overwritten, and the picture and its save are left as they are. Returns the path written.'

type Export = {
  name: string
  /** Its title key written out whole: the key guards read the bundles' keys off the sources. */
  title: string
  format: ExportFormat
  what: string
  withQuality: boolean
}

function exporting({ name, title, format, what, withQuality }: Export): ActionDef {
  return defineAction({
    name,
    title,
    description: `Exports a picture as its tab shows it (default the picture in front), ${what}, ${LANDS}`,
    input: withPath(withQuality ? { quality: QUALITY } : {}),
    risk: 'files',
    unavailable: noProject,
    run: async ({ path, quality }: { path?: string; quality?: number }) =>
      exportPicture(path, format, quality ?? 0.9),
  })
}

export const EXPORT_ACTIONS: ActionDef[] = [
  exporting({
    name: 'image.exportPng',
    title: 'actions.image.exportPng',
    format: 'png',
    what: 'flattened into a PNG',
    withQuality: false,
  }),
  exporting({
    name: 'image.exportJpeg',
    title: 'actions.image.exportJpeg',
    format: 'jpeg',
    what: 'flattened into a JPEG at a quality, what is transparent on white',
    withQuality: true,
  }),
  exporting({
    name: 'image.exportWebp',
    title: 'actions.image.exportWebp',
    format: 'webp',
    what: 'flattened into a WebP at a quality',
    withQuality: true,
  }),
  exporting({
    name: 'image.exportPsd',
    title: 'actions.image.exportPsd',
    format: 'psd',
    what: 'as a Photoshop .psd with its layers — each placed and masked as it shows, with its name, opacity, blend, visibility and clip; groups unfolded into their layers; adjustment layers, which a .psd written here cannot carry, only in the composite (their names come back as skipped); a layer’s styles, which it cannot carry as effects either, drawn into that layer’s pixels with its fill opacity (their names come back as rasterized)',
    withQuality: false,
  }),
]
