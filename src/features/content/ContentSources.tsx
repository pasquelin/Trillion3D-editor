import {
  mdiBookmarkMultipleOutline,
  mdiBookmarkPlusOutline,
  mdiRenameOutline,
  mdiTrashCanOutline,
} from '@mdi/js'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { closingRow } from '@/components/closingRow'
import { ContextMenu } from '@/components/ContextMenu'
import { renderMenuRows } from '@/components/menuRows'
import { PropertySectionHead } from '@/components/PropertySectionHead'
import { QuietNote } from '@/components/QuietNote'
import { Tree } from '@/components/Tree'
import { droppedAssets } from '@/helpers/assetDrag'
import { cn } from '@/helpers/cn'
import { HINT_RIGHT } from '@/helpers/tooltip'
import { usePointerMenu } from '@/hooks/usePointerMenu'
import { useSectionFold } from '@/hooks/useSectionFold'
import { favoriteFolders } from '@/project/collections'
import { basename } from '@/vfs/types'
import { carriesAsset } from './assetDrag'
import {
  addToCollection,
  createCollection,
  deleteCollection,
  renameCollection,
} from './collectionCommands'
import { startCollectionRename, useCollections } from './collectionsStore'
import { viewContent } from './contentCommands'
import { browsedFolder, useContentStore } from './contentStore'
import { ContentMenuRows } from './ContentMenuRows'
import { useEntryPresentation, type ContentNode } from './entryPresentation'
import { EntryRow } from './EntryRow'

const NO_FOLDS: ReadonlySet<string> = new Set()

/** The rows a short list shows before it scrolls: a source never takes the folder tree's room. */
const SHOWN_ROWS = 4

/**
 * A list as tall as its rows, up to `SHOWN_ROWS`, and shrinking with its area — capped at a third
 * of the column (`SOURCE_AREA`), so a short dock still shows the folder tree. `Tree` scrolls
 * inside what it is given.
 */
const heightOf = (rows: number) => ({
  height: `calc(${Math.min(rows, SHOWN_ROWS)} * var(--sc-control) + 1rem)`,
})
// Clipped rather than spilled: in a short dock a capped area's sentence ran over the next heading.
const SOURCE_AREA = 'border-border flex max-h-[33%] min-h-0 flex-col overflow-hidden'
const SOURCE_LIST = 'min-h-0 shrink'

/** A folder as the rows and the menu take it, the one `FolderTree` draws. */
const folderNode = (path: string): ContentNode => ({
  id: path,
  parentId: null,
  path,
  name: basename(path),
  kind: 'folder',
  size: 0,
  modified: 0,
  asset: 'folder',
})

/**
 * The Favorites, above the folder tree: the folders marked so, one click away. Drawn only
 * while there is one — a heading over nothing is a row of files nobody sees; « Ajouter aux
 * favoris » on a folder's menu is the way in. A favourite whose folder went is not drawn.
 */
export function FavoriteFolders({ folders }: { folders: readonly string[] }) {
  const { t } = useTranslation()
  const { iconFor, inkFor } = useEntryPresentation()
  const file = useCollections(state => state.file)
  const folder = useContentStore(browsedFolder)
  // A collection or a library shown stands in for the folder: no favourite is lit then.
  const shelf = useContentStore(state => state.browsedCollection ?? state.browsedSource)
  const fold = useSectionFold(true)
  const menu = usePointerMenu()
  const [menuFolder, setMenuFolder] = useState<string | null>(null)
  const nodes = useMemo(() => {
    const present = new Set(folders)
    return favoriteFolders(file)
      .filter(path => present.has(path))
      .map(folderNode)
  }, [file, folders])

  if (!nodes.length) return null
  return (
    <div className={cn(SOURCE_AREA, 'border-b')} onContextMenuCapture={menu.capture}>
      <PropertySectionHead
        title={t('content.favorites.title')}
        open={fold.open}
        toggle={fold.toggle}
        scId="content.favorites"
      />
      {fold.open && (
        <div className={SOURCE_LIST} style={heightOf(nodes.length)}>
          <Tree<ContentNode>
            nodes={nodes}
            label={t('content.favorites.title')}
            selectedIds={shelf === null ? [folder] : []}
            expandedIds={NO_FOLDS}
            onSelect={ids => {
              const chosen = ids.at(-1)
              if (chosen !== undefined) viewContent({ folder: chosen })
            }}
            onToggle={() => undefined}
            onContextMenu={node => {
              setMenuFolder(node.path)
              menu.open()
            }}
            renderRow={row => (
              <EntryRow
                name={row.node.name}
                icon={iconFor(row.node, false)}
                ink={inkFor(row.node)}
                hint={t('content.favorites.rowHint', { path: row.node.path })}
                open={false}
              />
            )}
          />
        </div>
      )}
      {menu.at && menuFolder !== null && (
        <ContextMenu at={menu.at} onClose={menu.close}>
          <ContentMenuRows
            target={{ folder: menuFolder, entries: [folderNode(menuFolder)], creates: true }}
            onClose={menu.close}
          />
        </ContextMenu>
      )}
    </div>
  )
}

/** A collection as `Tree` keys its rows: by its name, which the file keeps unique. */
type CollectionNode = { id: string; parentId: null; count: number }

/**
 * The Collections, under the folder tree: named sets of files from any folders. A click
 * shows one's files in place of a folder's; files dragged onto a row join it. The browser's one
 * « + » makes a collection (AGENTS.md: one entry point per action), named where it is drawn; a
 * row's menu makes another, renames or deletes it — its files never move.
 */
export function CollectionsSection() {
  const { t } = useTranslation()
  const file = useCollections(state => state.file)
  const renaming = useCollections(state => state.renaming)
  const shelf = useContentStore(state => state.browsedCollection)
  const fold = useSectionFold(true)
  const menu = usePointerMenu()
  const [menuName, setMenuName] = useState<string | null>(null)
  const nodes = useMemo(
    () =>
      file.collections.map((one): CollectionNode => ({
        id: one.name,
        parentId: null,
        count: one.paths.length,
      })),
    [file],
  )

  return (
    <div className={cn(SOURCE_AREA, 'border-t')} onContextMenuCapture={menu.capture}>
      <PropertySectionHead
        title={t('content.collections.title')}
        open={fold.open}
        toggle={fold.toggle}
        scId="content.collections"
      />
      {fold.open &&
        (nodes.length === 0 ? (
          <div className="px-2 pb-2">
            <QuietNote>{t('content.collections.none')}</QuietNote>
          </div>
        ) : (
          <div className={SOURCE_LIST} style={heightOf(nodes.length)}>
            <Tree<CollectionNode>
              nodes={nodes}
              label={t('content.collections.title')}
              selectedIds={shelf === null ? [] : [shelf]}
              expandedIds={NO_FOLDS}
              onSelect={ids => {
                const chosen = ids.at(-1)
                if (chosen !== undefined) viewContent({ collection: chosen })
              }}
              onToggle={() => undefined}
              onContextMenu={node => {
                setMenuName(node.id)
                menu.open()
              }}
              foreign={{
                carries: carriesAsset,
                accepts: () => true,
                onDrop: (event, node) => {
                  if (!node) return
                  // Every asset of the drag joins by its path, one of the library brought in
                  // first where its kind lands. Read now: the event empties after.
                  void droppedAssets(event).then(assets =>
                    addToCollection(
                      node.id,
                      assets.map(asset => asset.id),
                    ),
                  )
                },
              }}
              renderRow={row => (
                <EntryRow
                  name={row.node.id}
                  icon={mdiBookmarkMultipleOutline}
                  hint={t('content.collections.rowHint', { count: row.node.count })}
                  open={false}
                  {...(renaming === row.node.id
                    ? { onRename: (typed: string) => void renameCollection(row.node.id, typed) }
                    : {})}
                />
              )}
            />
          </div>
        ))}
      {menu.at && menuName !== null && (
        <ContextMenu at={menu.at} onClose={menu.close}>
          {renderMenuRows(
            [
              closingRow(
                {
                  key: 'new',
                  icon: mdiBookmarkPlusOutline,
                  label: t('content.collections.new'),
                  tip: HINT_RIGHT(t('content.collections.newHint')),
                },
                () => void createCollection(),
              ),
              closingRow(
                {
                  key: 'rename',
                  icon: mdiRenameOutline,
                  label: t('content.collections.rename'),
                  tip: HINT_RIGHT(t('content.collections.renameHint')),
                },
                () => startCollectionRename(menuName),
              ),
              closingRow(
                {
                  key: 'delete',
                  icon: mdiTrashCanOutline,
                  label: t('content.collections.delete'),
                  tip: HINT_RIGHT(t('content.collections.deleteHint')),
                },
                () => void deleteCollection(menuName),
              ),
            ],
            menu.close,
          )}
        </ContextMenu>
      )}
    </div>
  )
}
