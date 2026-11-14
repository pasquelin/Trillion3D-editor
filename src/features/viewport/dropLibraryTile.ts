import type { Viewport } from '@/engine/viewport'
import type { LibraryEntry } from '@/features/library/libraryCatalog'
import {
  carriedTile,
  madeAsset,
  makeFromLibrary,
  sceneDropOf,
} from '@/features/library/libraryMaking'
import { writeLog } from '@/stores/editor'
import { i18n } from '@/i18n/i18n'
import { dropTargetAt, hasMissed, SCENE_DROPS, type DropSite } from './dropAsset'

/**
 * Whether the actor a drop falls on — of the world the view shows: the scene's, or a sequence's
 * own — takes what the tile makes (`DropSite.takes`): asked before its file is made.
 */
const canTake = (entry: LibraryEntry, site: DropSite, under: string | null): boolean =>
  under !== null && site.takes(entry.kind, under)

/**
 * Where a tile of the library lands on the view's `site`: its document made, then dropped as that
 * file.
 */
export async function dropLibraryTile(
  viewport: Viewport,
  carried: string,
  x: number,
  y: number,
  site: DropSite = SCENE_DROPS,
): Promise<void> {
  const entry = carriedTile(carried)
  const drop = entry && sceneDropOf(entry)
  if (!entry || !drop) return
  // One pick for the whole drop, before anything is written: no file made for nothing.
  const target = await dropTargetAt(viewport, x, y, site)
  const name = i18n.t(entry.caption)
  // Missed already, the view gone or the scene changed: that, rather than a want of an actor.
  if (hasMissed(target))
    return writeLog('warning', 'viewport', i18n.t('library.dropMissed', { name }))
  if (drop === 'wear' && !canTake(entry, site, target.under))
    return writeLog('warning', 'viewport', i18n.t('library.dropNeedsActor', { name }))
  const asset = madeAsset(entry, await makeFromLibrary(entry, false))
  // Its file written first, which takes its time: the scene may no longer be the one it fell on.
  if (asset) site.land(asset, target, name)
}
