import type { TFunction } from 'i18next'
import { isUnder } from '@shared/domain/folder'
import { THUMBNAILS_FOLDER } from '@shared/domain/project'
import { runAction } from '@/core/actions/registry'
import { openProjectAsset } from '@/features/content/contentCommands'
import { folderOf, kindWordOf } from '@/features/content/entryFacts'
import { documentFace, fileInk, KIND_ICON } from '@/features/content/kindStyle'
import { documentFileOf } from '@/features/document/documentKinds'
import { sameValues } from '@/helpers/objects'
import { useFilesAnswer } from '@/hooks/useFilesAnswer'
import { assetKindOf } from '@/model/project'
import { projectFs, useProjectStore, type FileChange } from '@/stores/project'
import type { FileSystem } from '@/vfs/types'
import { documentId, fileTitleOf, openDocumentIds, type HeldDocument } from './documents'
import {
  forgetRefusedDocument,
  readRecentDocumentsAgain,
  recentDocumentsIn,
  useRecentDocumentsRevision,
} from './recentDocuments'

/*
 * The recent documents as every list of them shows them — the start page's library family and
 * File › Recent documents ▸ —: one read, one face, one way to open one again.
 */

/**
 * The last list read of each project's file system, so a list drawn anew — File's submenu, mounted
 * at each opening of the menu — starts from it rather than from nothing. One entry per file
 * system, replaced at each read, gone with it.
 */
const lastRead = new WeakMap<
  FileSystem,
  { projectId: string; documents: readonly HeldDocument[] }
>()

/** What `fs` last answered for `projectId`; null when it has not answered yet. */
function lastReadOf(fs: FileSystem | null, projectId: string | null) {
  const held = fs ? lastRead.get(fs) : undefined
  return held && held.projectId === projectId ? held.documents : null
}

/** The list of `projectId` as `fs` holds it, kept as its last answer. */
async function readRecent(fs: FileSystem, projectId: string): Promise<readonly HeldDocument[]> {
  const documents = await recentDocumentsIn(fs, projectId)
  lastRead.set(fs, { projectId, documents })
  return documents
}

/** A read that failed changes nothing. */
const nothing = (): void => undefined

/**
 * Only a file gone wakes the list: a write adds no document, and a move or a trash inside the editor
 * already rewrites the list (`followRecentDocuments`), which reads it again. A thumbnail evicted is
 * no document, as `useFilesSettled`'s own filter says.
 */
const touches = ({ kind, path }: FileChange): boolean =>
  kind === 'remove' && !isUnder(path, THUMBNAILS_FOLDER)

const sameList = (
  held: readonly HeldDocument[] | null,
  next: readonly HeldDocument[] | null,
): boolean => (held === null || next === null ? held === next : sameValues(held, next))

/**
 * The open project's documents opened last, most recent first (`recentDocumentsIn`), read again
 * whenever the list may read otherwise. Null while it has not been read — never an empty list,
 * which says there is none —: the last list read of the project stands until then, and after a
 * read that failed. Null without a project.
 */
export function useRecentDocuments(): {
  projectId: string | null
  documents: readonly HeldDocument[] | null
} {
  const projectId = useProjectStore(state => state.project?.id ?? null)
  const fs = useProjectStore(state => state.fs)
  const revision = useRecentDocumentsRevision(projectId)
  const documents = useFilesAnswer<readonly HeldDocument[] | null>(
    (from: FileSystem) => (projectId ? readRecent(from, projectId) : Promise.resolve(null)),
    // A read that failed — a file that could not be looked at — leaves the list as it was.
    {
      none: lastReadOf(fs, projectId),
      failed: nothing,
      deps: [projectId, revision],
      touches,
      same: sameList,
    },
  )
  return { projectId, documents: projectId ? documents : null }
}

/**
 * How a recent document is drawn wherever it is listed: its name; the glyph and hue the Content
 * Browser gives its file — a document of its own its own glyph, never the plain sheet —; a
 * tooltip naming the kind and the folder of its file — and in the menu what opens it again, a
 * click (`documents.recentHint`); a tile of the library says that in the right column, as a
 * template's does (`documents.recentTileHint`) —; and what a search looks through: its name, its
 * kind and its folder, no word of the sentences around them.
 */
export function recentDocumentFace(
  { kind, path }: HeldDocument,
  root: string,
  t: TFunction,
  key: 'documents.recentHint' | 'documents.recentTileHint',
): { caption: string; icon: string; ink: string | undefined; hint: string; search: string } {
  const asset = assetKindOf(path)
  const caption = fileTitleOf(path)
  const kindWord = kindWordOf({ asset }, t)
  const folder = folderOf(documentFileOf(kind, path), root)
  return {
    caption,
    icon: documentFace(asset)?.icon ?? KIND_ICON[asset],
    ink: fileInk(asset),
    hint: t(key, { kind: kindWord, folder }),
    search: `${caption} ${kindWord} ${folder}`,
  }
}

/**
 * Opens `document` again, in the view it was last opened in: the code editor when it was read as
 * code, which a double-click would not choose for a file with an editor of its own; else as a
 * double-click in the browser opens it — a model by its source in a tab of its own. Refused — no
 * tab of it after —, its entry goes when the document is gone (`forgetRefusedDocument`). The list
 * is read again after, so a file the click found gone leaves it.
 */
export async function reopenRecentDocument(
  document: HeldDocument,
  projectId: string,
): Promise<void> {
  try {
    const { kind, path } = document
    if (kind === 'code') await runAction('code.open', { path })
    else await openProjectAsset(path, kind === 'model')
    if (!openDocumentIds().includes(documentId(kind, path)))
      await forgetRefusedDocument(projectFs(), projectId, document)
  } finally {
    readRecentDocumentsAgain()
  }
}
