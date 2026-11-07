import { orElse } from '@shared/promises'
import type { FileOutcome } from '@shared/domain/fileOp'
import { pathIn, type FolderEntry } from '@shared/domain/folder'
import { runAction } from '@/core/actions/registry'
import { listEntries } from '@/features/content/fileOps'
import { projectFs, useProjectStore } from '@/stores/project'

/**
 * The two folder calls AI Desktop Studio's ported pickers make over its bridge
 * (`project.listFolder`, `project.newFolder`), answered by the open project's own files: the
 * editor has no main process, its project lives in the page (OPFS or a folder the person picked).
 *
 * Same contracts as the bridge's, so the callers keep ADS's lines: a folder that cannot be read
 * answers a rejection their `orElse` turns into nothing, and a creation says what the disk made.
 */

/**
 * What a folder holds, hidden entries left out unless asked for — `listFolder(relative, hidden)`.
 * A compiled model is a file here: it is one asset, and nothing is filed inside one, as ADS's
 * column picker files nothing inside a document kept as a folder (`useFolderColumns`).
 */
export async function listFolder(relative: string, hidden: boolean): Promise<FolderEntry[]> {
  const options = { includeTrash: hidden, includePrivate: hidden, groupModels: true }
  const entries = await listEntries(projectFs(), relative, options)
  return entries.map(({ path, name, kind }) => ({ path, name, kind }))
}

/** The bridge's `FileOutcome`, to the depth the pickers read. */
/** The files a folder holds, by name: what a new document's name is refused against. */
export async function fileNamesIn(relative: string): Promise<string[]> {
  const entries = await orElse(listFolder(relative, false), [])
  return entries.filter(entry => entry.kind === 'file').map(entry => entry.name)
}

export type FolderOutcome = Pick<FileOutcome, 'done' | 'refused'>

/** What a creation that did not happen answers, as ADS's does: nothing done, nothing refused. */
const NOT_MADE: FolderOutcome = { done: [], refused: [] }

/**
 * Makes `name` inside `folder`, through `files.mkdir` so an agent sees the same gesture. A name
 * already taken is refused rather than merged: `files.mkdir` does nothing on an existing folder,
 * and the picker would then report a folder it never made.
 */
export async function newFolder(folder: string, name: string): Promise<FolderOutcome> {
  const fs = useProjectStore.getState().fs
  const path = pathIn(folder, name)
  if (!fs || name.includes('/')) return NOT_MADE
  if (await fs.stat(path)) return { done: [], refused: [{ path, reason: 'exists' }] }

  const result = await runAction('files.mkdir', { path })
  return result.ok ? { done: [{ from: '', to: path }], refused: [] } : NOT_MADE
}
