import type { GroundSurface } from '@game'
import { DEFAULT_LAYER_INFO, type LayerInfo } from '@/model/landscape'
import type { GroundMaterialChannel, ReliefLayer, WorldLayer } from '@/model/world'
import { paintPixelAt, type GroundPaint } from '@/shared/domain/groundPaint'
import { containsXZ } from '@/shared/domain/relief'
import { enabledTerrains, groundMaterialChannelOffset } from '@/shared/domain/world'
import { terrainHeightAt } from './scatterSurface'
import type { TerrainFiles } from './terrainFiles'

/**
 * What a terrain's paint layers weigh at a point, and which of them is the ground there: the
 * dominant layer, past its Layer Info's minimum weight, whose physical material a hit reads. The
 * editor's Erosion reads the same weights for the layers' hardness. Shared by the editor and the
 * game, which both hold the weights picture decoded.
 */

/** One paint layer's share of the ground at a point, its weights summed to 1 as they are drawn. */
export type LayerWeight = { channel: GroundMaterialChannel; weight: number }

/** The paint layers of `terrain` weighed at world (x, z); none off the terrain or without layers. */
export function layerWeightsAt(
  terrain: ReliefLayer,
  paint: GroundPaint | null,
  x: number,
  z: number,
): LayerWeight[] {
  if (!containsXZ(terrain, x, z)) return []
  const channels = terrain.groundMaterials.map(material => material.channel)
  const first = channels[0]
  if (!first) return []
  // Without a weights picture the first layer covers the ground, as the studio draws it.
  if (!paint) return [{ channel: first, weight: 1 }]
  const at = paintPixelAt(paint, terrain, x, z)
  const raw = channels.map(channel => ({
    channel,
    weight: (paint.pixels[at + groundMaterialChannelOffset(channel)] ?? 0) / 255,
  }))
  const total = raw.reduce((sum, layer) => sum + layer.weight, 0)
  if (total <= 0) return [{ channel: first, weight: 1 }]
  return raw.map(layer => ({ channel: layer.channel, weight: layer.weight / total }))
}

const infoOf = (infos: readonly LayerInfo[], terrainId: string, channel: GroundMaterialChannel) =>
  infos.find(info => info.terrainId === terrainId && info.channel === channel) ?? {
    terrainId,
    channel,
    ...DEFAULT_LAYER_INFO,
  }

/**
 * The ground at a point: the heaviest paint layer among those painted past their Layer Info's
 * minimum weight, and its physical material (null when it names none).
 */
export function dominantLayer(
  terrain: ReliefLayer,
  paint: GroundPaint | null,
  infos: readonly LayerInfo[],
  x: number,
  z: number,
): { channel: GroundMaterialChannel; weight: number; physicalMaterial: string | null } | null {
  let best: LayerWeight | null = null
  for (const layer of layerWeightsAt(terrain, paint, x, z)) {
    const info = infoOf(infos, terrain.id, layer.channel)
    if (layer.weight <= 0 || layer.weight < info.minimumWeight) continue
    if (!best || layer.weight > best.weight) best = layer
  }
  if (!best) return null
  const named = infoOf(infos, terrain.id, best.channel).physicalMaterial
  return { ...best, physicalMaterial: named || null }
}

/**
 * What `game.surfaceAt` answers: the terrain at world (x, z) — the first enabled one there, as
 * they are drawn —, its height, and its dominant layer; null off every terrain. The heightmaps
 * and weights pictures must be decoded in `files` first.
 */
export function groundSurfaceAt(
  layers: readonly WorldLayer[],
  files: TerrainFiles,
  infos: readonly LayerInfo[],
  x: number,
  z: number,
): GroundSurface | null {
  const terrain = enabledTerrains(layers).find(
    one =>
      x >= one.origin.x &&
      z >= one.origin.z &&
      x <= one.origin.x + one.size.x &&
      z <= one.origin.z + one.size.z,
  )
  if (!terrain) return null
  const paint = terrain.groundWeights
    ? (files.groundPaint(terrain.groundWeights.assetId) ?? null)
    : null
  const layer = dominantLayer(terrain, paint, infos, x, z)
  return {
    terrain: terrain.name,
    height: terrainHeightAt([terrain], files, x, z) ?? terrain.elevation.min,
    layer: layer?.channel ?? null,
    weight: layer?.weight ?? 0,
    physicalMaterial: layer?.physicalMaterial ?? null,
  }
}

/** Decodes what `groundSurfaceAt` reads: each enabled terrain's heightmap and weights picture. */
export async function loadGroundFiles(
  layers: readonly WorldLayer[],
  files: TerrainFiles,
): Promise<void> {
  await Promise.allSettled(
    enabledTerrains(layers).flatMap(terrain => [
      files.loadHeightmap(terrain.heightmap.assetId),
      ...(terrain.groundWeights ? [files.loadGroundPaint(terrain.groundWeights.assetId)] : []),
    ]),
  )
}

/**
 * How much the ground at a point gives to the Erosion tool, its Softness: 1 less each layer's
 * weight times its hardness, never below 0.
 */
export function softnessAt(
  terrain: ReliefLayer,
  paint: GroundPaint | null,
  infos: readonly LayerInfo[],
  x: number,
  z: number,
): number {
  let softness = 1
  for (const layer of layerWeightsAt(terrain, paint, x, z))
    softness -= layer.weight * infoOf(infos, terrain.id, layer.channel).hardness
  return Math.max(softness, 0)
}
