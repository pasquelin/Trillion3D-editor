import { useMemo, useRef, useState, type DragEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { sameMembers } from '@shared/collections'
import { Collection } from '@/components/Collection/Collection'
import { ContextMenu } from '@/components/ContextMenu'
import { Tree } from '@/components/Tree'
import { TREE_COLUMNS_BODY, TreeColumnCell, TreeColumnHead } from '@/components/TreeColumns'
import { offerBlankDrop } from '@/helpers/drag'
import { headerSort, sortedColumn } from '@/helpers/folderSort'
import { applySelection } from '@/helpers/selection'
import { useExternalDropFrame } from '@/hooks/useExternalDropFrame'
import { useFilesAnswer } from '@/hooks/useFilesAnswer'
import { usePointerMenu } from '@/hooks/usePointerMenu'
import { canMoveInto, endAssetDrag, startAssetDrag } from './assetDrag'
import { moveEntries, openEntries, renameEntry, viewContent } from './contentCommands'
import { browsedFolder, selectEntries, toggleFolderOpen, useContentStore } from './contentStore'
import { ContentMenuRows, type ContentMenuTarget } from './ContentMenuRows'
import { dropInto, folderAccepts } from './dropInto'
import { diskDropTone, fromElsewhere } from './dropTone'
import { EntryCard } from './EntryCard'
import { entryColumns } from './entryFacts'
import { useEntryPresentation, useEntryPreview, type ContentNode } from './entryPresentation'
import { EntryRow } from './EntryRow'
import { ExplorerEmptyState } from './ExplorerEmptyState'
import { treeColumns, useShownColumns } from './fileColumns'
import { onFileKey } from './fileKeys'
import {
  assetPathOf,
  isInTrash,
  isMovable,
  NO_FACES,
  projectFaces,
  type ListedEntry,
} from './fileOps'
import { isClearThumbnail } from './thumbnails'
import { useProjectFolderName } from './useProjectFolderName'
import type { ContentListing } from './useContentListing'

const NO_FOLDS: ReadonlySet<string> = new Set()
const asAsset = (entry: ListedEntry) => ({ path: assetPathOf(entry), kind: entry.asset })

/** A read that failed: the listing's own, the same walk, says so in the Output Log. */
const saidByTheListing = (): void => undefined

/**
 * The browsed folder's entries — ADS's `ExplorerBody` without its tree, which the folder tree
 * beside it is: the grid is `Collection` of `EntryCard`, the list `Tree` of `EntryRow`, flat. A
 * folder is entered on a double-click in both, as the grid enters one in ADS.
 *
 * The list is a detail list, as a file manager's: beside each name its folder (while the files
 * come from several), its type, its size and when it changed, under a head whose titles order it
 * — the same order as the bar's sort, both reading the one `collection.sort`. The columns give
 * way as the panel narrows (`useShownColumns`), the name never.
 */
export function FileArea({ listing }: { listing: ContentListing }) {
  const { t, i18n } = useTranslation()
  const root = useProjectFolderName()
  const { extensionFor, hintFor, iconFor, inkFor, isOpen, kindOf, nameFor } = useEntryPresentation()
  const previewFor = useEntryPreview()
  const collection = useContentStore(state => state.collection)
  const selection = useContentStore(state => state.selection)
  const renaming = useContentStore(state => state.renaming)
  const folder = useContentStore(browsedFolder)
  const searching = collection.search.trim() !== ''
  // What else narrows the files, for the empty state: the collection shown, else the filters.
  const narrowing = useContentStore(state => (state.browsedCollection ? 'collection' : 'filters'))
  const menu = usePointerMenu()
  const [menuTarget, setMenuTarget] = useState<ContentMenuTarget | null>(null)
  // Read ahead of a right-click, so the menu is drawn at once with what it offers: a face opens
  // as a picture rather than as its sky. A failed read is the listing's own walk, which says so.
  const faces = useFilesAnswer(projectFaces, {
    none: NO_FACES,
    failed: saidByTheListing,
    // Most saves move no face: the list then does not redraw for them.
    same: sameMembers,
  })
  // What this list picked up — ADS's `carried`: its own drag rides `rowDrag`, another's arrives
  // through `foreign`, and a folder tile answers `accepts` from it during the hover.
  const [carried, setCarried] = useState<readonly string[] | null>(null)
  const dropFrame = useExternalDropFrame(event => diskDropTone(event, folder))
  const area = useRef<HTMLDivElement>(null)
  const shown = useShownColumns(area, listing.scattered, collection.view === 'list')
  const columns = useMemo(() => treeColumns(shown, t), [shown, t])
  const order = sortedColumn(collection.sort)

  // Flat, every entry a root: the folder tree beside it is the tree, and a folder here is entered.
  const nodes = useMemo(
    () => listing.entries.map(entry => ({ ...entry, id: entry.path, parentId: null })),
    [listing.entries],
  )
  // A double-click on a folder enters that folder, whatever else is selected with it.
  const enter = (node: ContentNode) =>
    void openEntries(
      node.asset !== 'folder' && selection.includes(node.id)
        ? nodes.filter(one => selection.includes(one.id))
        : [node],
    )
  const release = () => {
    setCarried(null)
    endAssetDrag()
  }

  /** The asset channels beside `rowDrag`, which the viewport and the Details fields read. */
  const announce = (event: DragEvent<HTMLElement>, node: ContentNode): string[] => {
    const all = selection.includes(node.id)
      ? nodes.filter(one => selection.includes(one.id) && isMovable(one.path))
      : [node]
    const paths = all.map(one => one.path)
    startAssetDrag(event, asAsset(node), all.map(asAsset), paths)
    return paths
  }

  const raiseEntryMenu = (node: ContentNode) => {
    const chosen = selection.includes(node.id)
    if (!chosen) selectEntries([node.id])
    setMenuTarget({
      folder: node.kind === 'folder' ? node.path : folder,
      entries: chosen ? nodes.filter(one => selection.includes(one.id)) : [node],
      creates: false,
      searched: listing.scattered,
      faces,
    })
    menu.open()
  }
  const raiseBlankMenu = () => {
    setMenuTarget({ folder, entries: [], creates: true })
    menu.open()
  }
  const renameProps = (node: ContentNode) =>
    renaming === node.id ? { onRename: (name: string) => void renameEntry(node, name) } : {}
  const foreignInto = (event: DragEvent<HTMLElement>, into: string) => {
    setCarried(null)
    dropInto(event, into)
  }

  const emptyState = (
    <ExplorerEmptyState
      searching={searching}
      narrowed={listing.scattered && !searching ? narrowing : null}
      answered={listing.answered}
      failed={listing.failed}
      trash={isInTrash(folder)}
    />
  )

  // Read once a render: an entry changed today shows its time, and « today » is this render's.
  const today = new Date().toDateString()

  return (
    <div
      ref={area}
      className="h-full min-h-0"
      onContextMenuCapture={menu.capture}
      onKeyDown={event => onFileKey(event, nodes)}
      onDragEnd={release}
    >
      {collection.view === 'grid' ? (
        <div {...dropFrame}>
          <Collection<ContentNode>
            items={nodes}
            state={collection}
            label={t('content.files')}
            multiple
            selectedIds={selection}
            onSelect={(_, ids, mode) => selectEntries(applySelection(selection, ids, mode))}
            onActivate={enter}
            onContextMenu={raiseEntryMenu}
            onPressRoot={() => selectEntries([])}
            onDropRoot={paths => {
              // Only what this grid picked up: another list's rows ride the same channel.
              if (carried) void moveEntries(paths, folder)
              release()
            }}
            foreign={{
              carries: event => fromElsewhere(event, carried),
              accepts: () => folderAccepts(folder),
              onDrop: event => foreignInto(event, folder),
            }}
            onContextMenuRoot={raiseBlankMenu}
            empty={emptyState}
            renderCard={node => (
              <EntryCard
                name={nameFor(node)}
                icon={iconFor(node, false)}
                ink={inkFor(node)}
                kind={kindOf(node)}
                preview={previewFor(node)}
                clear={isClearThumbnail(assetPathOf(node))}
                hint={hintFor(node, listing.scattered)}
                open={isOpen(node)}
                dragIds={selection.includes(node.id) ? selection : [node.id]}
                pickable={isMovable(node.path)}
                accepts={
                  node.kind === 'folder' && carried !== null && canMoveInto(node.path, carried)
                }
                foreign={{
                  accepts: node.kind === 'folder' && folderAccepts(node.path),
                  carries: event => fromElsewhere(event, carried),
                  onDrop: event => foreignInto(event, node.path),
                }}
                onDragStart={event => void announce(event, node)}
                onPickUp={setCarried}
                onRelease={release}
                onDropInto={paths => void moveEntries(paths, node.path)}
                {...renameProps(node)}
              />
            )}
          />
        </div>
      ) : nodes.length === 0 ? (
        // Empty, the list still takes what the grid's blank takes: files of the disk, an asset —
        // refused, in the refusal's tone, where the folder takes none (the trash), as the tree's is.
        <div
          {...dropFrame}
          onDragOver={event => {
            dropFrame.onDragOver(event)
            const elsewhere = fromElsewhere(event, carried)
            const takes = folderAccepts(folder)
            offerBlankDrop(event, {
              copies: elsewhere && takes,
              refuses: elsewhere && !takes,
              moves: false,
            })
          }}
          onDrop={event => {
            if (!fromElsewhere(event, carried)) return
            event.preventDefault()
            foreignInto(event, folder)
          }}
        >
          {emptyState}
        </div>
      ) : (
        <div className="flex h-full min-h-0 flex-col">
          <TreeColumnHead
            columns={columns.head}
            sorted={order.column}
            descending={order.descending}
            onSort={key => {
              if (key !== 'folder') viewContent({ sort: headerSort(collection.sort, key) })
            }}
          />
          <div className={TREE_COLUMNS_BODY}>
            <Tree<ContentNode>
              nodes={nodes}
              label={t('content.files')}
              selectedIds={selection}
              expandedIds={NO_FOLDS}
              onSelect={(ids, mode) => selectEntries(applySelection(selection, ids, mode))}
              onToggle={toggleFolderOpen}
              onActivate={enter}
              onContextMenu={raiseEntryMenu}
              draggable={node => isMovable(node.path)}
              dragMultiple
              onDragStart={(node, event) => setCarried(announce(event, node))}
              droppable={(node, dragged) =>
                node.kind === 'folder' &&
                canMoveInto(
                  node.path,
                  dragged.map(one => one.path),
                )
              }
              onDrop={(ids, parentId) => void moveEntries(ids, parentId)}
              onDropRoot={ids => void moveEntries(ids, folder)}
              foreign={{
                carries: event => fromElsewhere(event, carried),
                accepts: node => node.kind === 'folder' && folderAccepts(node.path),
                onDrop: (event, node) => foreignInto(event, node?.path ?? folder),
              }}
              onContextMenuRoot={raiseBlankMenu}
              renderRow={row => {
                const facts = entryColumns(row.node, t, i18n.language, today, root)
                return (
                  <>
                    <EntryRow
                      name={nameFor(row.node)}
                      extension={extensionFor(row.node)}
                      icon={iconFor(row.node, row.expanded)}
                      ink={inkFor(row.node)}
                      hint={hintFor(row.node, listing.scattered)}
                      preview={previewFor(row.node)}
                      open={isOpen(row.node)}
                      {...renameProps(row.node)}
                    />
                    {columns.cells.map(column => (
                      <TreeColumnCell key={column.key} column={column} value={facts[column.key]} />
                    ))}
                  </>
                )
              }}
            />
          </div>
        </div>
      )}
      {menu.at && menuTarget && (
        <ContextMenu at={menu.at} onClose={menu.close}>
          <ContentMenuRows target={menuTarget} onClose={menu.close} />
        </ContextMenu>
      )}
    </div>
  )
}
