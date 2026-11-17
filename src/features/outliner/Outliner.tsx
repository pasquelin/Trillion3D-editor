import { mdiCubeOutline, mdiFileTreeOutline, mdiMovieOpenOutline } from '@mdi/js'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { sameOrder } from '@shared/collections'
import { commandFor } from '@shared/domain/command'
import { signatureOf } from '@shared/domain/shortcut'
import { CollectionBar } from '@/components/CollectionBar/CollectionBar'
import { ContextMenu } from '@/components/ContextMenu'
import { EmptyState } from '@/components/EmptyState'
import { renderMenuRows } from '@/components/menuRows'
import { Row } from '@/components/Row'
import { Tree, type TreeNode } from '@/components/Tree'
import { TREE_COLUMNS_BODY, TreeColumnCell, TreeColumnHead } from '@/components/TreeColumns'
import { VisibilityToggle } from '@/components/VisibilityToggle'
import { act, actionNamed } from '@/core/actions/registry'
import { LIST_ONLY, type CollectionState } from '@/helpers/collectionState'
import { IS_MAC } from '@/helpers/platform'
import {
  foldTreeBranch,
  matchesAndAncestors,
  useSearchFolds,
  type TreeFolds,
} from '@/helpers/treeExpansion'
import { takesKey } from '@/helpers/typing'
import { useFoldOrder } from '@/hooks/useFoldOrder'
import { usePointerMenu } from '@/hooks/usePointerMenu'
import { actorById, isWithin } from '@/model/hierarchy'
import type { Actor } from '@/model/level'
import { samePosesAside } from '@/model/sameButPose'
import { currentOverrides } from '@/stores/bindings'
import { KIND_ICON } from '@/features/content/kindStyle'
import { editsModel, editsModelFile, useLevelStore } from '@/stores/level'
import { useEditorStore } from '@/stores/editor'
import { useActorClipboard } from '@/features/level/clipboardActions'
import { LEVEL_ORDER, nameTitleSort, outlinerColumns, useOutlinerColumns } from './outlinerColumns'
import { outlinerMenuRows } from './outlinerMenu'
import { useOutlinerJump, useSearchHighlight } from './outlinerFind'
import { modeShows } from '@/features/viewport/documentModes'
import { keeps, narrows, useOutlinerView } from './outlinerView'
import { OutlinerFilterMenu } from './OutlinerViewMenus'
import { movementLocked } from '@/model/axisLocks'
import { closeRename, openRename, useOutlinerRename } from './outlinerRename'
import { OutlinerRow } from './OutlinerRow'
import { useActorFiles } from './actorFileRows'
import { iconOf, KIND_TINTS } from './actorIcons'
import { useFrontPath } from '@/features/shell/documents'
import { usePickedSpawn } from '@/features/sequenceEditor/pickedSpawn'
import { sequenceDocuments } from '@/features/sequenceEditor/sequenceDocuments'
import { useStageInFront } from '@/features/sequenceEditor/workingScene'
import { useComposedSequence } from '@/hooks/useComposedSequence'

/** The synthetic root. It is not an actor: it has no transform, no visibility and no delete. */
const LEVEL_ROOT = 'level-root'
/**
 * The group of what the sequence in front carries beside the scene — its stand-ins, its
 * sub-sequences' with them —, which its tab's view alone draws. Its own are picked here, and edited
 * in Details on its template; none is moved, renamed or deleted here: they are the sequence's.
 */
const SEQUENCE_ROOT = 'sequence-root'
const NO_ACTORS: readonly Actor[] = []
const NO_IDS: readonly string[] = []

/** A row: a level's actor, a root (`actor` null), or a stand-in of the sequence (`element`). */
type OutlinerItem = TreeNode & { actor: Actor | null; element?: Actor }

/** What a row stands for, to be found and sorted by: its actor or its stand-in. */
const namedIn = (item: OutlinerItem): Actor | null => item.actor ?? item.element ?? null

/** Whether a row is the sequence's, which nothing is dropped onto or among. */
const ofSequence = (item: OutlinerItem): boolean =>
  item.id === SEQUENCE_ROOT || item.element !== undefined

/**
 * The stand-ins of the sequence whose tab is in front, as its view draws them; none for any other
 * tab: the scene's own never shows them.
 */
function useSequenceElements(): readonly Actor[] {
  const path = useFrontPath('levelSequence')
  const sequence = sequenceDocuments.useEntries(state =>
    path ? (state.entries[path]?.value ?? null) : null,
  )
  const spawns = useComposedSequence(path ?? '', sequence)?.spawns ?? NO_ACTORS
  // The same stand-ins, the same list: a key moved in the Sequence editor composes the sequence again,
  // and the tree is built again only when what it lists changes.
  const kept = useRef(spawns)
  if (!sameOrder(kept.current, spawns)) kept.current = spawns
  return kept.current
}

/** The row of a stand-in of the sequence, apart from a scene's actor of the same id. */
const spawnRow = (id: string): string => `${SEQUENCE_ROOT}:${id}`

/**
 * The rows of the actors the sequence `path` carries itself, each with its actor's id: the
 * stand-ins it edits, picked. A sub-sequence's are its own sequence's to edit.
 */
function useOwnSpawnRows(path: string | null): ReadonlyMap<string, string> {
  const bindings = sequenceDocuments.useEntries(state =>
    path ? state.entries[path]?.value.bindings : undefined,
  )
  return useMemo(
    () =>
      new Map(
        (bindings ?? []).flatMap(({ spawn }) => (spawn ? [[spawnRow(spawn.id), spawn.id]] : [])),
      ),
    [bindings],
  )
}

/**
 * The level's actors as a tree — AI Desktop Studio's `Scene` and `SceneTree`. A sequence's tab
 * showing its own stage lists what the sequence carries alone, as its view shows it: no scene's
 * actor, and no scene needed.
 */
export function Outliner() {
  const { t } = useTranslation()
  const open = useLevelStore(state => state.level !== null)
  const stage = useStageInFront()
  const elements = useSequenceElements()

  if (stage && elements.length === 0)
    return <EmptyState icon={mdiMovieOpenOutline} message={t('outliner.noStageActors')} />
  if (!open && !stage)
    return <EmptyState icon={mdiFileTreeOutline} message={t('outliner.noLevel')} />
  return <OutlinerTree stage={stage} elements={elements} />
}

function OutlinerTree({ stage, elements }: { stage: boolean; elements: readonly Actor[] }) {
  const { t, i18n } = useTranslation()
  const language = i18n.language
  // The model's name, when a model open as a scene is edited: its tree's root.
  const model = useLevelStore(state => (editsModel(state) ? (state.level?.name ?? '') : null))
  const levelActors = useActorsPosesAside()
  const actors = stage ? NO_ACTORS : levelActors
  const sceneSelection = useLevelStore(state => state.selection)
  // The sequence's own actors picked as the scene's are, one at a time: Details edits its template.
  const sequencePath = useFrontPath('levelSequence')
  const ownRows = useOwnSpawnRows(sequencePath)
  const picked = usePickedSpawn(sequencePath)?.id
  const selection = useMemo(
    () => [...(stage ? NO_IDS : sceneSelection), ...(picked ? [spawnRow(picked)] : [])],
    [stage, sceneSelection, picked],
  )
  const renaming = useOutlinerRename(state => state.renaming)
  // What each row's ↗ and the context menu open, asked per row drawn.
  const filesOf = useActorFiles()
  // Folding is session state: nobody wants ⌘Z to give them back a collapsed branch.
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(
    new Set([LEVEL_ROOT, SEQUENCE_ROOT]),
  )
  const [collection, setCollection] = useState<CollectionState>({ ...LIST_ONLY, sort: LEVEL_ORDER })
  const menu = usePointerMenu()
  const [menuFor, setMenuFor] = useState<string | null>(null)
  const view = useOutlinerView()
  const isolation = useEditorStore(state => state.isolation)
  const mode = useEditorStore(state => state.mode)
  const modelFile = useLevelStore(editsModelFile)
  const holder = useRef<HTMLDivElement>(null)
  // The optional columns turned on in the filter menu, as many as the panel's width leaves the
  // name its room for. The head stays while any is on: one a narrow panel gives up is still on.
  const shown = useOutlinerColumns(holder, view.columns)
  const columns = useMemo(() => outlinerColumns(shown, t), [shown, t])
  const headed = view.columns.type || view.columns.id
  const byName = collection.sort === 'name' || collection.sort === 'nameDesc'

  // A group opens the first time it is seen, and can be folded afterwards: made by ⌘G it would
  // otherwise swallow the very actors just put into it, and the Outliner would look like it had
  // lost them. Folding it again has to stick, so this happens once per group, not per render.
  const known = useRef(new Set<string>())
  useEffect(() => {
    const fresh = actors.filter(actor => actor.kind === 'group' && !known.current.has(actor.id))
    if (fresh.length === 0) return

    for (const group of fresh) known.current.add(group.id)
    setExpandedIds(current => new Set([...current, ...fresh.map(group => group.id)]))
  }, [actors])

  const items = useMemo<OutlinerItem[]>(() => {
    const carried = new Set(elements.map(element => element.id))
    return [
      // A stage is no scene: no root of one, and none of its actors.
      ...(stage
        ? []
        : [
            { id: LEVEL_ROOT, parentId: null, actor: null },
            ...actors.map(actor => ({
              id: actor.id,
              parentId: actor.parentId ?? LEVEL_ROOT,
              actor,
            })),
          ]),
      ...(elements.length > 0
        ? [
            { id: SEQUENCE_ROOT, parentId: null, actor: null },
            ...elements.map(element => ({
              id: spawnRow(element.id),
              // Under the one it hangs on, as the view hangs it: a rig's camera under its rig.
              parentId:
                element.parentId && carried.has(element.parentId)
                  ? spawnRow(element.parentId)
                  : SEQUENCE_ROOT,
              actor: null,
              element,
            })),
          ]
        : []),
    ]
  }, [stage, actors, elements])
  // Read by the filter alone: « Only Selected » follows the selection, nothing else does.
  const selectedForFilter = view.selectedOnly ? selection : NO_IDS
  const byMode = useMemo(() => modeShows(mode, modelFile), [mode, modelFile])
  // The mode leaves some of the model out: its tree is a part of the level's order.
  const modeNarrows = byMode !== null && actors.some(actor => !byMode(actor))
  const { shown: shownItems, opened } = useMemo(() => {
    const picked = new Set(selectedForFilter)
    const filtered = narrows(view) ? (actor: Actor) => keeps(view, actor, picked, isolation) : null
    const kept =
      byMode && filtered ? (actor: Actor) => byMode(actor) && filtered(actor) : (byMode ?? filtered)
    return filteredItems(items, collection, language, kept)
  }, [collection, items, language, view, selectedForFilter, isolation, byMode])
  // A place between two rows is a place in the level's order: in a filtered or sorted list the
  // neighbours on screen are not the actor's neighbours, so only dropping ONTO a row is offered.
  const inOrder =
    collection.sort === LEVEL_ORDER &&
    collection.search.trim() === '' &&
    !narrows(view) &&
    !modeNarrows
  const expandableIds = useMemo(() => {
    const parents = new Set(shownItems.flatMap(item => (item.parentId ? [item.parentId] : [])))
    return new Set(shownItems.filter(item => parents.has(item.id)).map(item => item.id))
  }, [shownItems])
  // Folding a branch by hand folds what is open under it too (`foldTreeBranch`); Expand all opens
  // the branches shown.
  const ownFolds = useMemo<TreeFolds>(
    () => ({
      open: ids => setExpandedIds(current => new Set([...current, ...ids])),
      fold: id => setExpandedIds(current => foldTreeBranch(items, current, id)),
      all: open => setExpandedIds(open ? new Set(expandableIds) : new Set()),
    }),
    [items, expandableIds],
  )
  // A search opens the branches above its matches; one it opened folds in the view alone. What
  // the tree draws is what every fold reads and changes: the jump, the drop, Collapse all.
  const {
    expandedIds: shownOpen,
    toggle,
    open,
    setAll,
  } = useSearchFolds(collection.search.trim(), opened, expandedIds, ownFolds)
  useSearchHighlight(holder, collection.search.trim(), language)
  useOutlinerJump(holder, shownItems, shownOpen, open)

  useFoldOrder(
    'scene',
    { branches: expandableIds.size > 0, open: [...expandableIds].some(id => shownOpen.has(id)) },
    setAll,
  )

  /**
   * What the two halves of the drag share: where the batch aims, and opening what it lands in.
   * ONE action for the whole of it — six actors filed into a group cost one ⌘Z.
   */
  const move = (
    ids: readonly string[],
    parentId: string | null,
    run: (batch: readonly string[], wanted: string | null) => void,
  ): void => {
    const level = useLevelStore.getState().level
    const wanted = parentId === LEVEL_ROOT ? null : parentId
    if (!level) return
    // The sequence's own are no scene's to file: a batch taken with one leaves it behind.
    const allowed = ids.filter(
      id => !ownRows.has(id) && (wanted === null || !isWithin(level, wanted, id)),
    )
    if (allowed.length === 0) return

    run(allowed, wanted)
    // Opened, or the actors just moved would vanish into a folded branch.
    if (wanted) open([wanted])
  }

  // F2 renames while the Outliner holds the focus: the name is typed here. A stage lists no scene
  // actor to rename, and the sequence's own are named in Details.
  const onKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    if (takesKey(event)) return
    const signature = signatureOf(event.nativeEvent, IS_MAC)
    const anchor = stage ? undefined : useLevelStore.getState().selection.at(-1)
    if (commandFor(signature, 'scene', currentOverrides()) !== 'scene.rename' || !anchor) return
    event.preventDefault()
    event.stopPropagation()
    openRename(anchor)
  }

  const menuActor = menuFor ? (actors.find(actor => actor.id === menuFor) ?? null) : null

  return (
    <div className="flex h-full min-h-0 flex-col">
      <CollectionBar
        scId="outliner"
        state={collection}
        onChange={setCollection}
        sorts={[
          { value: LEVEL_ORDER, label: t('scene.sortByScene') },
          { value: 'name', label: t('explorer.sort.name') },
          { value: 'nameDesc', label: t('explorer.sort.nameDesc') },
        ]}
        hints={{ search: t('outliner.searchHint') }}
        layout="inline"
        growSearch
        display={false}
        leading={<OutlinerFilterMenu />}
      />
      {headed && (
        <TreeColumnHead
          columns={columns.head}
          sorted={byName ? 'name' : null}
          descending={collection.sort === 'nameDesc'}
          onSort={() =>
            setCollection(current => ({ ...current, sort: nameTitleSort(current.sort) }))
          }
          trailing
        />
      )}
      <div
        ref={holder}
        className={headed ? TREE_COLUMNS_BODY : 'min-h-0 flex-1'}
        onContextMenuCapture={menu.capture}
        onKeyDown={onKeyDown}
      >
        <Tree<OutlinerItem>
          nodes={shownItems}
          label={t('panels.outliner')}
          selectedIds={selection}
          expandedIds={shownOpen}
          // The root is a row but not an actor: clicking it selects nothing, and a range that
          // spans it steps over it. A sub-sequence's stand-in is its own sequence's to edit.
          selectable={item => item.actor !== null || ownRows.has(item.id)}
          // Taking hold of a row already picked takes the whole selection with it.
          dragMultiple
          draggable={item => item.actor !== null}
          droppable={item => !ofSequence(item)}
          insertable={item => inOrder && !ofSequence(item)}
          // Dropped ONTO a row, which hangs the batch from it — the root standing for the level,
          // so that is also how an actor comes back out of a group.
          onDrop={(ids, parentId) =>
            move(ids, parentId, (batch, wanted) => {
              const level = useLevelStore.getState().level
              // A row dropped back where it came from is the commonest gesture of the drag, and it
              // would leave a dead step in the history.
              const moving = batch.filter(id => level && actorById(level, id)?.parentId !== wanted)
              if (moving.length > 0) act('level.reparent', { ids: moving, parentId: wanted }, 'ui')
            })
          }
          // Dropped BETWEEN two rows, which gives the actor a place among its siblings.
          onInsert={(ids, parentId, index) =>
            move(ids, parentId, (batch, wanted) =>
              act('level.reorder', { ids: batch, parentId: wanted, index }, 'ui'),
            )
          }
          onSelect={(ids, mode) => {
            const own = ids.flatMap(id => ownRows.get(id) ?? [])
            const scene = ids.filter(id => !ownRows.has(id))
            // One of the sequence's own, picked alone — ⌘-click on the one picked lets it go, as
            // everywhere else —; else the scene's actors, the sequence's own let go — a stage shows
            // none of the scene's to pick.
            const spawn = own.at(-1)
            if (spawn && scene.length === 0 && sequencePath)
              return act('levelSequence.selectSpawn', {
                path: sequencePath,
                actorId: mode === 'toggle' && spawn === picked ? null : spawn,
              })
            if (picked && sequencePath)
              act('levelSequence.selectSpawn', { path: sequencePath, actorId: null })
            if (!stage) act('level.select', { ids: scene, mode }, 'ui')
          }}
          onToggle={toggle}
          // Enter frames the actor, as the viewport's F does: the editor's choice over the
          // studio's, where Enter only selects. The sequence's own, its stand-in.
          onActivate={item => {
            const spawn = ownRows.get(item.id)
            if (item.actor) act('viewport.frame', { ids: [item.id] }, 'ui')
            else if (spawn) act('viewport.frame', { spawns: [spawn] }, 'ui')
          }}
          // The root answers nothing: it stands for the level, which has no name and no delete.
          // The row is already picked here: `Tree` picks on pointer down.
          onContextMenu={item => {
            if (!item.actor) return
            setMenuFor(item.id)
            menu.open()
          }}
          // Pinned to the right edge, outside the indentation, so the eyes read as one column.
          renderTrailing={({ node: { id, actor } }) =>
            actor && (
              <VisibilityToggle
                visible={actor.visible}
                label={t('scene.visible')}
                onToggle={() =>
                  act('level.updateActor', { id, patch: { visible: !actor.visible } }, 'ui')
                }
              />
            )
          }
          renderRow={({ node: { id, actor, element } }) =>
            element ? (
              <Row
                icon={iconOf(element)}
                iconInk={KIND_TINTS[element.kind].ink}
                title={element.name}
              />
            ) : id === SEQUENCE_ROOT ? (
              <Row icon={mdiMovieOpenOutline} title={t('outliner.sequence')} />
            ) : actor ? (
              <>
                <OutlinerRow
                  actor={actor}
                  files={filesOf(actor)}
                  renameLabel={t('scene.rename')}
                  renaming={renaming === actor.id}
                  onRename={openRename}
                  onRenamed={closeRename}
                />
                {/* The optional columns, after the name: the eye keeps its pinned slot. */}
                {columns.cells.map(column => (
                  <TreeColumnCell
                    key={column.key}
                    column={column}
                    value={column.key === 'type' ? t(`details.kinds.${actor.kind}`) : actor.id}
                  />
                ))}
              </>
            ) : model ? (
              // A model open as a scene is no scene: its root is the model, by its name.
              <Row icon={KIND_ICON.model} title={model} />
            ) : (
              <Row icon={mdiCubeOutline} title={t('outliner.root')} />
            )
          }
        />
      </div>
      {menu.at && menuActor && (
        <ContextMenu at={menu.at} onClose={menu.close}>
          {renderMenuRows(
            outlinerMenuRows({
              actor: menuActor,
              canUngroup: sceneSelection.some(
                id => actors.find(one => one.id === id)?.kind === 'group',
              ),
              canFrame: !actionNamed('viewport.frame')?.unavailable?.(),
              canPaste: useActorClipboard.getState().clip !== null,
              hasChildren: actors.some(
                one => one.parentId && sceneSelection.includes(one.parentId),
              ),
              locked: movementLocked(sceneSelection, useLevelStore.getState().lockedAxes),
              files: filesOf(menuActor),
              t,
              onRename: () => openRename(menuActor.id),
            }),
            menu.close,
          )}
        </ContextMenu>
      )}
    </div>
  )
}

/**
 * The level's actors, the same list while only poses change. Nothing the Outliner draws reads a
 * pose, and a gizmo drag is one edit a frame: each redrew every row on screen (`TreeViewRow` is
 * ADS's, unmemoized) and laid the tree out again. Kept as `useShallow` keeps its answer.
 */
function useActorsPosesAside(): readonly Actor[] {
  const kept = useRef<readonly Actor[]>(NO_ACTORS)
  return useLevelStore(state => {
    const next = state.level?.actors ?? NO_ACTORS
    if (!samePosesAside(kept.current, next)) kept.current = next
    return kept.current
  })
}

/**
 * AI Desktop Studio's `filteredSceneItems`: a match keeps its ancestors, the sort is by name. With
 * the rows shown, the branches a search opens above its matches (`useSearchFolds`); null with no
 * search.
 */
function filteredItems(
  items: readonly OutlinerItem[],
  collection: CollectionState,
  language: string,
  /** The view's filters (`outlinerView.ts`), or `null` while none narrows the tree. */
  filter: ((actor: Actor) => boolean) | null,
): { shown: OutlinerItem[]; opened: ReadonlySet<string> | null } {
  const term = collection.search.trim().toLocaleLowerCase(language)
  const narrowed = term !== '' || filter !== null
  if (!narrowed && collection.sort === LEVEL_ORDER) return { shown: [...items], opened: null }

  const { matched, above } = matchesAndAncestors(items, item => {
    const named = namedIn(item)
    return (
      named !== null &&
      (!term || named.name.toLocaleLowerCase(language).includes(term)) &&
      (!filter || filter(named))
    )
  })
  const kept = (item: OutlinerItem) =>
    item.id === LEVEL_ROOT || matched.has(item.id) || above.has(item.id)
  const shown = items.filter(item => !narrowed || kept(item))
  const opened = term === '' ? null : above
  if (collection.sort === LEVEL_ORDER) return { shown, opened }
  const direction = collection.sort === 'nameDesc' ? -1 : 1
  shown.sort(
    (one, other) =>
      direction * (namedIn(one)?.name ?? '').localeCompare(namedIn(other)?.name ?? '', language),
  )
  return { shown, opened }
}
