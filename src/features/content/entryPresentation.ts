import { mdiFileOutline, mdiFolderOpenOutline, mdiFolderOutline, mdiTrashCanOutline } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { documentIdParts, useFrontDocument } from '@/features/shell/documents'
import { TRASH } from '@/model/project'
import { scenePathOf, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import type { EntryShape } from './EntryFace'
import { entryFacts, folderOf } from './entryFacts'
import { assetPathOf, splitName, type ListedEntry } from './fileOps'
import { documentFace, fileInk, KIND_ICON, KIND_INK, sectionOf } from './kindStyle'
import { pictureUrlOf, usePictureInputs } from './thumbnails'
import { useProjectFolderName } from './useProjectFolderName'
import { useProjectUrlsReady } from './useProjectFileUrl'

/** An entry as the ported lists hold one: `Collection` and `Tree` key their rows by `id`. */
export type ContentNode = ListedEntry & { id: string; parentId: string | null }

/**
 * The picture a listed entry shows (`pictureUrlOf`), for the one surface that draws them: a list
 * that only names its entries is not drawn again for each picture that lands. Asked for as the
 * tile is drawn, so only the tiles on screen are: the lists are virtual.
 */
export function useEntryPreview(): (entry: ListedEntry) => string | undefined {
  const urls = useProjectUrlsReady()
  usePictureInputs()

  return entry => (urls && entry.kind === 'file' ? pictureUrlOf(assetPathOf(entry)) : undefined)
}

/**
 * How each entry is drawn — ADS's `useExplorerEntryPresentation`, on the editor's files. A level, a
 * script and an interface are documents (named by their title, the glyph of their space); a folder
 * that serves a kind wears that kind's glyph and hue, and so does a compiled model, one asset named
 * by its folder; everything else is a plain sheet.
 */
export function useEntryPresentation() {
  const { t, i18n } = useTranslation()
  const root = useProjectFolderName()
  const roles = useProjectStore(state => state.roles)
  const level = useLevelStore(scenePathOf)
  // The level's tab carries no path: the open level is `level`, beside it.
  const front = documentIdParts(useFrontDocument(state => state.id))?.path

  const kindOf = (entry: ListedEntry): EntryShape => {
    if (entry.manifest) return 'model'
    return entry.kind === 'folder' ? 'folder' : documentFace(entry.asset) ? 'document' : 'file'
  }
  const sectionFor = (entry: ListedEntry) =>
    entry.kind === 'folder' ? sectionOf(entry.path, roles) : undefined
  // A document's name is its title, and its extension is what its glyph already says. The trash
  // is `.trash` on disk, a dot-folder no reader should have to decode.
  const nameFor = (entry: ListedEntry): string => {
    if (entry.path === TRASH) return t('content.trash')
    return kindOf(entry) === 'document' ? splitName(entry.name)[0] : entry.name
  }
  const extensionFor = (entry: ListedEntry): string | undefined =>
    kindOf(entry) === 'document' ? splitName(entry.name)[1] : undefined
  const inkFor = (entry: ListedEntry): string | undefined => {
    const section = sectionFor(entry)
    if (section) return KIND_INK[section]
    return fileInk(entry.asset)
  }
  const iconFor = (entry: ListedEntry, expanded: boolean): string => {
    // A compiled model wears the glyph of the folder that serves models: it is one of them.
    if (entry.manifest) return KIND_ICON.model
    const document = documentFace(entry.asset)
    if (document) return document.icon
    if (entry.kind !== 'folder') return mdiFileOutline
    if (entry.path === TRASH) return mdiTrashCanOutline
    const section = sectionFor(entry)
    if (section) return KIND_ICON[section]
    return expanded ? mdiFolderOpenOutline : mdiFolderOutline
  }
  /** What the row says that the name does not: a section's purpose, where a found file sits. */
  const hintFor = (entry: ListedEntry, searching: boolean): string | undefined => {
    if (entry.path === TRASH) return t('content.trashHint')
    const section = sectionFor(entry)
    if (section) return t(`content.role.${section}`)
    // A file, or a model (one asset): the asset tooltip, what it is, weighs and when it moved.
    if (entry.kind === 'file') return entryFacts(entry, t, i18n.language, searching, root)
    return searching ? t('content.inFolder', { folder: folderOf(entry.path, root) }) : undefined
  }
  const isOpen = (entry: ListedEntry): boolean => entry.path === level || entry.path === front

  return {
    extensionFor,
    hintFor,
    iconFor,
    inkFor,
    isOpen,
    kindOf,
    nameFor,
  }
}
