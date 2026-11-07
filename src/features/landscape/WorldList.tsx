import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Tree } from '@/components/Tree'
import { VisibilityToggle } from '@/components/VisibilityToggle'
import { useLandscapeStore } from './landscapeStore'
import { act } from '@/core/actions/registry'
import { patchNode, setBrush, useWorldLayers } from './worldLayers'
import { WorldRow } from './WorldRow'
import { worldNodeId, worldNodes } from './worldNodes'

/** The level's terrains, their edit layers and the scatters, as AI Desktop Studio lists them. */
export function WorldList() {
  const { t } = useTranslation()
  const layers = useWorldLayers()
  const armed = useLandscapeStore(state => state.armedWorld)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(new Set())
  const known = useRef(new Set<string>())

  const nodes = useMemo(() => worldNodes(layers), [layers])

  useEffect(() => {
    const fresh = layers.filter(layer => !known.current.has(layer.id))
    if (fresh.length === 0) return
    for (const layer of fresh) known.current.add(layer.id)
    setExpandedIds(current => new Set([...current, ...fresh.map(layer => layer.id)]))
  }, [layers])

  const labels = useMemo(
    () => ({
      visible: t('world.visible'),
      show: t('world.showHint'),
      hide: t('world.hideHint'),
      rename: t('world.rename'),
      locks: t('world.locks'),
      locksHint: t('world.locksHint'),
      lockSculpt: t('world.lockSculpt'),
      lockSculptHint: t('world.lockSculptHint'),
      lockPlacement: t('world.lockPlacement'),
      lockPlacementHint: t('world.lockPlacementHint'),
      lockEdit: t('world.lockEdit'),
      lockEditHint: t('world.lockEditHint'),
    }),
    [t],
  )

  const selectedId = armed
    ? armed.kind === 'relief'
      ? worldNodeId(armed.id, armed.editId)
      : armed.id
    : null

  const move = (id: string, parentId: string | null, index: number): void => {
    const node = nodes.find(one => one.id === id)
    if (!node) return
    if (node.kind === 'terrain' || node.kind === 'scatter') {
      if (parentId !== null) return
      const layerId = node.kind === 'scatter' ? node.scatter?.id : node.terrain?.id
      if (!layerId) return
      const order = layers.map(layer => layer.id).filter(one => one !== layerId)
      order.splice(index, 0, layerId)
      act('terrain.reorder', { order })
      return
    }
    const edit = node.edit
    const terrain = node.terrain
    if (!edit || !terrain || parentId !== terrain.id) return
    const order = terrain.edits.map(one => one.id).filter(editId => editId !== edit.id)
    order.splice(index, 0, edit.id)
    act('terrain.reorderEdits', { id: terrain.id, order })
  }

  return (
    <Tree
      nodes={nodes}
      label={t('panels.landscape')}
      selectedIds={selectedId ? [selectedId] : []}
      expandedIds={expandedIds}
      expandable={node => node.kind === 'terrain' && (node.terrain?.edits.length ?? 0) > 0}
      onToggle={id =>
        setExpandedIds(current => {
          const next = new Set(current)
          if (next.has(id)) next.delete(id)
          else next.add(id)
          return next
        })
      }
      onSelect={ids => {
        const id = ids.at(-1)
        const node = id ? nodes.find(one => one.id === id) : undefined
        if (!node) {
          setBrush({ layer: null })
          return
        }
        if (node.kind === 'scatter' && node.scatter) {
          setBrush({ layer: { kind: 'scatter', id: node.scatter.id } })
          return
        }
        if (node.terrain) {
          setBrush({
            layer: { kind: 'relief', id: node.terrain.id, editId: node.edit?.id ?? null },
          })
        }
      }}
      droppable={() => false}
      onInsert={(ids, parentId, index) => ids.forEach(id => move(id, parentId, index))}
      renderTrailing={row => {
        const enabled = row.node.edit
          ? row.node.edit.enabled
          : (row.node.scatter?.enabled ?? row.node.terrain?.enabled ?? true)
        return (
          <VisibilityToggle
            visible={enabled}
            label={labels.visible}
            description={enabled ? labels.hide : labels.show}
            onToggle={() => patchNode(row.node, { enabled: !enabled })}
          />
        )
      }}
      renderRow={row => (
        <WorldRow
          node={row.node}
          labels={labels}
          renaming={renaming === row.node.id}
          onRename={() => setRenaming(row.node.id)}
          onRenamed={() => setRenaming(null)}
        />
      )}
    />
  )
}
