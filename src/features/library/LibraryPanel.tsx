import { create } from 'zustand'
import { LibraryBrowser, LibraryBrowserActions, type LibraryView } from './LibraryBrowser'

/** What the panel's title row and its body share: effects first, what people browse for. */
const useLibraryView = create<LibraryView>(() => ({
  kind: 'particleSystem',
  family: null,
  search: '',
  chosen: null,
}))

/** The bar in the title row, as in every panel of the band: the search at the band's width. */
export function LibraryPanelActions() {
  return <LibraryBrowserActions view={useLibraryView} foldSlot="library" />
}

/** The library beside the Content Browser, under the viewport: its tiles drag onto the scene. */
export function LibraryPanel() {
  return <LibraryBrowser view={useLibraryView} foldSlot="library" compact />
}
