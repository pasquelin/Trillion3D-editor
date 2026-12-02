import { mdiHistory } from '@mdi/js'
import { PanelHeader } from '@pasquelin/panels'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { createStore } from 'zustand'
import { useProjectFolderName } from '@/features/content/useProjectFolderName'
import { creationOf } from '@/features/document/creatable'
import {
  LibraryBrowser,
  LibraryBrowserActions,
  type LibraryView,
} from '@/features/library/LibraryBrowser'
import { entryOf } from '@/features/library/libraryCatalog'
import type { LibraryShelf } from '@/features/library/libraryShelf'
import type { TreeFoldPanel } from '@/stores/treeFolds'
import {
  recentDocumentFace,
  reopenRecentDocument,
  useRecentDocuments,
} from '../recentDocumentsShown'

/** The fold slot of the empty centre's library: its own, so the band's panel keeps its folds. */
const FOLD_SLOT: TreeFoldPanel = 'libraryStart'

/**
 * Scenes, with the one a new scene starts from already picked: a project with nothing open most
 * often wants a scene, and « Créer » then makes it at once.
 */
const firstView = (): LibraryView => ({
  kind: 'level',
  family: null,
  search: '',
  chosen: entryOf('level', creationOf('level').start),
})

/**
 * The project's documents opened last, most recent first, as a family of the library: a tile each,
 * with the glyph and hue the Content Browser gives its file, its name, and a tooltip that names
 * the kind and the folder of its file; taken, it opens again (`reopenRecentDocument`). None while
 * the project has none, or before the list is first read: the column then starts on the kinds.
 */
function useRecentShelf(): LibraryShelf | undefined {
  const { t } = useTranslation()
  const { projectId, documents } = useRecentDocuments()
  const root = useProjectFolderName()
  return useMemo(() => {
    if (!projectId || !documents?.length) return undefined
    return {
      id: 'recent',
      label: t('documents.recentDocuments'),
      hint: t('library.recentHint', { count: documents.length }),
      note: t('library.notes.reopen'),
      searchHint: t('library.searchRecentHint'),
      icon: { path: mdiHistory },
      items: documents.map(document => ({
        id: document.path,
        ...recentDocumentFace(document, root, t, 'documents.recentTileHint'),
        onTake: () => void reopenRecentDocument(document, projectId),
      })),
      take: { label: t('content.menu.open'), hint: t('library.reopenHint') },
    }
  }, [documents, projectId, root, t])
}

/**
 * The centre of a project with no document open: the template library, under a title row like a
 * panel's that says what to do, the documents opened last heading its column. Its view is its own,
 * so the panel in the band keeps where it was; the band's Library, the same library twice, does
 * not open beside it: the start screen keeps halves of its own (`panels.ts`).
 */
export function DocumentsLibrary() {
  const { t } = useTranslation()
  // Made with the centre, so each return to an empty centre starts on the scenes again.
  const [view] = useState(() => createStore<LibraryView>(firstView))
  const shelf = useRecentShelf()

  return (
    <div className="flex size-full min-h-0 flex-col">
      <PanelHeader title={t('library.startTitle')} fillActions>
        <LibraryBrowserActions view={view} foldSlot={FOLD_SLOT} shelf={shelf} />
      </PanelHeader>
      <div className="min-h-0 flex-1">
        <LibraryBrowser view={view} foldSlot={FOLD_SLOT} shelf={shelf} />
      </div>
    </div>
  )
}
