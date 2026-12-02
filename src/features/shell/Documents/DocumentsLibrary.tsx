import { PanelHeader } from '@pasquelin/panels'
import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { createStore } from 'zustand'
import { creationOf } from '@/features/document/creatable'
import {
  LibraryBrowser,
  LibraryBrowserActions,
  type LibraryView,
} from '@/features/library/LibraryBrowser'
import { entryOf } from '@/features/library/libraryCatalog'
import { START_FOLD_SLOT } from './startFoldSlot'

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

type DocumentsLibraryProps = {
  /**
   * At the top of the right column: the documents opened last. Made by the caller, outside this
   * chunk loaded on demand, so the library's tiles are all it carries.
   */
  lead?: ReactNode
}

/**
 * The centre of a project with no document open: the template library, under a title row like a
 * panel's that says what to do, `lead` at the top of its right column. Its view is its own, so the
 * panel in the band keeps where it was; the band's Library, the same library twice, does not open
 * beside it: the start screen keeps halves of its own (`panels.ts`).
 */
export function DocumentsLibrary({ lead }: DocumentsLibraryProps) {
  const { t } = useTranslation()
  // Made with the centre, so each return to an empty centre starts on the scenes again.
  const [view] = useState(() => createStore<LibraryView>(firstView))

  return (
    <div className="flex size-full min-h-0 flex-col">
      <PanelHeader title={t('library.startTitle')} fillActions>
        <LibraryBrowserActions view={view} foldSlot={START_FOLD_SLOT} />
      </PanelHeader>
      <div className="min-h-0 flex-1">
        <LibraryBrowser view={view} foldSlot={START_FOLD_SLOT} lead={lead} />
      </div>
    </div>
  )
}
