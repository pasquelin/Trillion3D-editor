import { layerWithBuilder } from '@/features/compile/hlodModel'
import { LAYER_FILE_FIELDS, hlodLayerOf, type HlodLayerFile } from '@/model/hlodLayer'
import type { JsonValue } from '@/model/level'
import { withoutKey } from '@shared/collections'

/** The pure edits of an HLOD layer file, the tab's and `hlodLayer.update`'s alike. */

/** The layer built by `builder`: a builder refuses another's settings, so a new one starts bare. */
export function withBuilder(layer: HlodLayerFile, builder: string): HlodLayerFile {
  if (layer.builder === builder) return layer
  return hlodLayerOf(layerWithBuilder(layer, builder, LAYER_FILE_FIELDS))
}

/** The layer with `fields` set; a field set to null is taken back to the engine's default. */
export function withLayerFields(
  layer: HlodLayerFile,
  fields: Record<string, JsonValue | null | undefined>,
): HlodLayerFile {
  const next: Record<string, unknown> = { ...layer }
  for (const [field, value] of Object.entries(fields)) {
    if (value === undefined) continue
    if (LAYER_FILE_FIELDS.includes(field) || field === 'builder' || field === 'parent')
      throw new Error(`${field} is not a setting: hlodLayer.update takes it on its own`)
    if (value === null) delete next[field]
    else next[field] = value
  }
  return hlodLayerOf(next)
}

/** The layer built again farther by `parent`, a layer file's path; null for none. */
export const withParent = (layer: HlodLayerFile, parent: string | null): HlodLayerFile =>
  hlodLayerOf(parent ? { ...layer, parent } : withoutKey(layer, 'parent'))
