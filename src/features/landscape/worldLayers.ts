import { useRef } from 'react'
import { act } from '@/core/actions/registry'
import type { ReliefLayer, ScatterLayer, TerrainEditLayer, WorldLayer } from '@/model/world'
import { sculptEditOf } from '@/shared/domain/reliefStroke'
import { useLevelStore } from '@/stores/level'
import { hasChunks } from './layerWaits'
import { useLandscapeStore } from './landscapeStore'
import type { WorldNode } from './worldNodes'

/** What the Landscape panel reads of the open level, and the one door its brush settings go through. */

const EMPTY: readonly WorldLayer[] = []

/** An edit layer as a panel reads it: whole, but whether its sculpt or painted mask has chunks. */
const editShape = (edit: TerrainEditLayer) => ({
  ...edit,
  sculpt: hasChunks(edit.sculpt),
  mask: edit.mask?.kind === 'painted' ? hasChunks(edit.mask.weights) : edit.mask,
})

const terrainShape = (terrain: ReliefLayer) =>
  JSON.stringify({ ...terrain, edits: terrain.edits.map(editShape) })

/**
 * Whether two lists of layers draw the same panels: equal but for the chunks a stroke writes into
 * a terrain's edit layers. A scatter is compared whole: its painted mask moves what it places.
 */
function samePanels(one: readonly WorldLayer[], other: readonly WorldLayer[]): boolean {
  if (one === other) return true
  if (one.length !== other.length) return false
  return one.every((layer, at) => {
    const next = other[at]
    if (layer === next) return true
    if (layer.kind !== 'relief' || next?.kind !== 'relief') return false
    return terrainShape(layer) === terrainShape(next)
  })
}

/**
 * The open level's world layers as the panels draw them: the same list until something they show
 * changes, so a stroke step redraws neither the panel, its list, its menus nor the Details. Their
 * chunks may be a stroke behind: what reads them reads the level.
 */
export function useWorldLayers(): readonly WorldLayer[] {
  const held = useRef(EMPTY)
  return useLevelStore(state => {
    const layers = state.level?.world?.layers ?? EMPTY
    if (!samePanels(held.current, layers)) held.current = layers
    return held.current
  })
}

const terrainIn = (layers: readonly WorldLayer[], id: string | undefined) =>
  layers.find((layer): layer is ReliefLayer => layer.kind === 'relief' && layer.id === id)

const scatterIn = (layers: readonly WorldLayer[], id: string | undefined) =>
  layers.find((layer): layer is ScatterLayer => layer.kind === 'scatter' && layer.id === id)

type Armed = {
  terrain: ReliefLayer | undefined
  edit: TerrainEditLayer | undefined
  scatter: ScatterLayer | undefined
}

/** The armed layer, resolved against the level: what the tools, the menus and Details work on. */
export function useArmed(): Armed {
  const layers = useWorldLayers()
  const armed = useLandscapeStore(state => state.armedWorld)
  if (armed?.kind === 'scatter')
    return { terrain: undefined, edit: undefined, scatter: scatterIn(layers, armed.id) }
  const terrain = terrainIn(layers, armed?.id)
  const edit =
    armed?.kind === 'relief' ? terrain?.edits.find(one => one.id === armed.editId) : undefined
  return { terrain, edit, scatter: undefined }
}

/**
 * The edit layer a stroke on `terrain` writes into — the armed `edit`, else the first enabled
 * unlocked one — by the stroke's own rule (`sculptEditOf`): none where the action would refuse.
 */
export function sculptTargetOf(
  terrain: ReliefLayer,
  edit: TerrainEditLayer | undefined,
): TerrainEditLayer | undefined {
  const picked = sculptEditOf([terrain], { terrainId: terrain.id, editId: edit?.id ?? null })
  return picked ? terrain.edits.find(one => one.id === picked.editId) : undefined
}

/**
 * Writes `patch` (name, enabled, locked) on the layer a World row stands for, through the action
 * of its kind: ADS's per-field commands are one update per kind here.
 */
export function patchNode(node: WorldNode, patch: Record<string, unknown>): void {
  const { edit, scatter, terrain } = node
  if (edit && terrain) act('terrain.updateEdit', { id: terrain.id, editId: edit.id, ...patch })
  else if (scatter) act('terrain.updateScatter', { id: scatter.id, ...patch })
  else if (terrain) act('terrain.update', { id: terrain.id, ...patch })
}

/** The brush and arming state, through `terrain.setBrush` like any agent sets it. */
export function setBrush(input: Record<string, unknown>): void {
  act('terrain.setBrush', input)
}
