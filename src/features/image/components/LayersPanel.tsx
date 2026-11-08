import { mdiDotsHorizontal, mdiLayersOutline, mdiPlus, mdiTrashCanOutline, mdiTune } from '@mdi/js'
import { useCallback, useMemo, useState, useSyncExternalStore, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { ContextMenu } from '@/components/ContextMenu'
import { EmptyState } from '@/components/EmptyState'
import { MenuButton } from '@/components/MenuButton'
import { closingRow } from '@/components/closingRow'
import { renderMenuRows } from '@/components/menuRows'
import { ToolButton } from '@/components/ToolButton'
import { Tree } from '@/components/Tree'
import { VisibilityToggle } from '@/components/VisibilityToggle'
import { act } from '@/core/actions/registry'
import { allLayers, isGroup, layerById } from '@/engines/canvas/canvasState'
import { hearKey } from '@/features/shell/shortcuts'
import { actedOn, applySelection } from '@/helpers/selection'
import { HINT_RIGHT, TIP_BOTTOM } from '@/helpers/tooltip'
import { usePointerMenu } from '@/hooks/usePointerMenu'
import { ADJUSTMENT_ENTRIES, onPictureChange, refusalAt } from '../imageMenus'
import { layerNodes, stackIndex, type LayerNode } from '../layerNodes'
import { pictureOperation } from '../layerRules'
import {
  useFrontPicture,
  usePickedLayers,
  usePictureStack,
  type PictureStack,
} from './frontPicture'
import { layerMenuRows, STACK_OPERATIONS, stackMenuRows } from './layerMenu'
import { LayerRow } from './LayerRow'

/**
 * The layer stack of the picture in front — AI Desktop Studio's Layers panel, through the same
 * `Tree` as the Outliner: top of the stack first, groups folding, ⌘-click and ⇧-click picking
 * several (the last one armed), drag to reorder or into a group, the eye pinned on the right.
 * Every change is the action an agent calls.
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

  const nodes = useMemo(() => layerNodes(state.layers), [state.layers])
  // Folding lives on the group itself, so the set is read off the stack, never held beside it.
  const expandedIds = useMemo(
    () =>
      new Set(
        allLayers(state.layers)
          .filter(layer => isGroup(layer) && !layer.collapsed)
          .map(layer => layer.id),
      ),
    [state.layers],
  )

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

  const menuLayer = layerById(state, menuFor)

  return (
    <div className="h-full min-h-0" onContextMenuCapture={menu.capture} onKeyDown={onKeyDown}>
      <Tree<LayerNode>
        nodes={nodes}
        label={t('panels.layers')}
        selectedIds={picked}
        expandedIds={expandedIds}
        expandable={node => isGroup(node.layer)}
        onToggle={id =>
          act('image.foldLayer', { path, layerId: id, collapsed: expandedIds.has(id) }, 'ui')
        }
        // A picture keeps one layer armed: a click in the void, or ⌘ on the last one, keeps it.
        onSelect={(ids, mode) => {
          const next = applySelection(picked, ids, mode)
          if (next.length > 0 && next !== picked)
            act('image.selectLayers', { path, layerIds: next }, 'ui')
        }}
        // Taking hold of a row already picked takes the whole selection with it.
        dragMultiple
        // Only a group holds layers; dropped onto one, the layers go to its top.
        droppable={node => isGroup(node.layer)}
        onDrop={(ids, parentId) => move(ids, parentId)}
        onInsert={move}
        // The row is already picked: `Tree` picks on pointer down.
        onContextMenu={node => {
          setMenuFor(node.id)
          menu.open()
        }}
        renderTrailing={({ node: { layer } }) => (
          <VisibilityToggle
            visible={layer.visible}
            label={t('layers.visible')}
            description={t(layer.visible ? 'layers.hideHint' : 'layers.showHint')}
            onToggle={() =>
              act(
                'image.setLayer',
                { path, layerIds: actedOn(picked, layer.id), visible: !layer.visible },
                'ui',
              )
            }
          />
        )}
        renderRow={({ node: { layer } }) => (
          <LayerRow
            path={path}
            layer={layer}
            picked={picked}
            renaming={renaming === layer.id}
            onRename={setRenaming}
            onRenamed={closeRename}
          />
        )}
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
 * The Layers panel's title row: add a layer, delete the selected ones, lay an adjustment over the
 * stack, and the operations on the selected layers and the whole picture. Nothing without a picture.
 */
export function LayersPanelActions() {
  const path = useFrontPicture()
  const state = usePictureStack(path)
  return path !== null && state !== null ? <StackActions path={path} state={state} /> : null
}

function StackActions({ path, state }: { path: string; state: PictureStack }) {
  const { t } = useTranslation()
  const picked = usePickedLayers(path, state)
  // Followed as the picture changes: the pixels still read grey them too.
  const cannotAdd = useSyncExternalStore(onPictureChange, () => refusalAt(path, 'addLayer'))
  const cannotRemove = useSyncExternalStore(onPictureChange, () => refusalAt(path, 'remove'))
  // The menus' rows are read when they open, never on each frame a drag rewrites the stack.
  // The rows of Image › Adjustments, on this panel's picture: the one in front, which they grey by.
  const adjustments = (close: () => void) => {
    const rows = ADJUSTMENT_ENTRIES.map(entry => {
      const refusal = entry.refuses?.() ?? null
      return closingRow(
        {
          key: entry.input.adjustment,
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
        label={t('layers.remove')}
        description={cannotRemove ?? t('layers.removeHint')}
        tooltip={TIP_BOTTOM}
        variant="header"
        acts
        disabled={cannotRemove !== null}
        onClick={() => act(pictureOperation('remove').action, { path, layerIds: picked }, 'ui')}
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
    </>
  )
}
