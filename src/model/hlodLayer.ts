import { z } from 'zod'
import { engineFields } from '@shared/legacyNames'
import { normalizePath, projectPathOf } from '@/vfs/types'
import { JsonValue } from './level'

/**
 * An HLOD layer as a file of the project (`.hlod.json`), as the reference editor keeps its HLOD
 * Layers as assets: the recipe of the stand-in a cell's objects become far away — its builder, the
 * layer that builds them again farther (`parent`, another layer file) and the builder's settings,
 * under the compiler's names (`hlod.layers` items, docs/compiler/hlod.md of the engine). A scene
 * and each of its actors name a layer by its path; the build turns the files it reaches into the
 * compiler's layers, each named by its path.
 */

export const HLOD_LAYER_EXTENSION = '.hlod.json'
const FORMAT = 'trillion3d.hlodLayer'

/** The format's own fields; every other field is a setting of the compiler's layer. */
export const LAYER_FILE_FIELDS = ['format', 'version']

export const HlodLayerFile = z
  .object({
    format: z.literal(FORMAT),
    version: z.literal(1),
    builder: z.string().min(1).describe('instanced, merge, simplify, approximate or voxel'),
    parent: z
      .string()
      // Refused first, and alone: cleaning a path that climbs above the project would throw, and
      // one that cleans to nothing (`.`) would name no file.
      // A path to no layer file is read as a broken link, by the panels and the actions alike,
      // rather than refusing the whole layer.
      .refine(path => projectPathOf(path) !== null, {
        message: 'A parent is the path of a file inside the project',
        abort: true,
      })
      // Cleaned once here, whatever wrote it: every reader compares it as the project lists paths.
      .overwrite(normalizePath)
      .optional()
      .describe(
        `The layer that builds this one's stand-ins again, farther: a ${HLOD_LAYER_EXTENSION} path`,
      ),
  })
  // The compiler's settings, by its names (`engineFields`).
  .catchall(engineFields(JsonValue))
export type HlodLayerFile = z.infer<typeof HlodLayerFile>

/** A layer read from a file: what its tab shows and what `hlodLayer.*` edits. */
export function hlodLayerOf(value: unknown): HlodLayerFile {
  const read = HlodLayerFile.safeParse(value)
  if (!read.success) throw new Error(z.prettifyError(read.error))
  return read.data
}

/** The maps a stand-in bakes beside its base colour, for a merged or a simplified layer. */
const BAKED_MAPS = { normal: true, roughness: true, metallic: true, specular: true, emissive: true }

/** The settings a merged layer starts on, as the engine's own default chain sets them. */
export const MERGED_LAYER = {
  lodSelection: 'lowest',
  mergeMaterials: true,
  textureSizing: 'drawDistance',
  allowDoubleSided: false,
  maps: BAKED_MAPS,
}

/** The starting points of a new layer, named by what its stand-ins are, whatever they stand for. */
export const HlodLayerTemplate = z.enum(['light', 'merged', 'simplified', 'silhouette'])
export type HlodLayerTemplate = z.infer<typeof HlodLayerTemplate>
export const HLOD_LAYER_TEMPLATES = HlodLayerTemplate.options

const STARTS: Record<HlodLayerTemplate, Record<string, JsonValue>> = {
  light: { builder: 'instanced' },
  merged: { builder: 'merge', ...MERGED_LAYER },
  // `simplify` reads `allowDoubleSided` and `maps`, never a merged layer's own settings.
  simplified: { builder: 'simplify', allowDoubleSided: false, maps: BAKED_MAPS },
  silhouette: { builder: 'approximate' },
}

/** A layer file holding these settings of the compiler's layer, `builder` among them. */
export const layerFileOf = (settings: Record<string, JsonValue>): HlodLayerFile =>
  hlodLayerOf({ ...settings, format: FORMAT, version: 1 })

export const hlodLayerTemplate = (template: HlodLayerTemplate): HlodLayerFile =>
  layerFileOf(STARTS[template])
