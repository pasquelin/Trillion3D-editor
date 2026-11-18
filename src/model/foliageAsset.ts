import { z } from 'zod'
import { currentNames } from '@shared/legacyNames'
import { basename } from '@/vfs/types'
import {
  FoliageInstanceSettings,
  FoliagePainting,
  FoliagePlacement,
  FoliageProcedural,
  type FoliageType,
} from './foliage'

/**
 * The foliage type asset: a foliage type's mesh and settings in a file of the project, which
 * every scene's palette can hold. A scene keeps a copy
 * of them beside its instances, so it draws without the file; the file is what the copies follow
 * (`foliageAssetSync.ts`).
 */

export const FOLIAGE_TYPE_EXTENSION = '.foliage.json'
const FORMAT = 'trillion3d.foliageType'

export const FoliageTypeAsset = z.object({
  format: z.literal(FORMAT),
  version: z.literal(1),
  /** The compiled model's manifest; empty for none yet. */
  mesh: z.string(),
  painting: FoliagePainting,
  placement: FoliagePlacement,
  instance: FoliageInstanceSettings,
  procedural: FoliageProcedural,
})
type FoliageTypeAsset = z.infer<typeof FoliageTypeAsset>

/** What of a type its asset holds. */
export type SharedSettings = Pick<
  FoliageType,
  'mesh' | 'painting' | 'placement' | 'instance' | 'procedural'
>

export const isFoliageTypePath = (path: string): boolean =>
  path.toLowerCase().endsWith(FOLIAGE_TYPE_EXTENSION)

function foliageTypeAsset(settings: SharedSettings): FoliageTypeAsset {
  const { mesh, painting, placement, instance, procedural } = settings
  return { format: FORMAT, version: 1, mesh, painting, placement, instance, procedural }
}

/** The file's text: two-space JSON, as the scenes are written. */
export const foliageTypeAssetText = (settings: SharedSettings): string =>
  `${JSON.stringify(foliageTypeAsset(settings), null, 2)}\n`

/** The asset a file holds, under the names it holds now (`currentNames`), or why it holds none. */
export function parseFoliageTypeAsset(text: string): FoliageTypeAsset {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error('A foliage type file is JSON')
  }
  const parsed = FoliageTypeAsset.safeParse(currentNames(FoliageTypeAsset, data))
  if (!parsed.success) throw new Error(`Not a foliage type: ${parsed.error.issues[0]?.message}`)
  return parsed.data
}

/** Whether a type's copy is what its asset holds. */
export const sameSettings = (one: SharedSettings, other: SharedSettings): boolean =>
  foliageTypeAssetText(one) === foliageTypeAssetText(other)

/** The name the palette gives an asset's type: its file's. */
export function foliageTypeNameOf(path: string): string {
  const file = basename(path)
  if (!isFoliageTypePath(file)) return file
  return file.slice(0, file.length - FOLIAGE_TYPE_EXTENSION.length) || file
}
