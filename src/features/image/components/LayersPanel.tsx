import {
  mdiAutoFix,
  mdiDotsHorizontal,
  mdiLayersOutline,
  mdiPlus,
  mdiTrashCanOutline,
  mdiTune,
} from '@mdi/js'
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
} from 'react'
import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import { CollectionBar } from '@/components/CollectionBar/CollectionBar'
import { ContextMenu } from '@/components/ContextMenu'
import { EmptyState } from '@/components/EmptyState'
import { MenuButton } from '@/components/MenuButton'
import { closingRow } from '@/components/closingRow'
import { renderMenuRows } from '@/components/menuRows'
import { ToolButton } from '@/components/ToolButton'
import { Tree } from '@/components/Tree'
import { TreeFoldButton } from '@/components/TreeFoldButton'
import { VisibilityToggle } from '@/components/VisibilityToggle'
import { act } from '@/core/actions/registry'
import { allLayers, folded, folds, isGroup, layerById } from '@/engines/canvas/canvasState'
import { hearKey } from '@/features/shell/shortcuts'
import { LIST_ONLY, type CollectionState } from '@/helpers/collectionState'
import { actedOn, applySelection } from '@/helpers/selection'
import { useSearchFolds, type TreeFolds } from '@/helpers/treeExpansion'
import { HINT_RIGHT, TIP_BOTTOM } from '@/helpers/tooltip'
import { useFoldOrder } from '@/hooks/useFoldOrder'
import { usePointerMenu } from '@/hooks/usePointerMenu'
import { samePart } from '@/stores/canvasViews'
import { useTreeFolds } from '@/stores/treeFolds'
import {
  ADJUSTMENT_ENTRIES,
  onPictureChange,
  refusalAt,
  removalOf,
  STYLE_ENTRIES,
  type AddEntry,
  type Removal,
} from '../imageMenus'
import {
  layerNodes,
  partIndex,
  pickOf,
  searchedLayers,
  stackIndex,
  type LayerNode,
  type LayerPart,
} from '../layerNodes'
import { pictureOperation, refusalTip } from '../layerRules'
import {
  useFrontPicture,
  usePickedLayers,
  usePickedPart,
  usePictureStack,
  type PictureStack,
} from './frontPicture'
import { layerMenuRows, STACK_OPERATIONS, stackMenuRows } from './layerMenu'
import { LayerPartRow, LayerRow } from './LayerRow'

/**
 * The layer stack of the picture in front — AI Desktop Studio's Layers panel, through the same
 * `Tree` as the Outliner: top of the stack first, groups folding, ⌘-click and ⇧-click picking
 * several (the last one armed), drag to reorder or into a group, the eye pinned on the right. A
 * layer's styles and adjustments are rows under it, folding with it: a click picks one for
 * Details, a drag reorders adjustments within their layer — styles keep Photoshop's order. The
 * search over it keeps the layers whose name holds what is typed, and the groups above them
 * (`searchedLayers`). Every change is the action an agent calls.
 */
export function LayersPanel() {
  const { t } = useTranslation()
  const path = useFrontPicture()
  const state = usePictureStack(path)

  if (path === null) return <EmptyState icon={mdiLayersOutline} message={t('layers.noDocument')} />
  if (state === null) return <EmptyState icon={mdiLayersOutline} message={t('image.loading')} />
  // Keyed: a name open or a menu shown on one picture is not carried to the next.
  return <LayerTree key={path} path={path} state={state} />
}

function LayerTree({ path, state }: { path: string; state: PictureStack }) {
  const { t, i18n } = useTranslation()
  // Which row has its name open: one at a time, and the menu opens it as well as the row.
  const [renaming, setRenaming] = useState<string | null>(null)
  const closeRename = useCallback(() => setRenaming(null), [])
  const menu = usePointerMenu()
  const [menuFor, setMenuFor] = useState<string | null>(null)
  const picked = usePickedLayers(path, state)
  const pickedPart = usePickedPart(path, state)

  const [collection, setCollection] = useState<CollectionState>(LIST_ONLY)
  const term = collection.search.trim()
  const stack = useMemo(() => layerNodes(state.layers, null, true), [state.layers])
  const searched = useMemo(
    () => (term === '' ? null : searchedLayers(stack, term, i18n.language)),
    [stack, term, i18n.language],
  )
  const nodes = searched?.nodes ?? stack
  const byId = useMemo(() => new Map(stack.map(node => [node.id, node])), [stack])
  // Folding lives on the layer itself, so the set is read off the stack, never held beside it.
  const unfolded = useMemo(
    () =>
      new Set(
        allLayers(state.layers)
          .filter(layer => folds(layer) && !folded(layer))
          .map(layer => layer.id),
      ),
    [state.layers],
  )
  // The stack's folds change through the action an agent runs.
  const ownFolds = useMemo<TreeFolds>(
    () => ({
      open: ids => {
        for (const id of ids) act('image.foldLayer', { path, layerId: id, collapsed: false }, 'ui')
      },
      fold: id => act('image.foldLayer', { path, layerId: id, collapsed: true }, 'ui'),
      all: open => act('image.foldLayer', { path, all: true, collapsed: !open }, 'ui'),
    }),
    [path],
  )
  // The groups a search opens fold by hand in the view alone: the stack keeps its folds.
  const { expandedIds, toggle, open, setAll } = useSearchFolds(
    term,
    searched?.opened ?? null,
    unfolded,
    ownFolds,
  )
  // The title row's Fold all reads and folds what the list draws, as the Outliner's does.
  const anyExpanded = useMemo(
    () => nodes.some(node => node.parentId !== null && expandedIds.has(node.parentId)),
    [nodes, expandedIds],
  )
  useEffect(() => useTreeFolds.getState().note('layers', anyExpanded), [anyExpanded])
  useFoldOrder('layers', null, (_, wanted) => setAll(wanted))
  // A part picked is the one row selected: Details shows it, not its layer.
  const selectedIds = useMemo(() => {
    const row = pickedPart
      ? stack.find(
          node =>
            node.part !== undefined &&
            samePart(pickOf(node.part), pickedPart) &&
            node.layer.id === state.activeLayerId,
        )
      : undefined
    return row ? [row.id] : picked
  }, [stack, picked, pickedPart, state.activeLayerId])

  // ONE action for the whole drag: three rows dropped together are one ⌘Z. The list counts from
  // the top and the stack from the bottom: `stackIndex` turns one round.
  const move = (ids: readonly string[], parentId: string | null, index?: number): void => {
    act(
      'image.moveLayer',
      {
        path,
        layerIds: ids,
        parentId,
        index: index === undefined ? undefined : stackIndex(state, ids, parentId, index),
      },
      'ui',
    )
    // Opened, or a layer dropped into a folded group vanishes from the list — a search's fold too.
    if (parentId !== null) open([parentId])
  }

  // ⌘A here picks every layer — the picture's own ⌘A, its marquee, stays the canvas's.
  const onKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    const all = () => act('image.selectLayers', { path, mode: 'all' }, 'ui')
    if (
      hearKey(event.nativeEvent, ['scene'], command => (command === 'scene.selectAll' ? all : null))
    )
      event.stopPropagation()
  }

  // An adjustment dropped among its layer's moves there; layers land as `move` says.
  const insert = (ids: readonly string[], parentId: string | null, index: number): void => {
    const carried = byId.get(ids[0] ?? '')
    const part = carried?.part
    const owner = carried?.layer
    if (!part || !owner) return move(ids, parentId, index)
    if (part.kind !== 'adjustment') return
    act(
      'image.moveAdjustment',
      {
        path,
        layerId: owner.id,
        adjustmentId: part.adjustment.id,
        index: partIndex(owner, index),
      },
      'ui',
    )
  }
  // An adjustment carried lands only among its layer's adjustments; a layer, only among layers. A
  // place between two rows is a place in the stack: in a list a search narrows, the neighbours on
  // screen are not the layer's, so only a drop onto a group is offered — the Outliner's rule.
  const insertable = (node: LayerNode, dragged: readonly LayerNode[]): boolean => {
    if (searched) return false
    const carried = dragged[0]
    return carried?.part
      ? node.part?.kind === 'adjustment' && node.layer.id === carried.layer.id
      : !node.part
  }

  const menuLayer = layerById(state, menuFor)

  return (
    <div className="flex h-full min-h-0 flex-col">
      <CollectionBar
        scId="layers"
        state={collection}
        onChange={setCollection}
        layout="inline"
        growSearch
        display={false}
        hints={{ search: t('layers.searchHint') }}
      />
      {/* ⌘A heard on the list alone: typed in the search, it selects the words. */}
      <div className="min-h-0 flex-1" onContextMenuCapture={menu.capture} onKeyDown={onKeyDown}>
        {nodes.length === 0 ? (
          <EmptyState icon={mdiLayersOutline} message={t('layers.noMatch')} />
        ) : (
          <Tree<LayerNode>
            nodes={nodes}
            label={t('panels.layers')}
            selectedIds={selectedIds}
            expandedIds={expandedIds}
            expandable={node => !node.part && folds(node.layer)}
            onToggle={toggle}
            // A picture keeps one layer armed: a click in the void, or ⌘ on the last one, keeps it. A
            // style or an adjustment clicked is picked alone, its layer armed.
            onSelect={(ids, mode) => {
              const chosen = byId.get(ids.at(-1) ?? '')
              if (chosen?.part) return void pickPart(path, chosen.layer.id, chosen.part)
              const layers = ids.filter(id => !byId.get(id)?.part)
              const next = applySelection(picked, layers, mode)
              if (next.length > 0 && (next !== picked || pickedPart))
                act('image.selectLayers', { path, layerIds: next }, 'ui')
            }}
            // Taking hold of a row already picked takes the whole selection with it. A style stays
            // where Photoshop's order puts it.
            dragMultiple
            draggable={node => node.part?.kind !== 'style'}
            insertable={insertable}
            // Only a group holds layers; dropped onto one, the layers go to its top.
            droppable={(node, dragged) =>
              !dragged.some(one => one.part) && !node.part && isGroup(node.layer)
            }
            onDrop={(ids, parentId) => move(ids, parentId)}
            onInsert={insert}
            // The row is already picked: `Tree` picks on pointer down. A style or an adjustment has no
            // menu: its eye, its settings and Delete are all it has.
            onContextMenu={node => {
              if (node.part) return
              setMenuFor(node.id)
              menu.open()
            }}
            renderTrailing={({ node }) => {
              const eye = eyeOf(path, node, picked, t)
              return (
                <VisibilityToggle
                  visible={eye.visible}
                  label={t('layers.visible')}
                  description={eye.hint}
                  onToggle={eye.toggle}
                />
              )
            }}
            renderRow={({ node: { layer, part } }) =>
              part ? (
                <LayerPartRow layer={layer} part={part} />
              ) : (
                <LayerRow
                  path={path}
                  layer={layer}
                  picked={picked}
                  renaming={renaming === layer.id}
                  onRename={setRenaming}
                  onRenamed={closeRename}
                />
              )
            }
          />
        )}
      </div>
      {menu.at && menuLayer && (
        <ContextMenu at={menu.at} onClose={menu.close}>
          {renderMenuRows(
            layerMenuRows({
              path,
              layerIds: actedOn(picked, menuLayer.id),
              t,
              onRename: () => setRenaming(menuLayer.id),
            }),
            menu.close,
          )}
        </ContextMenu>
      )}
    </div>
  )
}

/** What the bin says of what it deletes (`removalOf`). */
const BIN_WORDS: Record<Removal, { label: string; hint: string }> = {
  remove: { label: 'layers.remove', hint: 'layers.removeHint' },
  removeStyle: { label: 'layerStyle.remove', hint: 'layerStyle.removeHint' },
  removeAdjustment: { label: 'adjustment.remove', hint: 'adjustment.removeHint' },
}

/** A style or an adjustment picked, as a click on its row does: its layer armed alone. */
function pickPart(path: string, layerId: string, part: LayerPart): void {
  if (part.kind === 'style')
    return void act('image.selectLayerStyle', { path, layerId, style: part.style }, 'ui')
  act('image.selectAdjustment', { path, layerId, adjustmentId: part.adjustment.id }, 'ui')
}

/**
 * What a row's eye shows and does: a style's or an adjustment's, set on it alone, or a layer's,
 * set on the layers picked with it.
 */
function eyeOf(path: string, { layer, part }: LayerNode, picked: readonly string[], t: TFunction) {
  if (part?.kind === 'style') {
    const { style, settings } = part
    return {
      visible: settings.enabled,
      hint: t(settings.enabled ? 'layerStyle.hideHint' : 'layerStyle.showHint'),
      toggle: () =>
        act(
          'image.setLayerStyle',
          { path, layerId: layer.id, style, enabled: !settings.enabled },
          'ui',
        ),
    }
  }
  if (part) {
    const { id, visible } = part.adjustment
    return {
      visible,
      hint: t(visible ? 'adjustment.hideHint' : 'adjustment.showHint'),
      toggle: () =>
        act(
          'image.setAdjustment',
          { path, layerId: layer.id, adjustmentId: id, visible: !visible },
          'ui',
        ),
    }
  }
  return {
    visible: layer.visible,
    hint: t(layer.visible ? 'layers.hideHint' : 'layers.showHint'),
    toggle: () =>
      act(
        'image.setLayer',
        { path, layerIds: actedOn(picked, layer.id), visible: !layer.visible },
        'ui',
      ),
  }
}

/**
 * The Layers panel's title row: add a layer, delete the selected ones (or the style or adjustment
 * selected), add a style or an adjustment to the active layer, the operations on the selected
 * layers and the whole picture, and Fold all / Unfold all, as every panel holding a tree has it.
 * Nothing without a picture.
 */
export function LayersPanelActions() {
  const path = useFrontPicture()
  const state = usePictureStack(path)
  return path !== null && state !== null ? <StackActions path={path} state={state} /> : null
}

function StackActions({ path, state }: { path: string; state: PictureStack }) {
  const { t } = useTranslation()
  const picked = usePickedLayers(path, state)
  // What the bin deletes, as Delete does: the style or the adjustment picked, else the layers.
  const removing = useSyncExternalStore(onPictureChange, () => removalOf(path))
  const bin = BIN_WORDS[removing]
  // Followed as the picture changes: the pixels still read grey them too.
  const cannotAdd = useSyncExternalStore(onPictureChange, () => refusalAt(path, 'addLayer'))
  const cannotRemove = useSyncExternalStore(onPictureChange, () => refusalAt(path, removing))
  // The menus' rows are read when they open, never on each frame a drag rewrites the stack.
  // The rows of Image › Adjustments and Image › Layer Styles, on this panel's picture: the one in
  // front, which they grey by.
  const adding = (entries: readonly AddEntry[]) => (close: () => void) => {
    const rows = entries.map(entry => {
      const refusal = entry.refuses()
      return closingRow(
        {
          key: entry.label,
          icon: entry.icon,
          label: t(entry.label),
          tip: HINT_RIGHT(refusal ?? t(entry.help)),
          disabled: refusal !== null,
        },
        () => act(entry.action, { path, ...entry.input }, 'ui'),
      )
    })
    return renderMenuRows(rows, close)
  }
  const operations = (close: () => void) =>
    renderMenuRows(stackMenuRows({ path, layerIds: picked, t }), close)
  // What the list draws open says the button's word, the list folding or opening it all; none that
  // folds in the stack greys it. Once a stack: a drag rewrites it every frame.
  const expanded = useTreeFolds(folding => folding.layers.anyExpanded)
  const ask = useTreeFolds(folding => folding.ask)
  const foldsAny = useMemo(() => allLayers(state.layers).some(folds), [state.layers])

  return (
    <>
      <ToolButton
        icon={mdiPlus}
        label={t('layers.add')}
        description={cannotAdd ?? t('layers.addHint')}
        tooltip={TIP_BOTTOM}
        variant="header"
        acts
        disabled={cannotAdd !== null}
        onClick={() => act(pictureOperation('addLayer').action, { path }, 'ui')}
      />
      <ToolButton
        icon={mdiTrashCanOutline}
        label={t(bin.label)}
        description={cannotRemove ?? t(bin.hint)}
        tooltip={TIP_BOTTOM}
        variant="header"
        acts
        disabled={cannotRemove !== null}
        // The style or adjustment picked, else the selected layers (`removalOf`).
        onClick={() => act(pictureOperation(removing).action, { path }, 'ui')}
      />
      <MenuButton
        icon={mdiAutoFix}
        label={t('layerStyle.add')}
        description={t('layerStyle.addHint')}
        tooltip={TIP_BOTTOM}
        variant="header"
        acts
        rowCount={STYLE_ENTRIES.length}
        opensOnClick
        rows={adding(STYLE_ENTRIES)}
      />
      <MenuButton
        icon={mdiTune}
        label={t('adjustment.add')}
        description={t('adjustment.addHint')}
        tooltip={TIP_BOTTOM}
        variant="header"
        acts
        rowCount={ADJUSTMENT_ENTRIES.length}
        opensOnClick
        rows={adding(ADJUSTMENT_ENTRIES)}
      />
      <MenuButton
        icon={mdiDotsHorizontal}
        label={t('layers.operations')}
        description={t('layers.operationsHint')}
        tooltip={TIP_BOTTOM}
        variant="header"
        acts
        rowCount={STACK_OPERATIONS.length}
        opensOnClick
        rows={operations}
      />
      <TreeFoldButton
        expanded={expanded}
        onFold={() => ask('layers')}
        onUnfold={() => ask('layers')}
        refusal={foldsAny ? undefined : refusalTip({ refusal: 'nothingFolds', layer: null })}
      />
    </>
  )
}
