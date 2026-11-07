import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import {
  COLLECTION_PERSIST_VERSION,
  DEFAULT_COLLECTION_STATE,
  withoutSearch,
  type CollectionState,
} from '@/helpers/collectionState'
import type { LibrarySource } from '@/features/cloud/facets'
import { useProjectStore } from '@/stores/project'
import { FOLDER_ROOT } from '@shared/domain/folder'
import { dirname, normalizePath } from '@/vfs/types'
import {
  canWalkBy,
  FOLDER_WALK_START,
  walkedBy,
  walkedTo,
  walkInto,
  type FolderWalk,
} from './folderWalk'

/**
 * What the Content Browser shows: the folder browsed, the picked entries, how they are drawn.
 * A store rather than component state, so the `content.view` and `files.reveal` actions (an
 * agent's), the panel's title row and its body all drive the one browser the panel draws.
 */
type ContentState = {
  /** The folders walked through; the one shown is `browsedFolder`. */
  walk: FolderWalk
  /** Picked paths; the last one is the anchor a Shift-click extends from. */
  selection: readonly string[]
  /** ADS's collection bar: the search, grid or list, the order, the size of the thumbnails. */
  collection: CollectionState
  showTrash: boolean
  /**
   * The rows unfolded in the folder tree: folders, the project's own row (`FOLDER_ROOT`), and the
   * Collections and Favorites rows (`COLLECTIONS_ROW`, `FAVORITES_ROW`).
   */
  expanded: readonly string[]
  /** The entry whose name is being typed, if any. */
  renaming: string | null
  /**
   * The collection whose files are shown instead of the folder's: the Sources show either a path
   * or a collection. Browsing a folder leaves it.
   */
  browsedCollection: string | null
  /**
   * The account's library shown instead of the project's files, as a collection is: browsing a
   * folder leaves it. ADS's panel of its own, here a source of the browser's left column.
   */
  browsedSource: LibrarySource | null
  /** How the library is drawn, which is not how the project is: ADS's `useAssets.collection`. */
  library: CollectionState
}

/**
 * The Collections and Favorites rows among the folders, by ids no path can take: a project path
 * never starts with `//`, which is how the folder tree tells a library's row from a folder's too.
 */
export const COLLECTIONS_ROW = '//collections'
export const FAVORITES_ROW = '//favorites'

const START: Omit<ContentState, 'collection' | 'showTrash' | 'library'> = {
  walk: FOLDER_WALK_START,
  selection: [],
  // Every group open: a newcomer sees what each holds as soon as it holds something.
  expanded: [COLLECTIONS_ROW, FAVORITES_ROW, FOLDER_ROOT],
  renaming: null,
  browsedCollection: null,
  browsedSource: null,
}

export const useContentStore = create<ContentState>()(
  persist(
    (): ContentState => ({
      ...START,
      // ADS's explorer opens on its list, which is its tree; the grid is one click away.
      collection: { ...DEFAULT_COLLECTION_STATE, view: 'list' },
      showTrash: false,
      // ADS's library opens on its tiles: its pictures are what is looked for there.
      library: DEFAULT_COLLECTION_STATE,
    }),
    {
      name: 't3d-editor:content-view',
      // The search is dropped, as every collection of ADS drops it: a browser reopening on a
      // folder narrowed by a word nobody typed reads as a project gone missing.
      partialize: ({ collection, library }) => ({
        collection: withoutSearch(collection),
        library: withoutSearch(library),
      }),
      version: COLLECTION_PERSIST_VERSION,
    },
  ),
)

const set = useContentStore.setState

/** The folder shown: where the walk stands. */
export const browsedFolder = (state: ContentState): string => walkedTo(state.walk)

/** Every folder between the root and `path`, the root (`''`) first. */
function ancestorsOf(path: string): string[] {
  const parts = normalizePath(path).split('/').filter(Boolean)
  return ['', ...parts.map((_, at) => parts.slice(0, at + 1).join('/'))]
}

/** Stands the browser on the walk's folder, unfolded down to it in the tree, nothing picked. */
function standOn(state: ContentState, walk: FolderWalk): Partial<ContentState> {
  const folder = walkedTo(walk)
  return {
    walk,
    selection: [],
    renaming: null,
    browsedCollection: null,
    browsedSource: null,
    // Browsing ends a search: what it found is no longer what the folder shows.
    collection: { ...state.collection, search: '' },
    expanded: [...new Set([...state.expanded, ...ancestorsOf(dirname(folder) || folder)])],
  }
}

export function browseFolder(folder: string): void {
  set(state => standOn(state, walkInto(state.walk, normalizePath(folder))))
}

/** Shows a collection's files, nothing picked, the search ended as browsing a folder ends it. */
export function browseCollection(name: string | null): void {
  set(state => ({
    browsedCollection: name,
    browsedSource: null,
    selection: [],
    renaming: null,
    collection: { ...state.collection, search: '' },
  }))
}

/** Shows a library of the account, or the project again: nothing picked, the search ended. */
export function browseSource(source: LibrarySource | null): void {
  set(state => ({
    browsedSource: source,
    browsedCollection: null,
    selection: [],
    renaming: null,
    library: { ...state.library, search: '' },
  }))
}

export function setLibraryCollection(library: CollectionState): void {
  set({ library })
}

/** One step back (−1) or forward (1) along the folders walked through. */
export function walkFolders(delta: number): void {
  set(state => (canWalkBy(state.walk, delta) ? standOn(state, walkedBy(state.walk, delta)) : {}))
}

/** Shows an entry where it lives, picked: the folder it is in is browsed and unfolded. */
export function revealEntry(path: string): void {
  const clean = normalizePath(path)
  browseFolder(dirname(clean))
  set({ selection: [clean] })
}

export function selectEntries(paths: readonly string[]): void {
  set({ selection: paths })
}

export function setCollection(collection: CollectionState): void {
  set({ collection })
}

export function setTrashShown(showTrash: boolean): void {
  set({ showTrash })
}

export function toggleFolderOpen(folder: string): void {
  set(state => ({
    expanded: state.expanded.includes(folder)
      ? state.expanded.filter(path => path !== folder)
      : [...state.expanded, folder],
  }))
}

export function setExpandedFolders(expanded: readonly string[]): void {
  set({ expanded })
}

/**
 * Unfolds a row of the folder tree, so what was just put under it shows: a collection where its
 * name is typed, a favourite where it is clicked.
 */
export function unfoldRow(id: string): void {
  set(state => (state.expanded.includes(id) ? {} : { expanded: [...state.expanded, id] }))
}

export function startRename(path: string | null): void {
  set({ renaming: path })
}

/** A fresh project: back to its root, nothing picked; the way it is drawn stays. */
function resetContentBrowser(): void {
  set(state => ({
    ...START,
    collection: { ...state.collection, search: '' },
    library: { ...state.library, search: '' },
  }))
}

// Reset as the project changes, not after React renders it: an agent that opens a project and
// reveals a file in the next call must not see its reveal undone by a late effect.
let shownProject = useProjectStore.getState().record?.id
useProjectStore.subscribe(state => {
  if (state.record?.id === shownProject) return
  shownProject = state.record?.id
  resetContentBrowser()
})
