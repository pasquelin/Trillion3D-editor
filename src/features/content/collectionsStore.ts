import { create } from 'zustand'
import { messageOf } from '@shared/guards'
import {
  COLLECTIONS_FILE,
  NO_COLLECTIONS,
  collectionsFileOf,
  readCollections,
  type CollectionsFile,
} from '@/project/collections'
import { editJsonFile } from '@/project/jsonFile'
import { writeLog } from '@/stores/editor'
import { onFileChange, useProjectStore } from '@/stores/project'
import type { FileSystem } from '@/vfs/types'

/**
 * The open project's collections and favourites, as `.collections.json` holds them — in a store
 * the browser's left column, its menus and the actions all read, and read again whenever the file
 * changes: a move rewrites it on disk (`followStoredPaths`), behind this store's back.
 */
export const useCollections = create<{
  file: CollectionsFile
  /** The collection whose name is being typed in the left column, if any. */
  renaming: string | null
}>(() => ({ file: NO_COLLECTIONS, renaming: null }))

const set = useCollections.setState

export function startCollectionRename(name: string | null): void {
  set({ renaming: name })
}

/** Which read is the latest: an answer for a project since closed is no answer. */
let asked = 0

async function reload(fs: FileSystem | null): Promise<void> {
  const ticket = ++asked
  if (!fs) return set({ file: NO_COLLECTIONS })
  try {
    const file = await readCollections(fs)
    if (ticket === asked) set({ file })
  } catch (error) {
    // Shown empty rather than stale, and said: a hand-edited file broken is the project's.
    if (ticket === asked) set({ file: NO_COLLECTIONS })
    writeLog('warning', 'content', messageOf(error))
  }
}

/**
 * One change of the file, read from the disk first (`editJsonFile`): an edit lands on what a move
 * just wrote there, never on what this store held before it. Answers the file written.
 */
export function editCollections(
  edit: (file: CollectionsFile) => CollectionsFile,
): Promise<CollectionsFile> {
  return editJsonFile(COLLECTIONS_FILE, current => edit(collectionsFileOf(current)), {
    written: next => {
      // A read begun before this write answers for the file as it was: it must not land after it.
      asked += 1
      set({ file: next })
    },
  })
}

let shown = useProjectStore.getState().fs
void reload(shown)
useProjectStore.subscribe(state => {
  if (state.fs === shown) return
  shown = state.fs
  void reload(shown)
})
onFileChange(change => {
  if (change.path === COLLECTIONS_FILE) void reload(useProjectStore.getState().fs)
})
