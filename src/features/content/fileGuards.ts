import { foldForFileName, isSameFileName } from '@shared/domain/fileName'
import { isAtOrUnder } from '@shared/domain/folder'
import { followOpenDocuments } from '@/features/shell/Document/documentFollow'
import { PROJECT_FILE, Project } from '@/model/project'
import type { MoveOutcome } from '@/project/fileOps'
import { movedHint } from '@/project/layoutMigration'
import { refreshRoles } from '@/project/roleFolders'
import { followerOf } from '@/project/storedPaths'
import { scenePathOf, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import {
  basename,
  dirname,
  joinPath,
  normalizePath,
  type FileEntry,
  type FileSystem,
} from '@/vfs/types'
import { readDocument } from '@/model/documentNames'
import { isInTrash, isPrivatePath } from './fileOps'

/** What the file actions refuse, and what they keep in step after a file moves or goes. */

/**
 * A path an agent or a menu sent, cleaned; the project root, `.project.json` and what else the
 * editor keeps for itself (the role markers, `.index/`) refused — as ADS refuses every gesture
 * over them.
 */
export function editablePath(path: string): string {
  const clean = normalizePath(path)
  if (!clean) throw new Error('The project root itself cannot be changed')
  if (clean === PROJECT_FILE)
    throw new Error('.project.json describes the project: change it with project.update')
  if (isPrivatePath(clean))
    throw new Error(
      `${clean} is kept by the editor itself (a folder-role marker or .index/): it is not changed by hand`,
    )
  return clean
}

export function refuseTrash(path: string): void {
  if (isInTrash(path))
    throw new Error(`${path} is in the trash: use files.restore, files.delete or files.emptyTrash`)
}

/** Refuses removing what the editor stands on: the open scene and the start scene. */
export function refuseRemoving(path: string): void {
  const open = scenePathOf(useLevelStore.getState())
  if (open && isAtOrUnder(open, path))
    throw new Error(`${open} is the open scene: open another scene before deleting it`)
  const start = useProjectStore.getState().project?.startLevel
  if (start && isAtOrUnder(start, path))
    throw new Error(`${start} is the project's start scene: change it with project.update first`)
}

/**
 * `to`, or `to/<name of from>` when `to` is a folder that exists: "move it into there". The
 * source itself spelt another way is a rename: a store that folds case answers `stat` for it.
 */
export async function destinationFor(fs: FileSystem, from: string, to: string): Promise<string> {
  const clean = normalizePath(to)
  if (clean && isSameFileName(clean, from)) return clean
  const there = clean ? await fs.stat(clean) : { kind: 'folder' }
  return there?.kind === 'folder' ? joinPath(clean, basename(from)) : clean
}

/** The folders a request has read, each once, as ADS's plan reads one snapshot per request. */
export type FolderListings = Map<string, Promise<FileEntry[]>>

/**
 * Whether `target` is already another entry's — ADS's `planRename`: the folder's names read
 * folded, the source's own left out. Case alone is no duplicate, and a store that folds case
 * answers `stat` for the source itself under its new spelling.
 */
export async function takenBy(
  fs: FileSystem,
  source: string,
  target: string,
  listings: FolderListings = new Map(),
): Promise<boolean> {
  const folder = dirname(target)
  if ((await fs.stat(folder))?.kind !== 'folder') return false
  const listing = listings.get(folder) ?? fs.list(folder)
  listings.set(folder, listing)
  const name = foldForFileName(basename(target))
  return (await listing).some(
    entry => entry.path !== source && foldForFileName(entry.name) === name,
  )
}

/** Why a path names nothing — and, for a path of the old layout, where its file went. */
export function nothingAt(path: string): Error {
  return new Error(`Nothing at ${path}.${movedHint(path, useProjectStore.getState().roles)}`)
}

/**
 * After a batch of moves, what the editor holds follows the files as their documents did on
 * disk: every open document, the scene among them, follows its file, its tab, edits and history
 * with it, and the paths it stores (`followOpenDocuments`); the project takes its manifest back
 * when the move rewrote it — the start scene is one of its paths — and the roles are read again
 * when a folder moved, as a folder may carry one.
 */
export async function followMoves(fs: FileSystem, outcome: MoveOutcome): Promise<void> {
  const { followed, rewritten } = outcome
  followOpenDocuments(followed, await followerOf(fs, followed), rewritten)
  if (rewritten.includes(PROJECT_FILE)) {
    const project = Project.safeParse(await readDocument(fs, PROJECT_FILE))
    if (project.success) useProjectStore.setState({ project: project.data })
  }
  const landed = await Promise.all(followed.map(({ to }) => fs.stat(to)))
  if (landed.some(entry => entry?.kind === 'folder')) await refreshRoles()
}
