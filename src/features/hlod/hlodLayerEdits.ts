import { layerWithBuilder } from '@/features/compile/hlodModel'
import { LAYER_FILE_FIELDS, hlodLayerOf, type HlodLayerFile } from '@/model/hlodLayer'
import type { JsonValue } from '@/model/level'

/** The pure edits of an HLOD layer file, the tab's and `hlodLayer.update`'s alike. */

/** A layer file's fields that are no setting of its builder: each is changed on its own. */
export const NOT_SETTINGS = [...LAYER_FILE_FIELDS, 'builder', 'parent']

/** Why a layer file holds no `name`: the compiler's layers are named by the file's path. */
export const NAMED_BY_PATH =
  'A layer file is named by its path: rename the file, never a name field'

/** The layer built by `builder`: a builder refuses another's settings, so a new one starts bare. */
export function withBuilder(layer: HlodLayerFile, builder: string): HlodLayerFile {
  if (layer.builder === builder) return layer
  return hlodLayerOf(layerWithBuilder(layer, builder, LAYER_FILE_FIELDS))
}

/**
 * The layer with `fields` set; a field set to null is taken back to the engine's default. Plain
 * copies, checked once by the caller (`family.checked`): a parse here would hand back new copies
 * of every nested setting, and each of their rows would redraw at each step of a drag.
 */
export function withLayerFields(
  layer: HlodLayerFile,
  fields: Record<string, JsonValue | null | undefined>,
): HlodLayerFile {
  const next: HlodLayerFile = { ...layer }
  for (const [field, value] of Object.entries(fields)) {
    if (value === undefined) continue
    if (NOT_SETTINGS.includes(field))
      throw new Error(`${field} is not a setting: hlodLayer.update takes it on its own`)
    if (field === 'name') throw new Error(NAMED_BY_PATH)
    if (value === null) delete next[field]
    else next[field] = value
  }
  return next
}

/** The layer built again farther by `parent`, a layer file's path; null for none. */
export function withParent(layer: HlodLayerFile, parent: string | null): HlodLayerFile {
  const next: HlodLayerFile = { ...layer }
  if (parent) next.parent = parent
  else delete next.parent
  return next
}
