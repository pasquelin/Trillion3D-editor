import { isAtOrUnder } from '@shared/domain/folder'
import { runAction as run } from '@/core/actions/registry'
import { projectModules } from '@/engine/openProjectModules'
import { moduleOn } from '@/engine/projectModules'
import { DOCUMENT_KIND_SPECS, fileModuleOf } from '@/features/document/documentKinds'
import { offerModules } from '@/features/modules/moduleOff'
import { askConfirm } from '@/features/shell/dialogStore'
import { i18n } from '@/i18n/i18n'
import { placedModel } from '@/model/compiledModel'
import { opensAsSky } from '@/model/skybox'
import { onDisk } from '@/project/fileOps'
import { roleFolderOf } from '@/project/roleFolders'
import { writeLog } from '@/stores/editor'
import { projectFs } from '@/stores/project'
import { basename, dirname, joinPath } from '@/vfs/types'
import { selectEntries, startRename } from './contentStore'
import {
  freePath,
  isInTrash,
  NO_FACES,
  outermost,
  projectFaces,
  renamedFileName,
  type ListedEntry,
} from './fileOps'
import type { ContentViewChange } from './viewActions'
import { withoutCompanions } from '@shared/domain/companions'
import { messageOf } from '@shared/guards'

/**
 * What the Content Browser's gestures do. Each one ends in an action, so a person and an agent
 * change files through the same door; a refusal lands in the Output Log.
 */

const t = (key: string, options?: Record<string, string | number>) => i18n.t(key, options)

/** The browser's bar, tree and crumbs move it through the action an agent calls. */
export function viewContent(change: ContentViewChange): void {
  void run('content.view', change)
}

/**
 * Opens an asset as a double-click in the Content Browser does: a compiled model (`compiled`, its
 * folder as the browser lists it) in its own tab — never from the trash —, any other file by
 * `files.open`. The one door the browser and the Outliner's rows open a file through, each saying
 * what its listing already knows: no disk read between the click and the tab. A file whose editor
 * is of a module the project switched off opens nothing: the person is told, and offered the
 * Modules window.
 */
export async function openProjectAsset(path: string, compiled: boolean): Promise<void> {
  const module = compiled ? undefined : fileModuleOf(path)
  if (module !== undefined && !moduleOn(projectModules(), module))
    return void (await offerModules(module))
  if (!compiled) return void (await run('files.open', { path }))
  if (!isInTrash(path)) await run('model.open', { model: path })
}

/**
 * A double-click: a folder is entered, a panorama of the skyboxes folder opened as its sky — as
 * the picture it is while the project switches the sky off (`DocumentKindSpec.module`) —, any
 * other asset opened (`openProjectAsset`).
 */
export async function openEntry(
  entry: Pick<ListedEntry, 'path' | 'asset' | 'manifest'>,
): Promise<void> {
  if (entry.asset === 'folder') return void (await run('content.view', { folder: entry.path }))
  const skies = roleFolderOf('skyboxes')
  // No face asked first: the faces walk the project, and most files are no sky to begin with.
  // Unread, no face is known: a picture of the skyboxes folder then opens as its sky.
  if (
    moduleOn(projectModules(), DOCUMENT_KIND_SPECS.skybox.module) &&
    opensAsSky(entry.path, skies, NO_FACES) &&
    opensAsSky(entry.path, skies, await projectFaces(projectFs()).catch(() => NO_FACES))
  )
    return void (await run('skybox.openPicture', { source: entry.path }))
  await openProjectAsset(entry.path, entry.manifest !== undefined)
}

/** A selection opened: each of its files; with none, the last of its folders is entered. */
export async function openEntries(
  entries: readonly Pick<ListedEntry, 'path' | 'asset' | 'manifest'>[],
): Promise<void> {
  const files = entries.filter(entry => entry.asset !== 'folder')
  for (const entry of files.length ? files : entries.slice(-1)) await openEntry(entry)
}

/** A compiled model placed in the open scene, as a drag places it. */
export async function placeModel(manifest: string): Promise<void> {
  await run('level.addActor', placedModel(manifest))
}

export async function createFolder(parent: string): Promise<void> {
  const path = await freePath(onDisk(projectFs()), joinPath(parent, t('explorer.newFolderName')))
  if (!(await run('files.mkdir', { path })).ok) return
  selectEntries([path])
  startRename(path)
}

/** The name typed for an entry, given to its file (`renamedFileName`). */
export async function renameEntry(entry: ListedEntry, typed: string): Promise<void> {
  startRename(null)
  const name = renamedFileName(entry.name, entry.asset, typed)
  if (name === null) return
  const to = joinPath(dirname(entry.path), name)
  if ((await run('files.move', { from: entry.path, to })).ok) selectEntries([to])
}

export async function duplicateEntries(paths: readonly string[]): Promise<void> {
  const copies: string[] = []
  for (const from of withoutCompanions(paths, 'copy')) {
    const result = await run('files.copy', { from, to: dirname(from) })
    if (result.ok && typeof result.data === 'object' && result.data && 'path' in result.data)
      copies.push(String(result.data.path))
  }
  if (copies.length) selectEntries(copies)
}

/**
 * A drop of entries on a folder: ONE move of them all, as ADS's `files.move` takes its paths —
 * one journal, one walk of the project, one pass over its documents, however many were dragged.
 */
export async function moveEntries(paths: readonly string[], folder: string): Promise<void> {
  const from = outermost(paths).filter(
    path => dirname(path) !== folder && !isAtOrUnder(folder, path),
  )
  if (from.length) await run('files.move', { from, to: folder })
}

/** Asks, then trashes; answers whether the entries went. */
export async function deleteEntries(paths: readonly string[]): Promise<boolean> {
  if (!paths.length) return false
  const message =
    paths.length === 1
      ? t('content.delete.one', { name: basename(paths[0] ?? '') })
      : t('content.delete.many', { count: paths.length })
  if (!(await askConfirm(t('content.delete.title'), message, t('explorer.trashConfirm'), true)))
    return false
  return (await run('files.delete', { paths })).ok
}

export async function restoreEntries(paths: readonly string[]): Promise<void> {
  await run('files.restore', { paths })
}

export async function emptyTrash(): Promise<void> {
  if (
    await askConfirm(
      t('content.emptyTrash.title'),
      t('content.emptyTrash.message'),
      t('content.emptyTrash.confirm'),
      true,
    )
  )
    await run('files.emptyTrash', {})
}

export async function copyPaths(paths: readonly string[]): Promise<void> {
  try {
    await navigator.clipboard.writeText(paths.join('\n'))
    writeLog('info', 'content', t('content.log.copied', { count: paths.length }))
  } catch (error) {
    writeLog('warning', 'content', messageOf(error))
  }
}
