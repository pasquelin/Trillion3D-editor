/**
 * The world layers' defaults and factories, ported from AI Desktop Studio's `shared/domain/scene.ts`
 * and `sceneModel.ts`: what a new terrain or edit holds, and which layers draw. The shapes
 * themselves are the level's zod schema (`model/world.ts`).
 */
import {
  GROUND_MATERIAL_CHANNELS,
  type GroundMaterialChannel,
  type ReliefLayer,
  type ScatterLayer,
  type TerrainEditLayer,
  type TerrainLocks,
  type TextureRef,
  type WorldLayer,
} from '@/model/world'
import { RELIEF_CHUNK_TEXELS } from './reliefMetrics'

export { GROUND_MATERIAL_CHANNELS }

/** What the height and scatter readers need of a level: its layers, in drawing order. */
export type LayeredWorld = { layers: readonly WorldLayer[] }

const UNLOCKED_TERRAIN: TerrainLocks = Object.freeze({ sculpt: false, placement: false })

/** A file that omits the placement: min corner at the world origin, side of the default ground. */
export const DEFAULT_RELIEF_ORIGIN: ReliefLayer['origin'] = Object.freeze({ x: 0, z: 0 })
export const DEFAULT_RELIEF_SIZE: ReliefLayer['size'] = Object.freeze({ x: 20, z: 20 })
export const DEFAULT_RELIEF_ELEVATION: ReliefLayer['elevation'] = Object.freeze({
  min: 0,
  max: 1,
})
const DEFAULT_RELIEF_NAME = 'Terrain'
export const DEFAULT_EDIT_NAME = 'Sculpt'
/** Four channels of one RGBA weights picture: one material each. */
export const MAX_GROUND_MATERIALS = GROUND_MATERIAL_CHANNELS.length

export function groundMaterialChannelOffset(channel: GroundMaterialChannel): number {
  return GROUND_MATERIAL_CHANNELS.indexOf(channel)
}

export function terrainEditLayer(
  patch: Partial<TerrainEditLayer> & { id: string },
): TerrainEditLayer {
  return {
    id: patch.id,
    name: patch.name ?? DEFAULT_EDIT_NAME,
    enabled: patch.enabled ?? true,
    locked: patch.locked ?? false,
    alpha: patch.alpha ?? 1,
    ...(patch.sculpt && patch.sculpt.chunks.length > 0 ? { sculpt: patch.sculpt } : {}),
    ...(patch.mask ? { mask: patch.mask } : {}),
  }
}

export function enabledTerrains(layers: readonly WorldLayer[]): readonly ReliefLayer[] {
  return layers.filter((layer): layer is ReliefLayer => layer.kind === 'relief' && layer.enabled)
}

export function enabledScatters(layers: readonly WorldLayer[]): readonly ScatterLayer[] {
  return layers.filter((layer): layer is ScatterLayer => layer.kind === 'scatter' && layer.enabled)
}

export function reliefLayer(
  heightmap: TextureRef,
  patch: Partial<Omit<ReliefLayer, 'kind' | 'heightmap'>> & { id: string },
): ReliefLayer {
  return {
    kind: 'relief',
    id: patch.id,
    name: patch.name ?? DEFAULT_RELIEF_NAME,
    enabled: patch.enabled ?? true,
    locked: patch.locked ?? UNLOCKED_TERRAIN,
    heightmap,
    origin: patch.origin ?? DEFAULT_RELIEF_ORIGIN,
    size: patch.size ?? DEFAULT_RELIEF_SIZE,
    elevation: patch.elevation ?? DEFAULT_RELIEF_ELEVATION,
    grain: patch.grain ?? RELIEF_CHUNK_TEXELS,
    edits: patch.edits ?? [],
    groundMaterials: (patch.groundMaterials ?? []).slice(0, MAX_GROUND_MATERIALS),
    groundWeights: patch.groundWeights ?? null,
  }
}
