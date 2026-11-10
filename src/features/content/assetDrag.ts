import { isAssetType } from '@shared/domain/asset'
import { parsedJson } from '@shared/text'
import { dragListChannel, type DragLike } from '@/helpers/drag'
import { dirname } from '@/vfs/types'
import { isAtOrUnder } from '@shared/domain/folder'
import type { EntryKind } from './fileOps'

/**
 * What a project file carries when it is dragged out of the Content Browser. Other panels read
 * `application/x-t3d-asset` (`{ path, kind }`, the entry under the pointer) to take a drop:
 * the viewport places a model, the Details panel fills a texture field.
 */
export const ASSET_MIME = 'application/x-t3d-asset'
/** Every dragged entry, `[{ path, kind }]`, for a target that takes several. */
const ASSETS_MIME = 'application/x-t3d-assets'
/** The Content Browser's own channel: what a drop on one of its folders moves. */
const PATHS = dragListChannel('application/x-t3d-content-paths')

export type DraggedAsset = { path: string; kind: EntryKind }

/**
 * The drag type that names the kind carried, `application/x-t3d-asset+texture`: the one thing a
 * target can read DURING the hover, so an `AssetDropTarget` refuses a sound before it is dropped
 * (`helpers/assetDrag.ts` reads it). `typedAssetMime('')` is what every one of them starts with.
 */
export const typedAssetMime = (kind: string): string => `${ASSET_MIME}+${kind}`

/** Kept from the drag's start: a hover cannot read the data, only its types. */
let carried: readonly string[] | null = null

/**
 * `paths` is what a drop on a folder of the browser moves, the dragged assets' own paths unless
 * said: a compiled model places its manifest and moves its whole folder.
 */
export function startAssetDrag(
  event: DragLike,
  lead: DraggedAsset,
  all: readonly DraggedAsset[],
  paths: readonly string[] = all.map(asset => asset.path),
): void {
  const transfer = event.dataTransfer
  if (!transfer) return
  transfer.setData(ASSET_MIME, JSON.stringify(lead))
  // The kind again, in the type itself, for a target to read during the hover.
  if (lead.kind !== 'folder') transfer.setData(typedAssetMime(lead.kind), lead.path)
  transfer.setData(ASSETS_MIME, JSON.stringify(all))
  PATHS.start(event, paths)
  transfer.setData('text/plain', paths.join('\n'))
  // Copy for the viewport and the Details panel, move for the folders of the browser.
  transfer.effectAllowed = 'copyMove'
  carried = paths
}

export function endAssetDrag(): void {
  carried = null
}

/** What the browser's own drag carries, while one is under way. */
export const carriedPaths = (): readonly string[] | null => carried

export const carriesContentPaths = PATHS.carries

export const pathsFromDrag = PATHS.idsFrom

/** Whether what is being dragged may land in `folder`: not into itself, not where it already is. */
export function canMoveInto(folder: string, paths: readonly string[] | null = carried): boolean {
  if (!paths?.length) return false
  return paths.every(path => !isAtOrUnder(folder, path) && dirname(path) !== folder)
}

const isEntryKind = (value: unknown): value is EntryKind => value === 'folder' || isAssetType(value)

function draggedAssetOf(value: unknown): DraggedAsset | null {
  if (typeof value !== 'object' || value === null) return null
  const path = 'path' in value ? value.path : null
  const kind = 'kind' in value ? value.kind : null
  return typeof path === 'string' && isEntryKind(kind) ? { path, kind } : null
}

/** The JSON a drag holds under `type`, or none: another page's data under it is ignored too. */
const dragJson = (event: DragLike, type: string): unknown =>
  parsedJson(event.dataTransfer?.getData(type) ?? '')

/** The asset a drop brings, for panels outside the browser; null for any other drag. */
export const assetFromDrag = (event: DragLike): DraggedAsset | null =>
  draggedAssetOf(dragJson(event, ASSET_MIME))

/** Every asset a drop brings, for a target that takes several; none for any other drag. */
export function assetsFromDrag(event: DragLike): DraggedAsset[] {
  const value = dragJson(event, ASSETS_MIME)
  return Array.isArray(value) ? value.flatMap(one => draggedAssetOf(one) ?? []) : []
}

/** Whether a hover carries a project asset (the data itself is readable only at the drop). */
export const carriesAsset = (event: DragLike): boolean =>
  event.dataTransfer?.types.includes(ASSET_MIME) ?? false
