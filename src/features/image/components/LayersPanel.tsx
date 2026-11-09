import { mdiDotsHorizontal, mdiLayersOutline, mdiPlus, mdiTrashCanOutline, mdiTune } from '@mdi/js'
import { useCallback, useMemo, useState, useSyncExternalStore, type KeyboardEvent } from 'react'
import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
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
import { actedOn, applySelection } from '@/helpers/selection'
import { HINT_RIGHT, TIP_BOTTOM } from '@/helpers/tooltip'
import { usePointerMenu } from '@/hooks/usePointerMenu'
import { ADJUSTMENT_ENTRIES, onPictureChange, refusalAt, removalOf } from '../imageMenus'
import { layerNodes, partIndex, stackIndex, type LayerNode } from '../layerNodes'
import { pictureOperation, refusalTip } from '../layerRules'
import {
  useFrontPicture,
  usePickedAdjustment,
  usePickedLayers,
  usePictureStack,
  type PictureStack,
} from './frontPicture'
import { layerMenuRows, STACK_OPERATIONS, stackMenuRows } from './layerMenu'
import { LayerPartRow, LayerRow } from './LayerRow'

/**
 * The layer stack of the picture in front — AI Desktop Studio's Layers panel, through the same
 * `Tree` as the Outliner: top of the stack first, groups folding, ⌘-click and ⇧-click picking
 * several (the last one armed), drag to reorder or into a group, the eye pinned on the right. A
 * layer's adjustments are rows under it, folding with it: a click picks one for Details, a drag
 * reorders them within their layer. Every change is the action an agent calls.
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
  const { t } = useTranslation()
  // Which row has its name open: one at a time, and the menu opens it as well as the row.
  const [renaming, setRenaming] = useState<string | null>(null)
  const closeRename = useCallback(() => setRenaming(null), [])
  const menu = usePointerMenu()
  const [menuFor, setMenuFor] = useState<string | null>(null)
  const picked = usePickedLayers(path, state)
  const pickedPart = usePickedAdjustment(path, state)

  const nodes = useMemo(() => layerNodes(state.layers, null, true), [state.layers])
  const byId = useMemo(() => new Map(nodes.map(node => [node.id, node])), [nodes])
  // Folding lives on the layer itself, so the set is read off the stack, never held beside it.
  const expandedIds = useMemo(
    () =>
      new Set(
        allLayers(state.layers)
          .filter(layer => folds(layer) && !folded(layer))
          .map(layer => layer.id),
      ),
    [state.layers],
  )
  // An adjustment picked is the one row selected: Details shows it, not its layer.
  const selectedIds = useMemo(() => {
    const row = pickedPart
      ? nodes.find(
          node => node.part?.adjustment === pickedPart && node.layer.id === state.activeLayerId,
        )
      : undefined
    return row ? [row.id] : picked
  }, [nodes, picked, pickedPart, state.activeLayerId])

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
    // Opened, or a layer dropped into a folded group vanishes from the list.
    if (parentId !== null)
      act('image.foldLayer', { path, layerId: parentId, collapsed: false }, 'ui')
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
  // An adjustment carried lands only among its layer's adjustments; a layer, only among layers.
  const insertable = (node: LayerNode, dragged: readonly LayerNode[]): boolean => {
    const carried = dragged[0]
    return carried?.part
      ? node.part !== undefined && node.layer.id === carried.layer.id
      : !node.part
  }

  const menuLayer = layerById(state, menuFor)

  return (
    <div className="h-full min-h-0" onContextMenuCapture={menu.capture} onKeyDown={onKeyDown}>
      <Tree<LayerNode>
        nodes={nodes}
        label={t('panels.layers')}
        selectedIds={selectedIds}
        expandedIds={expandedIds}
        expandable={node => !node.part && folds(node.layer)}
        onToggle={id =>
          act('image.foldLayer', { path, layerId: id, collapsed: expandedIds.has(id) }, 'ui')
        }
        // A picture keeps one layer armed: a click in the void, or ⌘ on the last one, keeps it. An
        // adjustment clicked is picked alone, its layer armed.
        onSelect={(ids, mode) => {
          const chosen = byId.get(ids.at(-1) ?? '')
          if (chosen?.part)
            return void act(
              'image.selectAdjustment',
              { path, layerId: chosen.layer.id, adjustmentId: chosen.part.adjustment.id },
              'ui',
            )
          const layers = ids.filter(id => !byId.get(id)?.part)
          const next = applySelection(picked, layers, mode)
          if (next.length > 0 && (next !== picked || pickedPart))
            act('image.selectLayers', { path, layerIds: next }, 'ui')
        }}
        // Taking hold of a row already picked takes the whole selection with it.
        dragMultiple
        insertable={insertable}
        // Only a group holds layers; dropped onto one, the layers go to its top.
        droppable={(node, dragged) =>
          !dragged.some(one => one.part) && !node.part && isGroup(node.layer)
        }
        onDrop={(ids, parentId) => move(ids, parentId)}
        onInsert={insert}
        // The row is already picked: `Tree` picks on pointer down. An adjustment has no menu: its
        // eye, its settings and Delete are all it has.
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

/**
 * What a row's eye shows and does: an adjustment's, set on it alone, or a layer's, set on the
 * layers picked with it.
 */
function eyeOf(path: string, { layer, part }: LayerNode, picked: readonly string[], t: TFunction) {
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
 * The Layers panel's title row: add a layer, delete the selected ones (or the adjustment selected),
 * add an adjustment to the active layer, the operations on the selected layers and the whole
 * picture, and Fold all / Unfold all, as every panel holding a tree has it. Nothing without a
 * picture.
 */
export function LayersPanelActions() {
  const path = useFrontPicture()
  const state = usePictureStack(path)
  return path !== null && state !== null ? <StackActions path={path} state={state} /> : null
}

function StackActions({ path, state }: { path: string; state: PictureStack }) {
  const { t } = useTranslation()
  const picked = usePickedLayers(path, state)
  // What the bin deletes, as Delete does: the adjustment picked, else the layers.
  const removing = useSyncExternalStore(onPictureChange, () => removalOf(path))
  const pickedPart = removing === 'removeAdjustment'
  // Followed as the picture changes: the pixels still read grey them too.
  const cannotAdd = useSyncExternalStore(onPictureChange, () => refusalAt(path, 'addLayer'))
  const cannotRemove = useSyncExternalStore(onPictureChange, () => refusalAt(path, removing))
  // The menus' rows are read when they open, never on each frame a drag rewrites the stack.
  // The rows of Image › Adjustments, on this panel's picture: the one in front, which they grey by.
  const adjustments = (close: () => void) => {
    const rows = ADJUSTMENT_ENTRIES.map(entry => {
      const refusal = entry.refuses?.() ?? null
      return closingRow(
        {
          key: entry.input.kind,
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
  // Read off the stack, where folding lives: one group or adjustments open is something to fold,
  // and none that folds at all greys the button. Once a stack: a drag rewrites it every frame.
  const folding = useMemo(() => {
    const foldable = allLayers(state.layers).filter(folds)
    return { any: foldable.length > 0, unfolded: foldable.some(layer => !folded(layer)) }
  }, [state.layers])
  const foldAll = (collapsed: boolean) =>
    act('image.foldLayer', { path, all: true, collapsed }, 'ui')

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
        label={t(pickedPart ? 'adjustment.remove' : 'layers.remove')}
        description={cannotRemove ?? t(pickedPart ? 'adjustment.removeHint' : 'layers.removeHint')}
        tooltip={TIP_BOTTOM}
        variant="header"
        acts
        disabled={cannotRemove !== null}
        // What Delete takes: the adjustment picked, else the selected layers (`removalOf`).
        onClick={() => act(pictureOperation(removing).action, { path }, 'ui')}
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
        rows={adjustments}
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
        expanded={folding.unfolded}
        onFold={() => foldAll(true)}
        onUnfold={() => foldAll(false)}
        refusal={folding.any ? undefined : refusalTip({ refusal: 'nothingFolds', layer: null })}
      />
    </>
  )
}
