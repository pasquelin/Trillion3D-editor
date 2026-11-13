import { z } from 'zod'
import { AssetKind } from '@shared/domain/assetKind'
import { assetOfPath, isAssetType, type Asset, type AssetType } from '@shared/domain/asset'
import { FILE_KIND_OF_TYPE, type CloudAsset } from '@shared/domain/cloudAsset'
import { runAction } from '@/core/actions/registry'
import {
  ASSET_MIME,
  assetFromDrag,
  assetsFromDrag,
  startAssetDrag as startContentDrag,
  typedAssetMime,
} from '@/features/content/assetDrag'
import { currentProject, isOpenProject } from '@/stores/project'
import { dragChannel, type DragLike } from './drag'

/**
 * The drag of an asset, as AI Desktop Studio's ported drop targets read it — on the editor's own
 * wire format, the Content Browser's `application/x-t3d-asset` (`features/content/assetDrag.ts`),
 * so a file dragged out of the browser lands on them as it lands on the viewport. An asset of the
 * account's library flies under the same types and is downloaded at the drop, as in ADS.
 */

/**
 * Announced when what is flying is an asset of the account's library, which the project does not
 * hold yet: ADS's `LIBRARY_DRAG_TYPE`. Only the drop reads it, where the difference is a download.
 * Not under the typed prefix below, which would read `cloud` as the kind being carried. A copy:
 * dropping it takes nothing away from the library, and `copy` puts the "+" under the pointer.
 */
const LIBRARY_ASSET = dragChannel('application/x-t3d-cloud-asset', 'copy')

/**
 * What every type naming the kind being carried starts with (`typedAssetMime`).
 *
 * Putting the kind in the MIME type is the one place a target can read it in time to say whether
 * it would accept the drop — `getData` answers nothing until the drop itself.
 */
const TYPED_PREFIX = typedAssetMime('')

/** Announces the drag under the Content Browser's types, and under the typed one too. */
export function startAssetDrag(
  event: DragLike,
  asset: {
    id: string
    type: AssetType
  },
): void {
  // The typed MIME is announced there too: the browser's drag names its kind for every file.
  const dragged = { path: asset.id, kind: asset.type }
  startContentDrag(event, dragged, [dragged])

  // NARROWED after the channels, which allow both. Dropping an asset takes nothing away from the
  // shelf it came from, and `copy` is what puts the "+" under the pointer rather than the arrow.
  if (event.dataTransfer) event.dataTransfer.effectAllowed = 'copy'
}

/**
 * The same drag, for an asset still only in the account's library — ADS's `startLibraryDrag`.
 * Announced under the SAME types a project file uses, under the kind it lands as: a target decides
 * from what is flying, and a library mesh is a model. Its plain type holds no path, so a reader
 * that wants a project file now finds none, and only `droppedAsset` brings it in.
 */
export function startLibraryDrag(event: DragLike, asset: Pick<CloudAsset, 'id' | 'type'>): void {
  const transfer = event.dataTransfer
  if (!transfer) return
  const kind = FILE_KIND_OF_TYPE[asset.type]
  LIBRARY_ASSET.start(event, asset.id)
  transfer.setData(ASSET_MIME, JSON.stringify({ remote: asset.id, kind }))
  transfer.setData(typedAssetMime(kind), asset.id)
}

/** Whether what flies is an asset of the library: a surface that needs a file it holds refuses it. */
export const carriesLibraryAsset = LIBRARY_ASSET.carries

/** The library asset a drop brings, read now: the event is emptied once its handler returns. */
export const libraryAssetFrom = LIBRARY_ASSET.idFrom

/**
 * The kind being dragged, readable DURING the drag — which the identifier is not.
 *
 * `null` when the drag is not one of ours, or comes from a surface that announced only the plain
 * type. A target that gets `null` should fall back to accepting, not to refusing: a drop that
 * silently does nothing is worse than one that lands somewhere sensible.
 */
export function draggedAssetType(event: DragLike): AssetType | null {
  // One read of `types`: it is a fresh array on every access, and this runs on every `dragover`.
  const announced = event.dataTransfer?.types.find(type => type.startsWith(TYPED_PREFIX))
  if (!announced) return null

  // Lowercased by the browser, as every type is: `levelSequence` comes back `levelsequence`.
  const kind = announced.slice(TYPED_PREFIX.length).toLowerCase()
  return AssetKind.options.find(type => type.toLowerCase() === kind) ?? null
}

/** What `cloud.pull` answers of an asset, as far as a gesture needs it. */
const Pulled = z.object({
  outcomes: z.array(
    z.object({
      ok: z.boolean(),
      path: z.string().optional(),
      alreadyHere: z.boolean().optional(),
    }),
  ),
})

/**
 * Library assets brought into the project, through the action an agent calls: the band above the
 * Content Browser follows them. Nothing answers once the project they were asked in is left: they
 * landed there, and their paths mean nothing in the one open. The action has said what failed.
 */
export async function pullThroughAction(
  remoteAssetIds: readonly string[],
): Promise<z.infer<typeof Pulled>['outcomes']> {
  const aim = currentProject()?.aim
  const result = await runAction('cloud.pull', { remoteAssetIds }, 'ui')
  if (aim && !isOpenProject(aim)) return []
  const pulled = result.ok ? Pulled.safeParse(result.data) : null
  return pulled?.success ? pulled.data.outcomes : []
}

/** One asset brought in, or already here: its file, or `null` when it did not come. */
export async function fetchOne(remoteAssetId: string): Promise<Asset | null> {
  const [outcome] = await pullThroughAction([remoteAssetId])
  return outcome?.ok && outcome.path ? assetOfPath(outcome.path) : null
}

/**
 * The dropped asset, resolved once here rather than by each surface that takes one — and fetched
 * first when what was dragged came from the library, as ADS's `droppedAsset` does.
 *
 * **Every read of the event happens before the first `await`**, and that is not a style choice:
 * a `DragEvent` is recycled once the handler returns, so `dataTransfer` is empty by the time a
 * promise settles. Callers must therefore call this synchronously from `onDrop`.
 *
 * A folder is not an asset: it answers `null`, as a drag of no asset of ours does.
 */
export async function droppedAsset(event: DragLike): Promise<Asset | null> {
  const remote = libraryAssetFrom(event)
  const dragged = assetFromDrag(event)
  if (remote) return await fetchOne(remote)
  if (!dragged || !isAssetType(dragged.kind)) return null
  return assetOfPath(dragged.path, dragged.kind)
}

/**
 * Every asset a drop brings, for a target that takes several: the browser's whole drag, or the one
 * asset of the library, fetched first. Read as `droppedAsset` is, before the first `await`.
 */
export async function droppedAssets(event: DragLike): Promise<Asset[]> {
  const remote = libraryAssetFrom(event)
  const dragged = assetsFromDrag(event)
  if (remote) {
    const asset = await fetchOne(remote)
    return asset ? [asset] : []
  }
  return dragged.flatMap(({ path, kind }) => (isAssetType(kind) ? [assetOfPath(path, kind)] : []))
}
