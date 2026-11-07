import { runAction as run } from '@/core/actions/registry'
import { askConfirm } from '@/features/shell/dialogStore'
import { i18n } from '@/i18n/i18n'
import { freeCollectionName } from '@/project/collections'
import { startCollectionRename, useCollections } from './collectionsStore'

/**
 * What the left column's collections and the menus' rows do. Each one ends in an action, so a
 * person and an agent change collections through the same door; a refusal lands in the Output Log.
 */

const t = (key: string, options?: Record<string, string | number>) => i18n.t(key, options)

/**
 * « + », a collection's menu and a file's « Nouvelle collection… »: a collection under a free name,
 * holding the files it was made from, its name then typed where it is drawn, as a folder's.
 */
export async function createCollection(paths: readonly string[] = []): Promise<void> {
  const name = freeCollectionName(useCollections.getState().file, t('content.collections.newName'))
  const input = paths.length ? { name, paths } : { name }
  if ((await run('content.createCollection', input)).ok) startCollectionRename(name)
}

/** The name typed for a collection; the same name, or none, is an edit abandoned. */
export async function renameCollection(name: string, typed: string): Promise<void> {
  startCollectionRename(null)
  const to = typed.trim()
  if (to && to !== name) await run('content.renameCollection', { name, to })
}

export async function deleteCollection(name: string): Promise<void> {
  const title = t('content.collections.delete')
  const message = t('content.collections.deleteMessage', { name })
  if (await askConfirm(title, message, t('content.collections.deleteConfirm'), true))
    await run('content.deleteCollection', { name })
}

export async function addToCollection(name: string, paths: readonly string[]): Promise<void> {
  if (paths.length) await run('content.addToCollection', { name, paths })
}

export async function removeFromCollection(name: string, paths: readonly string[]): Promise<void> {
  if (paths.length) await run('content.removeFromCollection', { name, paths })
}

export async function setFavorite(path: string, favorite: boolean): Promise<void> {
  await run('content.setFavorite', { path, favorite })
}
