import {
  mdiBookmarkMinusOutline,
  mdiBookmarkMultipleOutline,
  mdiBookmarkPlusOutline,
  mdiRenameOutline,
  mdiStar,
  mdiStarOutline,
  mdiTrashCanOutline,
} from '@mdi/js'
import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import { closingRow } from '@/components/closingRow'
import { renderMenuRows, type MenuRowSpec } from '@/components/menuRows'
import { Separator } from '@/components/Separator'
import { SubmenuRow } from '@/components/SubmenuRow'
import { HINT_RIGHT } from '@/helpers/tooltip'
import type { Submenus } from '@/hooks/useSubmenus'
import { isFavorite } from '@/project/collections'
import {
  addToCollection,
  createCollection,
  deleteCollection,
  removeFromCollection,
  setFavorite,
} from './collectionCommands'
import { startCollectionRename, useCollections } from './collectionsStore'
import { useContentStore } from './contentStore'
import type { ContentMenuTarget } from './ContentMenuRows'
import { assetPathOf, isFixedFolder, isInTrash, isPrivatePath, type ListedEntry } from './fileOps'

/** What a collection holds: files and compiled models — no folder, nothing trashed or private. */
const collectable = (entry: ListedEntry): boolean =>
  (entry.kind === 'file' || entry.manifest !== undefined) &&
  !isInTrash(entry.path) &&
  !isPrivatePath(entry.path)

/**
 * The menu's rows for the Collections and Favorites, a group of their own after the
 * browser's: « Ajouter à la collection ▸ » on files, « Retirer de « X » » while a collection is
 * shown, « Ajouter aux favoris » on a folder. Nothing on blank space, where nothing is picked.
 */
export function CollectionMenuRows({
  target,
  onClose,
  submenus,
}: {
  target: ContentMenuTarget
  onClose: () => void
  /** The menu's own: one submenu open at a time, across all its rows. */
  submenus: Submenus
}) {
  const { t } = useTranslation()
  const file = useCollections(state => state.file)
  const shelf = useContentStore(state => state.browsedCollection)
  const { entries } = target
  const files = entries.every(collectable) ? entries.map(assetPathOf) : []
  const [only] = entries.length === 1 ? entries : []
  const folder =
    only?.kind === 'folder' && !only.manifest && !isFixedFolder(only.path) && !isInTrash(only.path)
      ? only.path
      : null
  if (!files.length && folder === null) return null

  const favorite = folder !== null && isFavorite(file, folder)
  const plain: MenuRowSpec[] = [
    ...(shelf !== null && files.length
      ? [
          closingRow(
            {
              key: 'removeFromCollection',
              icon: mdiBookmarkMinusOutline,
              label: t('content.collections.remove', { name: shelf }),
              tip: HINT_RIGHT(t('content.collections.removeHint')),
            },
            () => void removeFromCollection(shelf, files),
          ),
        ]
      : []),
    ...(folder !== null
      ? [
          closingRow(
            {
              key: 'favorite',
              icon: favorite ? mdiStar : mdiStarOutline,
              label: t(favorite ? 'content.favorites.remove' : 'content.favorites.add'),
              tip: HINT_RIGHT(
                t(favorite ? 'content.favorites.removeHint' : 'content.favorites.addHint'),
              ),
            },
            () => void setFavorite(folder, !favorite),
          ),
        ]
      : []),
  ]
  const targets: MenuRowSpec[] = [
    ...file.collections.map(({ name }) =>
      closingRow(
        {
          key: `collection:${name}`,
          icon: mdiBookmarkMultipleOutline,
          label: name,
          tip: HINT_RIGHT(t('content.collections.addToHint')),
        },
        () => void addToCollection(name, files),
      ),
    ),
    closingRow(
      {
        key: 'newCollection',
        icon: mdiBookmarkPlusOutline,
        label: t('content.collections.addNew'),
        tip: HINT_RIGHT(t('content.collections.addNewHint')),
      },
      () => void createCollection(files),
    ),
  ]

  return (
    <>
      <Separator orientation="horizontal" className="self-center" />
      {files.length > 0 && (
        <SubmenuRow
          id="collections"
          label={t('content.collections.add')}
          icon={mdiBookmarkPlusOutline}
          submenus={submenus}
        >
          {renderMenuRows(targets, onClose)}
        </SubmenuRow>
      )}
      {/* Any other row the pointer comes onto closes the submenu open, as in a native menu. */}
      <div className="flex flex-col" onPointerEnter={() => submenus.hover(null, null)}>
        {renderMenuRows(plain, onClose)}
      </div>
    </>
  )
}

/**
 * The menu of the Collections row (`name` null) and of a collection under it: make another, and
 * for one collection, rename or delete it — its files never move.
 */
export function collectionRows(name: string | null, t: TFunction): MenuRowSpec[] {
  const make = closingRow(
    {
      key: 'new',
      icon: mdiBookmarkPlusOutline,
      label: t('content.collections.new'),
      tip: HINT_RIGHT(t('content.collections.newHint')),
    },
    () => void createCollection(),
  )
  if (name === null) return [make]
  return [
    make,
    closingRow(
      {
        key: 'rename',
        icon: mdiRenameOutline,
        label: t('content.collections.rename'),
        tip: HINT_RIGHT(t('content.collections.renameHint')),
      },
      () => startCollectionRename(name),
    ),
    closingRow(
      {
        key: 'delete',
        icon: mdiTrashCanOutline,
        label: t('content.collections.delete'),
        tip: HINT_RIGHT(t('content.collections.deleteHint')),
      },
      () => void deleteCollection(name),
    ),
  ]
}
