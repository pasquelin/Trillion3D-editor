import type { DragEvent } from 'react'
import { act } from '@/core/actions/registry'
import { libraryAssetFrom } from '@/helpers/assetDrag'
import {
  canMoveInto,
  carriedPaths,
  carriesContentPaths,
  endAssetDrag,
  pathsFromDrag,
} from './assetDrag'
import { moveEntries } from './contentCommands'
import { carriesDiskFiles, droppedFiles } from './dropFiles'
import { isInTrash } from './fileOps'
import { importIncoming } from './importFiles'

/** A drop on a folder of the browser, wherever it is drawn: the tree, a tile, a row, the files. */

/** Whether `folder` takes the drag under way. Files of the disk go anywhere but the trash. */
export const folderAccepts = (folder: string): boolean =>
  carriedPaths() ? canMoveInto(folder) : !isInTrash(folder)

/**
 * Moves the browser's entries into `folder`, imports the disk's files there, or downloads an
 * asset of the account's library straight into it — ADS's `landAssetIn`. One the project already
 * holds is not downloaded again: its row says « Déjà dans le projet » and where.
 */
export function dropInto(event: DragEvent<HTMLElement>, folder: string): void {
  const remote = libraryAssetFrom(event)
  if (remote) {
    if (!isInTrash(folder)) act('cloud.pull', { remoteAssetIds: [remote], folder })
    return
  }
  if (carriesContentPaths(event)) {
    const paths = pathsFromDrag(event)
    endAssetDrag()
    if (canMoveInto(folder, paths)) void moveEntries(paths, folder)
    return
  }
  if (!carriesDiskFiles(event) || isInTrash(folder)) return
  // Read now: the browser empties the drop's items once this handler returns.
  void droppedFiles(event.dataTransfer).then(files => importIncoming(files, folder))
}
