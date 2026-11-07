import i18next from 'i18next'
import { assetOfPath, type Asset, type AssetType } from '@shared/domain/asset'
import { importFiles } from '@/features/content/importFiles'
import type { DragLike, DropTone } from '@/helpers/drag'
import { assetKindOf } from '@/model/project'
import { writeLog } from '@/stores/editor'

/**
 * Files dragged in from the desktop, as AI Desktop Studio's ported drop targets take them — the
 * four calls `AssetDropTarget` makes, on the editor's own import (`features/content/importFiles`):
 * ADS hands the files to its main process, the editor writes them into the project from the page.
 */

type ExternalAssetReceiver = (asset: Asset) => boolean | void

/** The kind a file of the disk would be once imported. Every file imports; `other` is a kind too. */
function importableAssetTypeOf(name: string): AssetType {
  return assetKindOf(name)
}

function reportFilesNotPlaced(names: readonly string[]): void {
  if (names.length === 0) return
  writeLog(
    'warning',
    'files',
    i18next.t('activity.notPlacedFiles', { count: names.length, names: names.join(', ') }),
  )
}

/**
 * Imports the files a surface takes, then hands each one over as the asset it became.
 *
 * `_internal` is ADS's `internal`: « a resource of the document, not a file of the tree » (§7,
 * G-V). The editor's documents only ever reference project files, so every file lands in the tree.
 */
export async function importExternalFilesInto(
  files: readonly File[] | FileList,
  accepts: readonly AssetType[],
  onImported: ExternalAssetReceiver,
  _internal?: true,
): Promise<void> {
  const wanted: File[] = []
  const refused: string[] = []
  for (const file of files) {
    const type = importableAssetTypeOf(file.name)
    if (accepts.includes(type)) wanted.push(file)
    else refused.push(file.name)
  }
  reportFilesNotPlaced(refused)
  if (wanted.length === 0) return
  for (const path of await importFiles(wanted)) onImported(assetOfPath(path))
}

export function carriesExternalFiles(event: DragLike): boolean {
  return event.dataTransfer?.types.includes('Files') ?? false
}

export function externalFileTargetTone(
  event: DragLike,
  accepts: readonly AssetType[],
): DropTone | null {
  if (!carriesExternalFiles(event)) return null
  const names = externalFileNames(event)
  if (names.length === 0) return 'neutral'
  return dropToneOf(names.map(name => accepts.includes(importableAssetTypeOf(name))))
}

function dropToneOf(accepted: readonly boolean[]): DropTone {
  if (accepted.every(Boolean)) return 'accepted'
  return accepted.some(Boolean) ? 'partial' : 'refused'
}

function externalFileNames(event: DragLike): string[] {
  const transfer = event.dataTransfer
  if (!transfer) return []
  const files = [...transfer.files]
  if (files.length > 0) return files.map(file => file.name)
  return Array.from(transfer.items ?? [])
    .filter(item => item.kind === 'file')
    .map(item => item.getAsFile()?.name ?? '')
    .filter(Boolean)
}
