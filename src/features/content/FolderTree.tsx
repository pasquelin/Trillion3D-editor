import {
  mdiBookmarkBoxMultipleOutline,
  mdiBookmarkMultipleOutline,
  mdiCloudOutline,
  mdiFolderHomeOutline,
  mdiPlus,
  mdiStarOutline,
} from '@mdi/js'
import { useEffect, useMemo, useRef, useState, type ReactNode, type SyntheticEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { ContextMenu } from '@/components/ContextMenu'
import { renderMenuRows } from '@/components/menuRows'
import { ROW_WRAPPER } from '@/components/styles'
import { ToolButton } from '@/components/ToolButton'
import { Tree, type TreeRow } from '@/components/Tree'
import { LIBRARY_SOURCES, type LibrarySource } from '@/features/cloud/facets'
import { cn } from '@/helpers/cn'
import { TIP_RIGHT } from '@/helpers/tooltip'
import { foldTreeBranch } from '@/helpers/treeExpansion'
import { FOLDER_ROOT } from '@shared/domain/folder'
import { useLatest } from '@/hooks/useLatest'
import { usePointerMenu } from '@/hooks/usePointerMenu'
import { favoriteFolders } from '@/project/collections'
import { useTreeFolds } from '@/stores/treeFolds'
import { basename, dirname } from '@/vfs/types'
import { canMoveInto, endAssetDrag, startAssetDrag, type DraggedAsset } from './assetDrag'
import { collectionRows } from './CollectionMenuRows'
import { createCollection, dropOnCollection, renameCollection } from './collectionCommands'
import { useCollections } from './collectionsStore'
import { moveEntries, viewContent } from './contentCommands'
import {
  browsedFolder,
  COLLECTIONS_ROW,
  FAVORITES_ROW,
  setExpandedFolders,
  toggleFolderOpen,
  useContentStore,
} from './contentStore'
import { ContentMenuRows, type ContentMenuTarget } from './ContentMenuRows'
import { dropInto, folderAccepts } from './dropInto'
import { fromElsewhere } from './dropTone'
import { useEntryPresentation, type ContentNode } from './entryPresentation'
import { EntryRow } from './EntryRow'
import { isFixedFolder, isMovable, type ListedEntry } from './fileOps'
import { useProjectFolderName } from './useProjectFolderName'

/**
 * A folder as the tree and the menu take it: an entry of the project like any other, under the
 * folder that holds it — the project's own row (`FOLDER_ROOT`) for a folder at its root.
 */
const folderEntry = (path: string): ContentNode => ({
  id: path,
  parentId: dirname(path),
  path,
  name: basename(path),
  kind: 'folder',
  size: 0,
  modified: 0,
  asset: 'folder',
})

/** A row that is no folder of its own, hung where the list wants it. */
const rowEntry = (id: string, parentId: string | null): ContentNode => ({
  ...folderEntry(id),
  parentId,
})

/** A library's row, among the folders: no path starts so, so none can be taken for it. */
const SOURCE_ROW = '//'
const sourceRow = (source: LibrarySource) => `${SOURCE_ROW}${source}`
const sourceOf = (id: string) => LIBRARY_SOURCES.find(source => sourceRow(source) === id)

/** A collection's row under the Collections row. */
const COLLECTION_ROW = `${COLLECTIONS_ROW}/`
const collectionRow = (name: string) => `${COLLECTION_ROW}${name}`

/** A favourite's row under the Favorites row, by the folder it leads to. */
const FAVORITE_ROW = `${FAVORITES_ROW}/`
const favoriteRow = (path: string) => `${FAVORITE_ROW}${path}`

/** A library as the tree takes it: a row above the folders, that nothing moves or drops into. */
const SOURCE_NODES = LIBRARY_SOURCES.map(source => rowEntry(sourceRow(source), null))
const COLLECTIONS_NODE = rowEntry(COLLECTIONS_ROW, null)
const FAVORITES_NODE = rowEntry(FAVORITES_ROW, null)
/** The project's root, the row its folders hang under: the way back to it in one click. */
const ROOT_NODE = rowEntry(FOLDER_ROOT, null)

/** What a row of the list stands for. */
type Place =
  | { is: 'library'; source: LibrarySource }
  | { is: 'collections' }
  | { is: 'collection'; name: string }
  | { is: 'favorites' }
  | { is: 'favorite'; path: string }
  | { is: 'folder'; path: string }

/** The rows a right-click opens a menu on: a favourite's is its folder's. */
type MenuPlace = Extract<Place, { is: 'collections' | 'collection' | 'folder' }>

function placeOf(id: string): Place {
  const source = sourceOf(id)
  if (source) return { is: 'library', source }
  if (id === COLLECTIONS_ROW) return { is: 'collections' }
  if (id === FAVORITES_ROW) return { is: 'favorites' }
  if (id.startsWith(COLLECTION_ROW))
    return { is: 'collection', name: id.slice(COLLECTION_ROW.length) }
  if (id.startsWith(FAVORITE_ROW)) return { is: 'favorite', path: id.slice(FAVORITE_ROW.length) }
  return { is: 'folder', path: id }
}

/** The rows that only gather others: a click folds them, and with nothing under them, nothing. */
const isGroup = (id: string): boolean => id === COLLECTIONS_ROW || id === FAVORITES_ROW

/** The rows a click shows something for. */
const pickable = (node: ContentNode): boolean => !isGroup(node.id)

/** A folder right-clicked: what it is, and what can be made in it. */
function folderTarget(path: string, entry: ListedEntry | undefined): ContentMenuTarget {
  return { folder: path, entries: entry && !isFixedFolder(path) ? [entry] : [], creates: true }
}

/** Seen while the pointer is on its row or the keyboard on it: a row's own tool, not a bar's. */
const ON_ROW_HOVER = cn(
  'opacity-0 focus-visible:opacity-100',
  'group-hover/row:opacity-100 group-focus-visible/row:opacity-100',
)
/** The press stays on the button: the row under it would pick, fold or open on it too. */
const stop = (event: SyntheticEvent) => event.stopPropagation()

/**
 * The project's folders, always on the left — the Sources, drawn with ADS's tree: `Tree`
 * rows of `EntryRow`, folding by branch (`foldTreeBranch`), the title row's fold button
 * (`useTreeFolds`). The folder picked here is the one the files beside it show.
 *
 * One list, one scroll: the account's libraries open it, then the Collections — named sets of
 * files from any folders, a click showing one's files in place of a folder's, files dropped on one
 * joining it —, the Favorites — folders one click away —, and the project's own row, under its
 * name, its folders hung beneath it. Each folds like a folder. A group with nothing in it is
 * greyed, its tooltip saying how to fill it; the « + » of the Collections makes one, named where
 * it is drawn, and stays in sight while there is none.
 */
export function FolderTree({ folders }: { folders: readonly string[] }) {
  const { t } = useTranslation()
  const { hintFor, iconFor, inkFor, nameFor } = useEntryPresentation()
  const folder = useContentStore(browsedFolder)
  const expanded = useContentStore(state => state.expanded)
  // A collection or a library shown stands in for the folder: no folder row is lit then.
  const collection = useContentStore(state => state.browsedCollection)
  const source = useContentStore(state => state.browsedSource)
  const file = useCollections(state => state.file)
  const renaming = useCollections(state => state.renaming)
  const project = useProjectFolderName()
  const menu = usePointerMenu()
  const [menuPlace, setMenuPlace] = useState<MenuPlace | null>(null)
  // What this tree picked up, so its own drag rides its own rows and another surface's the
  // foreign route — ADS's `carried`, kept per surface since two of them share the panel here.
  const [picked, setPicked] = useState<readonly string[] | null>(null)

  const shelves = useMemo(
    () =>
      file.collections.map(one => ({
        ...rowEntry(collectionRow(one.name), COLLECTIONS_ROW),
        name: one.name,
      })),
    [file],
  )
  const counts = useMemo(
    () => new Map(file.collections.map(one => [one.name, one.paths.length])),
    [file],
  )
  // A favourite whose folder went is not drawn: it would lead nowhere.
  const favorites = useMemo(() => {
    const present = new Set(folders)
    return favoriteFolders(file)
      .filter(path => present.has(path))
      .map(path => ({ ...folderEntry(path), id: favoriteRow(path), parentId: FAVORITES_ROW }))
  }, [file, folders])
  const nodes = useMemo(
    () => [
      ...SOURCE_NODES,
      COLLECTIONS_NODE,
      ...shelves,
      FAVORITES_NODE,
      ...favorites,
      ROOT_NODE,
      ...folders.map(folderEntry),
    ],
    [shelves, favorites, folders],
  )
  const byPath = useMemo(() => new Map(nodes.map(node => [node.id, node])), [nodes])
  // The rows that hold others: a group while it holds something, and the folders that hold
  // folders — the project's own row among them, which `dirname` gives a folder at its root.
  const branches = useMemo(
    () =>
      new Set([
        ...(shelves.length ? [COLLECTIONS_ROW] : []),
        ...(favorites.length ? [FAVORITES_ROW] : []),
        ...folders.map(dirname),
      ]),
    [shelves, favorites, folders],
  )
  const expandedIds = useMemo(() => new Set(expanded), [expanded])
  /** A group with nothing in it: greyed, no chevron, its tooltip saying how to fill it. */
  const empty = (id: string): boolean => isGroup(id) && !branches.has(id)

  // The title row's fold button, as ADS's explorer answers it: one order, every branch.
  const anyExpanded = [...branches].some(id => expandedIds.has(id))
  useEffect(() => useTreeFolds.getState().note('explorer', anyExpanded), [anyExpanded])
  const foldOrder = useTreeFolds(state => state.explorer)
  const initialFoldStamp = useRef(foldOrder.stamp)
  const foldTargets = useLatest(branches)
  useEffect(() => {
    if (initialFoldStamp.current === foldOrder.stamp) return
    setExpandedFolders(foldOrder.wanted ? [...foldTargets.current] : [])
  }, [foldOrder.stamp, foldOrder.wanted, foldTargets])

  const toggleBranch = (id: string) => {
    if (!branches.has(id)) return
    if (!expandedIds.has(id)) return toggleFolderOpen(id)
    setExpandedFolders([...foldTreeBranch(nodes, expandedIds, id)])
  }

  /** What a click or Enter shows: a library, a collection or a folder, a favourite's included. */
  const show = (place: Place) => {
    if (place.is === 'library') viewContent({ source: place.source })
    else if (place.is === 'collection') viewContent({ collection: place.name })
    else if (place.is === 'folder' || place.is === 'favorite') viewContent({ folder: place.path })
  }

  /**
   * A group's row: a click anywhere on it folds it, as on a section's title. A double-click folds
   * it once, as a folder's does: its second click and the row's activation are not two more folds.
   */
  const groupRow = (
    id: string,
    words: { name: string; icon: string; hint: string; none: string },
    actions?: ReactNode,
  ) => (
    <div
      className={cn(ROW_WRAPPER, 'flex')}
      onClick={event => {
        if (event.detail < 2) toggleBranch(id)
      }}
      onDoubleClick={stop}
    >
      <EntryRow
        name={words.name}
        icon={words.icon}
        open={false}
        actions={actions}
        {...(empty(id)
          ? { hint: words.none, ink: 'text-muted', quiet: true }
          : { hint: words.hint })}
      />
    </div>
  )

  const renderRow = ({ node, expanded: open }: TreeRow<ContentNode>) => {
    const place = placeOf(node.id)
    if (place.is === 'library')
      return (
        <EntryRow
          name={t('assets.sourceName.mine')}
          icon={mdiCloudOutline}
          hint={t('assets.sourceHint.mine')}
          open={false}
        />
      )
    if (place.is === 'collections')
      return groupRow(
        COLLECTIONS_ROW,
        {
          name: t('content.collections.title'),
          icon: mdiBookmarkBoxMultipleOutline,
          hint: t('content.collections.groupHint'),
          none: t('content.collections.noneHint'),
        },
        <ToolButton
          icon={mdiPlus}
          label={t('content.collections.new')}
          description={t('content.collections.newHint')}
          tooltip={TIP_RIGHT}
          variant="row"
          // In sight while there is none: it is the way to the first one.
          className={empty(COLLECTIONS_ROW) ? undefined : ON_ROW_HOVER}
          onPointerDown={stop}
          onDoubleClick={stop}
          onClick={event => {
            stop(event)
            void createCollection()
          }}
        />,
      )
    if (place.is === 'favorites')
      return groupRow(FAVORITES_ROW, {
        name: t('content.favorites.title'),
        icon: mdiStarOutline,
        hint: t('content.favorites.groupHint'),
        none: t('content.favorites.noneHint'),
      })
    if (place.is === 'collection')
      return (
        <EntryRow
          name={place.name}
          icon={mdiBookmarkMultipleOutline}
          hint={t('content.collections.rowHint', { count: counts.get(place.name) ?? 0 })}
          open={false}
          {...(renaming === place.name
            ? { onRename: (typed: string) => void renameCollection(place.name, typed) }
            : {})}
        />
      )
    if (place.is === 'favorite')
      return (
        <EntryRow
          name={node.name}
          icon={iconFor(node, false)}
          ink={inkFor(node)}
          hint={t('content.favorites.rowHint', { path: place.path })}
          open={false}
        />
      )
    if (node.id === FOLDER_ROOT)
      return (
        <EntryRow
          name={project}
          icon={mdiFolderHomeOutline}
          hint={t('content.rootHint')}
          open={false}
        />
      )
    return (
      <EntryRow
        name={nameFor(node)}
        icon={iconFor(node, open)}
        ink={inkFor(node)}
        hint={hintFor(node, false)}
        open={false}
      />
    )
  }

  // The folder shown lights its row, and its favourite's too: both lead there.
  const lit =
    source !== null
      ? [sourceRow(source)]
      : collection !== null
        ? [collectionRow(collection)]
        : favorites.some(one => one.path === folder)
          ? [favoriteRow(folder), folder]
          : [folder]

  return (
    <div
      className="h-full"
      onContextMenuCapture={menu.capture}
      onDragEnd={() => {
        setPicked(null)
        endAssetDrag()
      }}
    >
      <Tree<ContentNode>
        nodes={nodes}
        label={t('content.folders')}
        selectedIds={lit}
        expandedIds={expandedIds}
        selectable={pickable}
        greyed={node => empty(node.id)}
        onSelect={ids => {
          const chosen = ids.at(-1)
          if (chosen !== undefined) show(placeOf(chosen))
        }}
        onToggle={toggleBranch}
        expandable={node => branches.has(node.id)}
        onActivate={node => {
          // Enter on what shows something shows it, as a click does; a branch folds.
          const place = placeOf(node.id)
          if (place.is === 'library' || place.is === 'collection' || place.is === 'favorite')
            show(place)
          else toggleBranch(node.id)
        }}
        draggable={node => placeOf(node.id).is === 'folder' && isMovable(node.id)}
        onDragStart={(node, event) => {
          const asset: DraggedAsset = { path: node.id, kind: 'folder' }
          startAssetDrag(event, asset, [asset])
          setPicked([node.id])
        }}
        droppable={(node, dragged) =>
          placeOf(node.id).is === 'folder' &&
          canMoveInto(
            node.id,
            dragged.map(one => one.id),
          )
        }
        onDrop={(ids, parentId) => void moveEntries(ids, parentId)}
        // The blank below the tree is the project root, as ADS's is: the role folders sit there.
        onDropRoot={ids => void moveEntries(ids, FOLDER_ROOT)}
        foreign={{
          carries: event => fromElsewhere(event, picked),
          accepts: node => {
            const place = placeOf(node.id)
            return place.is === 'collection' || (place.is === 'folder' && folderAccepts(place.path))
          },
          onDrop: (event, node) => {
            const place = node && placeOf(node.id)
            if (place?.is === 'collection') dropOnCollection(event, place.name)
            else dropInto(event, node?.id ?? FOLDER_ROOT)
          },
        }}
        onContextMenu={node => {
          const place = placeOf(node.id)
          if (place.is === 'library' || place.is === 'favorites') return
          setMenuPlace(place.is === 'favorite' ? { is: 'folder', path: place.path } : place)
          menu.open()
        }}
        onContextMenuRoot={() => {
          setMenuPlace({ is: 'folder', path: FOLDER_ROOT })
          menu.open()
        }}
        renderRow={renderRow}
      />
      {menu.at && menuPlace && (
        <ContextMenu at={menu.at} onClose={menu.close}>
          {menuPlace.is === 'folder' ? (
            <ContentMenuRows
              target={folderTarget(menuPlace.path, byPath.get(menuPlace.path))}
              onClose={menu.close}
            />
          ) : (
            renderMenuRows(
              collectionRows(menuPlace.is === 'collection' ? menuPlace.name : null, t),
              menu.close,
            )
          )}
        </ContextMenu>
      )}
    </div>
  )
}
