import { useEffect } from 'react'
import { create } from 'zustand'
import { isInTrash } from '@/features/content/fileOps'
import { documentFileOf } from '@/features/document/documentKinds'
import { sameValues } from '@/helpers/objects'
import { modelImageOf } from '@/model/modelImage'
import { isScenePath } from '@/model/project'
import {
  isRecentDocumentsKey,
  storedRecentDocuments,
  storeRecentDocuments,
  type StoredRecent,
} from '@/project/recentDocuments'
import { openGltf } from '@/runtime/gltfContainer'
import { documentIn, SCENE_DOCUMENT, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import type { FileSystem } from '@/vfs/types'
import { DocumentKind, onDocumentOpened, type HeldDocument } from './documents'

/**
 * How many the centre lists, and the list keeps: the tiles of the library's « Documents récents »
 * family, and the rows of File › Recent documents ▸.
 */
export const RECENT_DOCUMENTS = 8

/**
 * Bumped whenever the list may read otherwise: written here or by another tab of the project, or
 * its files changed where the editor hears nothing of it.
 */
const revision = create<{ count: number }>(() => ({ count: 0 }))

/** Has what shows the list read it again: its files may have changed behind the editor's back. */
export const readRecentDocumentsAgain = (): void =>
  revision.setState(state => ({ count: state.count + 1 }))

/**
 * Changes whenever the list should be read again (`revision`): a dependency for what shows it. A
 * tab of the project writing the list is heard (`storage`); a folder on disk tells the editor
 * nothing of its changes, so coming back to the page reads it again, as the project's other
 * readers do (`untilFilesChange`).
 */
export function useRecentDocumentsRevision(projectId: string | null): number {
  useEffect(() => {
    if (!projectId) return
    const heard = (event: StorageEvent) => {
      if (isRecentDocumentsKey(event.key, projectId)) readRecentDocumentsAgain()
    }
    window.addEventListener('storage', heard)
    window.addEventListener('focus', readRecentDocumentsAgain)
    return () => {
      window.removeEventListener('storage', heard)
      window.removeEventListener('focus', readRecentDocumentsAgain)
    }
  }, [projectId])
  return revision(state => state.count)
}

const openProjectId = (): string | undefined => useProjectStore.getState().project?.id

/**
 * An entry as this build knows it; null for a kind it does not know. Such an entry is another
 * build's — older or newer, in another tab —: kept as it is, only not shown.
 */
function knownOf({ kind, path }: StoredRecent): HeldDocument | null {
  const known = DocumentKind.safeParse(kind)
  return known.success ? { kind: known.data, path } : null
}

/** Writes `documents` over `before`, the list as just read, when they differ. */
function keep(
  projectId: string,
  before: readonly StoredRecent[],
  documents: readonly StoredRecent[],
): void {
  if (sameValues(before, documents)) return
  storeRecentDocuments(projectId, documents)
  readRecentDocumentsAgain()
}

/** Each file once, where it stands first: two views of one file are one document. */
const oncePerPath = (documents: readonly StoredRecent[]): StoredRecent[] =>
  documents.filter((held, at) => documents.findIndex(one => one.path === held.path) === at)

/**
 * `document` opened: first of the project's list, which keeps `RECENT_DOCUMENTS` this build shows,
 * and beside them as many of the kinds it does not know — never counted against the shown ones,
 * never growing without end.
 */
export function noteRecentDocument(projectId: string, document: HeldDocument): void {
  const held = storedRecentDocuments(projectId)
  const all = oncePerPath([document, ...held])
  const known = all.filter(one => knownOf(one) !== null)
  const unknown = all.filter(one => knownOf(one) === null)
  keep(projectId, held, [
    ...known.slice(0, RECENT_DOCUMENTS),
    ...unknown.slice(0, RECENT_DOCUMENTS),
  ])
}

/**
 * The open project's list after files moved: each document where `place` says its file went
 * (its own path when it stayed), off the list for `null` — gone, or to the trash. One of a kind
 * this build does not know stays as it is: what file it stands for is its build's to say.
 */
export function followRecentDocuments(place: (document: HeldDocument) => string | null): void {
  const projectId = openProjectId()
  if (!projectId) return
  const held = storedRecentDocuments(projectId)
  const followed = held.flatMap(one => {
    const known = knownOf(one)
    const path = known ? place(known) : one.path
    return path === null ? [] : [{ ...one, path }]
  })
  keep(projectId, held, oncePerPath(followed))
}

/**
 * Whether `document`'s file is in the project, out of the trash; null when its look threw, which
 * is no answer that it is gone. The project's file systems (`handleFs`, in the browser's storage
 * and on a folder of the disk alike) answer `null` for every lookup that fails — a folder whose
 * permission lapsed among them, which then reads as gone —, and throw only when the entry they
 * found cannot be read; another file system may throw on a lookup.
 */
async function standing(fs: FileSystem, { kind, path }: HeldDocument): Promise<boolean | null> {
  const file = documentFileOf(kind, path)
  if (isInTrash(file)) return false
  const entry = await fs.stat(file).catch(() => undefined)
  return entry === undefined ? null : entry?.kind === 'file'
}

/**
 * Whether `path`, an image a model carries, is in that model still; true for any other document.
 * Read for a reopening refused only: the list's own reads look at the model's file alone.
 */
async function carried(fs: FileSystem, path: string): Promise<boolean> {
  const image = modelImageOf(path)
  if (!image) return true
  const { images } = openGltf(await fs.read(image.model)).json
  return image.index < (Array.isArray(images) ? images.length : 0)
}

/**
 * A reopening of `document` refused: its entry leaves the project's list for good when the
 * document is gone — its file no longer in the project, or an image its model no longer carries,
 * which the list's reads do not see. A gesture's result, where the list's reads write nothing.
 * What could not be looked at stays, and a project left meanwhile is not written.
 */
export async function forgetRefusedDocument(
  fs: FileSystem,
  projectId: string,
  document: HeldDocument,
): Promise<void> {
  const stands = await standing(fs, document)
  const gone =
    stands === false || (stands === true && !(await carried(fs, document.path).catch(() => true)))
  if (!gone || openProjectId() !== projectId) return
  const now = storedRecentDocuments(projectId)
  keep(
    projectId,
    now,
    now.filter(one => one.path !== document.path),
  )
}

/** The project's list as this build knows it, each with whether it stands. */
async function lookedAt(fs: FileSystem, projectId: string) {
  const known = storedRecentDocuments(projectId).flatMap(one => knownOf(one) ?? [])
  const stands = await Promise.all(known.map(document => standing(fs, document)))
  return known.map((document, at) => ({ document, stands: stands[at] }))
}

/**
 * The project's recent documents, most recent first, those whose file is in the project — not
 * deleted, gone to the trash, moved outside the editor. Only a read: it writes nothing, as a file
 * may be gone for the blink a move takes before the move carries its document
 * (`followRecentDocuments`). It fails when a file could not be looked at: a list without it would
 * say less than the project holds — « none » when it was the only one.
 */
export async function recentDocumentsIn(
  fs: FileSystem,
  projectId: string,
): Promise<HeldDocument[]> {
  const looked = await lookedAt(fs, projectId)
  if (looked.some(({ stands }) => stands === null))
    throw new Error('a recent document could not be looked at')
  return looked.flatMap(({ document, stands }) => (stands ? [document] : []))
}

/**
 * Takes off the project's list what is no longer in the project — deleted, moved outside the
 * editor —: once, as the project opens (`followProjectChange`), its own moves settled and no
 * move of the editor's begun, before any scene of it opens or none does. What could not be
 * looked at stays; the list is read again after the looks, so a document opened meanwhile stays
 * too. A project left meanwhile is not written.
 */
export async function pruneRecentDocuments(fs: FileSystem, projectId: string): Promise<void> {
  const looked = await lookedAt(fs, projectId)
  const gone = new Set(
    looked.flatMap(({ document, stands }) => (stands === false ? [document.path] : [])),
  )
  if (gone.size === 0 || openProjectId() !== projectId) return
  const now = storedRecentDocuments(projectId)
  const kept = now.filter(one => !gone.has(one.path))
  keep(projectId, now, kept)
}

/**
 * For the page's life: every document opened goes first of its project's list — a tab laid down
 * for it (`onDocumentOpened`), or a scene opened in the scene's tab. The scene a project opens on
 * — a reload's, another project's — comes with no gesture, and a scene renamed or read again is
 * the same opening: neither is one.
 */
export function startRecentDocuments(): () => void {
  const note = (document: HeldDocument) => {
    const projectId = openProjectId()
    if (projectId) noteRecentDocument(projectId, document)
  }
  const stopTabs = onDocumentOpened(note)
  const stopScenes = useLevelStore.subscribe((state, before) => {
    const scene = documentIn(state, SCENE_DOCUMENT)
    const was = documentIn(before, SCENE_DOCUMENT)
    if (!scene?.path || scene.path === was?.path || scene.opening === was?.opening) return
    // A model open as a scene is no scene.
    if (!isScenePath(scene.path)) return
    if (!useProjectStore.getState().opening) note({ kind: 'level', path: scene.path })
  })
  return () => {
    stopTabs()
    stopScenes()
  }
}
