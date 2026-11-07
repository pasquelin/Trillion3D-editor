import { withPackedChunks } from '@/shared/domain/relief'
import { scatterLayer } from '@/shared/domain/scatter'
import { terrainEditLayer } from '@/shared/domain/world'
import type { Level } from './level'
import type {
  GroundMaterialLayer,
  PackedReliefChunk,
  ReliefLayer,
  ReliefMask,
  ReliefSculpt,
  ScatterLayer,
  TerrainEditLayer,
  WorldLayer,
} from './world'

/**
 * Pure edits of a level's world layers, ported from AI Desktop Studio's `reliefCommands.ts`,
 * `scatterCommands.ts` and `worldLayerCommands.ts`. The studio's commands refuse in silence; an
 * action here must tell an agent why, so a refusal throws its reason. A sculpt swaps the packed
 * deltas of the chunks it touched, never a copy of the heightfield.
 */

export const layersOf = (level: Level): readonly WorldLayer[] => level.world?.layers ?? []

export function withLayers(level: Level, layers: readonly WorldLayer[]): Level {
  return { ...level, world: { ...level.world, layers } }
}

type LayerKind = WorldLayer['kind']
type LayerOf<K extends LayerKind> = Extract<WorldLayer, { kind: K }>

const NOUN: Record<LayerKind, string> = { relief: 'terrain', scatter: 'scatter layer' }

const isLayer = <K extends LayerKind>(
  layer: WorldLayer,
  kind: K,
  id: string,
): layer is LayerOf<K> => layer.kind === kind && layer.id === id

function layerOfKind<K extends LayerKind>(level: Level, kind: K, id: string): LayerOf<K> {
  const found = layersOf(level).find((layer): layer is LayerOf<K> => isLayer(layer, kind, id))
  if (!found) throw new Error(`No ${NOUN[kind]} with id ${id}; call terrain.list`)
  return found
}

export const terrainOf = (level: Level, id: string): ReliefLayer => layerOfKind(level, 'relief', id)

export const scatterOf = (level: Level, id: string): ScatterLayer =>
  layerOfKind(level, 'scatter', id)

export function editOf(terrain: ReliefLayer, editId: string): TerrainEditLayer {
  const found = terrain.edits.find(edit => edit.id === editId)
  if (!found) throw new Error(`Terrain ${terrain.name} has no edit layer ${editId}`)
  return found
}

export function addWorldLayer(level: Level, layer: WorldLayer): Level {
  if (layersOf(level).some(one => one.id === layer.id)) throw new Error(`${layer.id} exists`)
  return withLayers(level, [...layersOf(level), layer])
}

export function removeWorldLayer(level: Level, id: string): Level {
  if (!layersOf(level).some(layer => layer.id === id)) throw new Error(`No world layer ${id}`)
  return withLayers(
    level,
    layersOf(level).filter(layer => layer.id !== id),
  )
}

/** The layers in `order`; ids it leaves out keep their place after it, unknown ones are skipped. */
export function reorderWorldLayers(level: Level, order: readonly string[]): Level {
  return withLayers(level, inOrder(layersOf(level), order))
}

export function patchTerrain(
  level: Level,
  id: string,
  patch: Partial<Omit<ReliefLayer, 'kind' | 'id'>>,
): Level {
  const terrain = terrainOf(level, id)
  const moves = patch.origin !== undefined || patch.size !== undefined
  if (moves && terrain.locked.placement && patch.locked?.placement !== false)
    throw new Error(`Terrain ${terrain.name} has its placement locked`)
  return mapTerrain(level, id, held => ({ ...held, ...patch }))
}

export function setGroundMaterials(
  level: Level,
  id: string,
  groundMaterials: readonly GroundMaterialLayer[],
): Level {
  const channels = new Set(groundMaterials.map(material => material.channel))
  if (channels.size !== groundMaterials.length)
    throw new Error('Two ground materials use the same channel')
  return patchTerrain(level, id, { groundMaterials })
}

export function addTerrainEdit(level: Level, terrainId: string, edit: TerrainEditLayer): Level {
  const terrain = terrainOf(level, terrainId)
  if (terrain.edits.some(one => one.id === edit.id)) throw new Error(`${edit.id} exists`)
  return mapTerrain(level, terrainId, held => ({ ...held, edits: [...held.edits, edit] }))
}

export function removeTerrainEdit(level: Level, terrainId: string, editId: string): Level {
  const edit = editOf(terrainOf(level, terrainId), editId)
  if (edit.locked) throw new Error(`Edit layer ${edit.name} is locked`)
  return mapTerrain(level, terrainId, held => ({
    ...held,
    edits: held.edits.filter(one => one.id !== editId),
  }))
}

export function reorderTerrainEdits(
  level: Level,
  terrainId: string,
  order: readonly string[],
): Level {
  const terrain = terrainOf(level, terrainId)
  const next = inOrder(terrain.edits, order)
  if (terrain.edits.some((edit, at) => edit.locked && next[at]?.id !== edit.id))
    throw new Error('A locked edit layer cannot move')
  return mapTerrain(level, terrainId, held => ({ ...held, edits: next }))
}

/** Name, enabled, locked or alpha of one edit; a locked edit takes nothing but its unlocking. */
export function patchTerrainEdit(
  level: Level,
  terrainId: string,
  editId: string,
  patch: Partial<Pick<TerrainEditLayer, 'name' | 'enabled' | 'locked' | 'alpha'>>,
): Level {
  const edit = editOf(terrainOf(level, terrainId), editId)
  const touchesMore = patch.name !== undefined || patch.alpha !== undefined
  if (edit.locked && patch.locked !== false && touchesMore)
    throw new Error(`Edit layer ${edit.name} is locked`)
  if (patch.alpha !== undefined && !Number.isFinite(patch.alpha))
    throw new Error('alpha must be a finite number')
  return mapEdit(level, terrainId, editId, held => ({ ...held, ...patch }))
}

export function setTerrainEditMask(
  level: Level,
  terrainId: string,
  editId: string,
  mask: ReliefMask | undefined,
): Level {
  const edit = editOf(terrainOf(level, terrainId), editId)
  if (edit.locked) throw new Error(`Edit layer ${edit.name} is locked`)
  return mapEdit(level, terrainId, editId, held => terrainEditLayer({ ...held, mask }))
}

const lockedSculpt = (terrain: ReliefLayer) => `Terrain ${terrain.name} has its sculpting locked`

/** Refuses a write to a terrain whose sculpting is locked, in the words every refusal uses. */
export function refuseLockedSculpt(terrain: ReliefLayer): void {
  if (terrain.locked.sculpt) throw new Error(lockedSculpt(terrain))
}

/** Why a stroke may not write into this edit, or null when it may. */
export function sculptRefusal(terrain: ReliefLayer, edit: TerrainEditLayer): string | null {
  if (!terrain.enabled) return `Terrain ${terrain.name} is hidden`
  if (terrain.locked.sculpt) return lockedSculpt(terrain)
  if (!edit.enabled) return `Edit layer ${edit.name} is hidden`
  if (edit.locked) return `Edit layer ${edit.name} is locked`
  return null
}

/** The edit a stroke writes into, or the reason it may not, thrown. */
function writableEdit(level: Level, terrainId: string, editId: string): TerrainEditLayer {
  const terrain = terrainOf(level, terrainId)
  const edit = editOf(terrain, editId)
  const refusal = sculptRefusal(terrain, edit)
  if (refusal) throw new Error(refusal)
  return edit
}

/** The dirtied chunks of a stroke, written over the edit's sculpt. */
export function sculptRelief(
  level: Level,
  terrainId: string,
  editId: string,
  chunks: readonly PackedReliefChunk[],
): Level {
  writableEdit(level, terrainId, editId)
  return mapEdit(level, terrainId, editId, held =>
    terrainEditLayer({ ...held, sculpt: withPackedChunks(held.sculpt, chunks) }),
  )
}

/**
 * The edit's whole sculpt replaced by these chunks, the rest dropped: what a layer redrawn from
 * scratch writes, as the layer reserved for splines is redrawn.
 */
export function replaceTerrainEditSculpt(
  level: Level,
  terrainId: string,
  editId: string,
  chunks: readonly PackedReliefChunk[],
): Level {
  writableEdit(level, terrainId, editId)
  return mapEdit(level, terrainId, editId, held =>
    terrainEditLayer({ ...held, sculpt: { chunks: [...chunks] } }),
  )
}

/**
 * The dirtied chunks of a mask stroke. A height or slope mask carries bounds a painted one cannot
 * hold, so the brush refuses rather than converting it in silence, as the studio does.
 */
export function paintTerrainEditMask(
  level: Level,
  terrainId: string,
  editId: string,
  chunks: readonly PackedReliefChunk[],
): Level {
  const edit = writableEdit(level, terrainId, editId)
  if (edit.mask && edit.mask.kind !== 'painted')
    throw new Error(`Edit layer ${edit.name} has a ${edit.mask.kind} mask, not a painted one`)
  return mapEdit(level, terrainId, editId, held =>
    terrainEditLayer({
      ...held,
      mask: { kind: 'painted', weights: withPackedChunks(paintedWeightsOf(held.mask), chunks) },
    }),
  )
}

export function paintedWeightsOf(mask: ReliefMask | undefined): ReliefSculpt | undefined {
  return mask?.kind === 'painted' ? mask.weights : undefined
}

/** Any field of a scatter layer; the factory keeps grass from colliding. */
export function patchScatter(
  level: Level,
  id: string,
  patch: Partial<Omit<ScatterLayer, 'kind' | 'id'>>,
): Level {
  const layer = scatterOf(level, id)
  const unlocksOnly = Object.keys(patch).every(
    key => key === 'locked' || key === 'enabled' || key === 'name',
  )
  if (layer.locked && !unlocksOnly) throw new Error(`Scatter layer ${layer.name} is locked`)
  if (patch.collision === true && (patch.category ?? layer.category) === 'grass')
    throw new Error('A grass scatter never collides')
  return mapScatter(level, id, held => scatterLayer({ ...held, ...patch }))
}

export function paintScatterMask(
  level: Level,
  id: string,
  chunks: readonly PackedReliefChunk[],
): Level {
  const layer = scatterOf(level, id)
  if (layer.locked) throw new Error(`Scatter layer ${layer.name} is locked`)
  if (layer.mask && layer.mask.kind !== 'painted')
    throw new Error(`Scatter layer ${layer.name} has a ${layer.mask.kind} mask, not a painted one`)
  return mapScatter(level, id, held =>
    scatterLayer({
      ...held,
      mask: { kind: 'painted', weights: withPackedChunks(paintedWeightsOf(held.mask), chunks) },
    }),
  )
}

function mapLayer<K extends LayerKind>(
  level: Level,
  kind: K,
  id: string,
  change: (layer: LayerOf<K>) => LayerOf<K>,
): Level {
  return withLayers(
    level,
    layersOf(level).map(layer => (isLayer(layer, kind, id) ? change(layer) : layer)),
  )
}

const mapTerrain = (level: Level, id: string, change: (terrain: ReliefLayer) => ReliefLayer) =>
  mapLayer(level, 'relief', id, change)

function mapEdit(
  level: Level,
  terrainId: string,
  editId: string,
  change: (edit: TerrainEditLayer) => TerrainEditLayer,
): Level {
  return mapTerrain(level, terrainId, terrain => ({
    ...terrain,
    edits: terrain.edits.map(edit => (edit.id === editId ? change(edit) : edit)),
  }))
}

const mapScatter = (level: Level, id: string, change: (layer: ScatterLayer) => ScatterLayer) =>
  mapLayer(level, 'scatter', id, change)

/** `items` in `order`; ids it leaves out keep their relative place after it (ADS `inOrder`). */
function inOrder<T extends { id: string }>(items: readonly T[], order: readonly string[]): T[] {
  const byId = new Map(items.map(one => [one.id, one]))
  const moved = order.flatMap(id => {
    const found = byId.get(id)
    if (found) byId.delete(id)
    return found ? [found] : []
  })
  return [...moved, ...byId.values()]
}
