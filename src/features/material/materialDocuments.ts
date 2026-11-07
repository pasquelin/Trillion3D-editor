import { MaterialAsset } from '@/model/materialAsset'
import { materialText, readMaterialText } from '@/model/materialMtlx'
import { createFileDocuments } from '@/stores/fileDocuments'

/**
 * The material files the editor holds, by path: what the material editor's tab shows, what
 * `material.*` edits, and what the scene's meshes wear while the edits are unsaved
 * (`materialLive.ts`). Held as the editor's document, written as MaterialX.
 */

/**
 * Files from elsewhere that hold what the editor does not write back — a second material, a
 * `look`, a `nodedef`, inputs of `standard_surface` beyond ADS's six — as ADS's `incomplete`: such
 * a file opens, and refuses to be saved over, since writing it again would delete the rest.
 */
const incomplete = new Map<string, readonly string[]>()

export const materialDocuments = createFileDocuments<MaterialAsset>({
  parse: value => MaterialAsset.parse(value),
  text: {
    read: (text, path) => {
      const { asset, extra } = readMaterialText(text, path)
      if (extra.length > 0) incomplete.set(path, extra)
      else incomplete.delete(path)
      return asset
    },
    write: (path, value) => {
      const extra = incomplete.get(path)
      if (extra)
        throw new Error(
          `${path} is a MaterialX file that holds more than the editor writes back (${extra.join(', ')}): saving it would delete them. Make a material of your own with material.create instead.`,
        )
      return materialText(value, path)
    },
  },
})

/** What the file held that a save would lose, or nothing. */
export const materialHoldsMore = (path: string): readonly string[] | null =>
  incomplete.get(path) ?? null
