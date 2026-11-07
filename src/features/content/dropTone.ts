import { carriesLibraryAsset } from '@/helpers/assetDrag'
import type { DragLike, DropTone } from '@/helpers/drag'
import { carriesContentPaths } from './assetDrag'
import { carriesDiskFiles } from './dropFiles'
import { isInTrash } from './fileOps'

/**
 * How a folder of the browser answers a drag that is not its own list's — ADS's
 * `externalFileDropTone`. Every file of the disk imports, whatever its kind, so the answer needs
 * no name (which Chromium hides until the drop): accepted, unless it would land in the trash.
 */
export function diskDropTone(event: DragLike, folder: string): DropTone | null {
  if (!carriesDiskFiles(event)) return null
  return isInTrash(folder) ? 'refused' : 'accepted'
}

/**
 * Whether a drag comes from ELSEWHERE than the list that asks — the disk, or another surface of the
 * browser. A list's own pick-up rides `rowDrag`, as in ADS; `picked` is what it picked up.
 */
export const fromElsewhere = (event: DragLike, picked: readonly string[] | null): boolean =>
  carriesDiskFiles(event) ||
  carriesLibraryAsset(event) ||
  (carriesContentPaths(event) && picked === null)
