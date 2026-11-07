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
import { actorById } from '@/model/hierarchy'
import { useLevelStore } from '@/stores/level'
import { dropTargetAt, hasMissed, landWaitedDrop } from './dropAsset'

/** Whether the actor a drop falls on can take what the tile makes: only a mesh wears a material. */
function canTake(entry: LibraryEntry, under: string | null): boolean {
  const level = useLevelStore.getState().level
  const actor = level && under !== null ? actorById(level, under) : undefined
  return actor !== undefined && (entry.kind !== 'material' || actor.kind === 'mesh')
}

/** Where a tile of the library lands on the scene: its document made, then dropped as that file. */
export async function dropLibraryTile(
  viewport: Viewport,
  carried: string,
  x: number,
  y: number,
): Promise<void> {
  const entry = carriedTile(carried)
  const drop = entry && sceneDropOf(entry)
  if (!entry || !drop) return
  // One pick for the whole drop, before anything is written: no file made for nothing.
  const target = await dropTargetAt(viewport, x, y)
  const name = i18n.t(entry.caption)
  // Missed already, the view gone or the scene changed: that, rather than a want of an actor.
  if (hasMissed(target))
    return writeLog('warning', 'viewport', i18n.t('library.dropMissed', { name }))
  if (drop === 'wear' && !canTake(entry, target.under))
    return writeLog('warning', 'viewport', i18n.t('library.dropNeedsActor', { name }))
  const asset = madeAsset(entry, await makeFromLibrary(entry, false))
  // Its file written first, which takes its time: the scene may no longer be the one it fell on.
  if (asset) landWaitedDrop(asset, target, name)
}
