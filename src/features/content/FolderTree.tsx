import { mdiCloudOutline } from '@mdi/js'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ContextMenu } from '@/components/ContextMenu'
import { Tree } from '@/components/Tree'
import { LIBRARY_SOURCES, type LibrarySource } from '@/features/cloud/facets'
import { foldTreeBranch } from '@/helpers/treeExpansion'
import { FOLDER_ROOT } from '@shared/domain/folder'
import { useLatest } from '@/hooks/useLatest'
import { usePointerMenu } from '@/hooks/usePointerMenu'
import { useTreeFolds } from '@/stores/treeFolds'
import { basename, dirname } from '@/vfs/types'
import { canMoveInto, endAssetDrag, startAssetDrag, type DraggedAsset } from './assetDrag'
import { moveEntries, viewContent } from './contentCommands'
import {
  browsedFolder,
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

/** A folder as the tree and the menu take it: an entry of the project like any other. */
const folderEntry = (path: string): ContentNode => ({
  id: path,
  parentId: dirname(path) || null,
  path,
  name: basename(path),
  kind: 'folder',
  size: 0,
  modified: 0,
  asset: 'folder',
})

/** A library's row, among the folders: no path starts so, so none can be taken for it. */
const SOURCE_ROW = '//'
const sourceRow = (source: LibrarySource) => `${SOURCE_ROW}${source}`
const sourceOf = (id: string) => LIBRARY_SOURCES.find(source => sourceRow(source) === id)

/** A library as the tree takes it: a row above the folders, that nothing moves or drops into. */
const SOURCE_NODES = LIBRARY_SOURCES.map((source): ContentNode => ({
  ...folderEntry(sourceRow(source)),
  parentId: null,
}))

/** A folder right-clicked: what it is, and what can be made in it. */
function folderTarget(path: string, entry: ListedEntry | undefined): ContentMenuTarget {
  return { folder: path, entries: entry && !isFixedFolder(path) ? [entry] : [], creates: true }
}

/**
 * The project's folders, always on the left — the Sources, drawn with ADS's tree: `Tree`
 * rows of `EntryRow`, folding by branch (`foldTreeBranch`), the title row's fold button
 * (`useTreeFolds`). The folder picked here is the one the files beside it show. The account's
 * libraries open the list: a click shows one's assets in place of a folder's files.
 */
export function FolderTree({ folders }: { folders: readonly string[] }) {
  const { t } = useTranslation()
  const { hintFor, iconFor, inkFor, nameFor } = useEntryPresentation()
  const folder = useContentStore(browsedFolder)
  const expanded = useContentStore(state => state.expanded)
  // A collection or a library shown stands in for the folder: no folder row is lit then.
  const collection = useContentStore(state => state.browsedCollection)
  const source = useContentStore(state => state.browsedSource)
  const menu = usePointerMenu()
  const [menuFolder, setMenuFolder] = useState<string | null>(null)
  // What this tree picked up, so its own drag rides its own rows and another surface's the
  // foreign route — ADS's `carried`, kept per surface since two of them share the panel here.
  const [picked, setPicked] = useState<readonly string[] | null>(null)

  const nodes = useMemo(() => [...SOURCE_NODES, ...folders.map(folderEntry)], [folders])
  const byPath = useMemo(() => new Map(nodes.map(node => [node.id, node])), [nodes])
  // The folders that hold others; the root, which `dirname` gives a top-level folder, has no row.
  const parents = useMemo(
    () => new Set(folders.map(dirname).filter(id => id !== FOLDER_ROOT)),
    [folders],
  )
  const expandedIds = useMemo(() => new Set(expanded), [expanded])

  // The title row's fold button, as ADS's explorer answers it: one order, every branch.
  const anyExpanded = [...parents].some(id => expandedIds.has(id))
  useEffect(() => useTreeFolds.getState().note('explorer', anyExpanded), [anyExpanded])
  const foldOrder = useTreeFolds(state => state.explorer)
  const initialFoldStamp = useRef(foldOrder.stamp)
  const foldTargets = useLatest(parents)
  useEffect(() => {
    if (initialFoldStamp.current === foldOrder.stamp) return
    setExpandedFolders(foldOrder.wanted ? [...foldTargets.current] : [])
  }, [foldOrder.stamp, foldOrder.wanted, foldTargets])

  const toggleBranch = (id: string) => {
    if (sourceOf(id)) return
    if (!expandedIds.has(id)) return toggleFolderOpen(id)
    setExpandedFolders([...foldTreeBranch(nodes, expandedIds, id)])
  }

  const openMenu = (path: string) => {
    setMenuFolder(path)
    menu.open()
  }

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
        selectedIds={source !== null ? [sourceRow(source)] : collection === null ? [folder] : []}
        expandedIds={expandedIds}
        onSelect={ids => {
          const chosen = ids.at(-1)
          if (chosen === undefined) return
          const library = sourceOf(chosen)
          viewContent(library ? { source: library } : { folder: chosen })
        }}
        onToggle={toggleBranch}
        expandable={node => parents.has(node.id)}
        onActivate={node => {
          // Enter on a library's row shows it, as a click does; on a folder it folds or unfolds.
          const library = sourceOf(node.id)
          if (library) viewContent({ source: library })
          else toggleBranch(node.id)
        }}
        draggable={node => !sourceOf(node.id) && isMovable(node.id)}
        onDragStart={(node, event) => {
          const asset: DraggedAsset = { path: node.id, kind: 'folder' }
          startAssetDrag(event, asset, [asset])
          setPicked([node.id])
        }}
        droppable={(node, dragged) =>
          !sourceOf(node.id) &&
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
          accepts: node => !sourceOf(node.id) && folderAccepts(node.id),
          onDrop: (event, node) => dropInto(event, node?.id ?? FOLDER_ROOT),
        }}
        onContextMenu={node => {
          if (!sourceOf(node.id)) openMenu(node.id)
        }}
        onContextMenuRoot={() => openMenu(FOLDER_ROOT)}
        renderRow={row =>
          sourceOf(row.node.id) ? (
            <EntryRow
              name={t('assets.sourceName.mine')}
              icon={mdiCloudOutline}
              hint={t('assets.sourceHint.mine')}
              open={false}
            />
          ) : (
            <EntryRow
              name={nameFor(row.node)}
              icon={iconFor(row.node, row.expanded)}
              ink={inkFor(row.node)}
              hint={hintFor(row.node, false)}
              open={false}
            />
          )
        }
      />
      {menu.at && menuFolder !== null && (
        <ContextMenu at={menu.at} onClose={menu.close}>
          <ContentMenuRows
            target={folderTarget(menuFolder, byPath.get(menuFolder))}
            onClose={menu.close}
          />
        </ContextMenu>
      )}
    </div>
  )
}
