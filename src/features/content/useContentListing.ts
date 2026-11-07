import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { isUnder } from '@shared/domain/folder'
import { sameOrder } from '@shared/collections'
import { messageOf } from '@shared/guards'
import { matchesWords, searchWords } from '@shared/text'
import { entriesSorted } from '@/helpers/folderSort'
import { useFilesSettled } from '@/hooks/useFilesSettled'
import { collectionNamed } from '@/project/collections'
import type { AssetKind } from '@/model/project'
import { writeLog } from '@/stores/editor'
import { dirname, type FileSystem } from '@/vfs/types'
import { useCollections } from './collectionsStore'
import { entriesOfKinds, inCollection, kindFilters } from './contentFilters'
import { kindWordOf } from './entryFacts'
import { browsedFolder, browseFolder, revealEntry, useContentStore } from './contentStore'
import { browsedIn, isInTrash, listFolders, browsableListing, type ListedEntry } from './fileOps'
import { noteListed, useThumbnails } from './thumbnails'

type Read = {
  /** What was asked, so an answer to an older question is not taken for this one's. */
  asked: string
  entries: readonly ListedEntry[]
  failed: boolean
}

const logFailure = (error: unknown) => writeLog('error', 'content', messageOf(error))

export type ContentListing = {
  /** Every folder of the project, for the tree. */
  folders: readonly string[]
  /** What the files side shows: the browsed folder, or what the search found in the project. */
  entries: readonly ListedEntry[]
  /** Whether the folder asked for has been read yet — until then, empty says nothing. */
  answered: boolean
  failed: boolean
  /**
   * Whether the entries come from several folders — a search, a type filter, a collection — so
   * each one says where it lives, and « Afficher dans le dossier » means something.
   */
  scattered: boolean
}

const NO_PATHS: readonly string[] = []

/**
 * Reads the project's folders and the browsed folder, again after every file change the editor
 * makes (`useFilesSettled`). Bursts of changes are read once.
 *
 * A search reads the whole project, as ADS's does (`useFolderSearch`), and matches by words. A
 * type filter reads the browsed folder and every folder in it, files only (it filters
 * recursively); a collection shows its own files, wherever they are. All three combine.
 */
export function useContentListing(): ContentListing {
  const { t, i18n } = useTranslation()
  const folder = useContentStore(browsedFolder)
  const search = useContentStore(state => state.collection.search.trim())
  const sort = useContentStore(state => state.collection.sort)
  const showTrash = useContentStore(state => state.showTrash)
  // Joined: a selector answering a new array each time would redraw the browser forever.
  const kinds = useContentStore(state => kindFilters(state.collection).join(','))
  const shelf = useContentStore(state => state.browsedCollection)
  const members = useCollections(state =>
    shelf === null ? NO_PATHS : (collectionNamed(state.file, shelf)?.paths ?? NO_PATHS),
  )
  const [folders, setFolders] = useState<readonly string[]>([])
  const [read, setRead] = useState<Read | null>(null)
  const scattered = search !== '' || kinds !== '' || shelf !== null
  const asked = JSON.stringify([folder, search, showTrash, kinds, shelf, members])

  // The tree walks the whole project: read again when a file changed, never on a browse or a word.
  useFilesSettled(
    async (fs, alive) => {
      const found = await listFolders(fs, showTrash).catch((error: unknown) => {
        logFailure(error)
        return []
      })
      if (alive()) setFolders(held => (sameOrder(held, found) ? held : found))
    },
    [showTrash],
  )

  // The browsed folder is read out of the listing the tree reads: no read of its own.
  useFilesSettled(
    async (fs, alive) => {
      // The images' times are told as of the return to the page this listing is read after.
      const since = useThumbnails.getState().returns
      let here: ReturnType<typeof browsedIn>
      try {
        here = browsedIn(await browsableListing(fs, showTrash || isInTrash(folder)), folder)
      } catch (error) {
        logFailure(error)
        if (alive()) setRead({ asked, entries: [], failed: true })
        return
      }
      if (!alive()) return
      // The browsed folder went away (moved or deleted): its parent is the nearest place left.
      if (!here) return browseFolder(dirname(folder))
      // A model is one asset, never a folder to stand in — one a compile just turned it into
      // included: the browser steps out beside it, picked.
      if ('model' in here) return revealEntry(here.model)
      const next = scattered
        ? await scatteredRead(fs)
        : { asked, entries: here.entries, failed: false }
      if (!alive()) return
      setRead(next)
      noteListed(next.entries, since)
    },
    [asked],
  )

  async function scatteredRead(fs: FileSystem): Promise<Read> {
    try {
      // A search and a collection read the whole project; a filter alone, the folder browsed —
      // both out of the listing the project shares, walked once per change of its files rather
      // than at every letter typed.
      const root = search || shelf !== null ? '' : folder
      const everything = await browsableListing(fs, showTrash || isInTrash(root))
      let entries = root ? everything.filter(entry => isUnder(entry.path, root)) : everything
      if (shelf !== null) {
        const held = new Set(members)
        entries = entries.filter(entry => inCollection(entry, held))
      }
      if (search) {
        const words = searchWords(search)
        entries = entries.filter(one => matchesWords(one.name, words))
      }
      // `as`: `kinds` was joined from `kindFilters`, which only ever keeps asset kinds.
      if (kinds) entries = entriesOfKinds(entries, kinds.split(',') as AssetKind[])
      return { asked, entries, failed: false }
    } catch (error) {
      logFailure(error)
      return { asked, entries: [], failed: true }
    }
  }

  // `t` follows the language: the Type order compares the words the column shows.
  const entries = useMemo(
    () => entriesSorted(read?.entries ?? [], sort, i18n.language, entry => kindWordOf(entry, t)),
    [read?.entries, sort, i18n.language, t],
  )
  return {
    folders,
    entries,
    // A reread of the same question keeps the last answer on screen rather than blinking.
    answered: read?.asked === asked,
    failed: read?.asked === asked && read.failed,
    scattered,
  }
}
