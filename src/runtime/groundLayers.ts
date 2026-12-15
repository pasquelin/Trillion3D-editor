import type { GroundSurface } from '@game'
import type { TerrainLayer } from 'trillion3d'
import { layerInfoIn, type LayerInfo } from '@/model/landscape'
import {
  GROUND_MATERIAL_CHANNELS,
  type GroundMaterialChannel,
  type GroundMaterialLayer,
  type ReliefLayer,
  type WorldLayer,
} from '@/model/world'
import {
  paintLayersOf,
  readSettled,
  settledWeightsAt,
  type GroundPaint,
  type PaintLayers,
} from '@/shared/domain/groundPaint'
import type { HeightmapSamples } from '@/shared/domain/heightmap'
import {
  bilinearHeight,
  containsXZ,
  sameExtent,
  type ReliefExtent,
  type ReliefOverlay,
  type ReliefRead,
} from '@/shared/domain/relief'
import { fastReliefReader } from '@/shared/domain/reliefFastRead'
import { SLOPE_REACH, slopeFrom } from '@/shared/domain/scatterGround'
import { enabledTerrains } from '@/shared/domain/world'
import { clamp } from '@/shared/numeric'
import type { TerrainFiles } from './terrainFiles'
import { engineGrid } from './terrainGrid'

/**
 * What a terrain's paint layers weigh at a point, and which of them is the ground there: the
 * dominant layer, past its Layer Info's minimum weight, whose physical material a hit reads. The
 * editor's Erosion reads the same weights for the layers' hardness. Shared by the editor and the
 * game, which both hold the weights picture decoded.
 */

/** The ground materials in channel order, r first: the engine's layers, one each. */
export function orderedLayers(layers: readonly GroundMaterialLayer[]): GroundMaterialLayer[] {
  return GROUND_MATERIAL_CHANNELS.flatMap(channel => {
    const found = layers.find(candidate => candidate.channel === channel)
    return found ? [found] : []
  })
}

/** A terrain's paint layers as the engine's terrain holds them (`TerrainOptions.layers`). */
export type EngineGround = {
  layers: TerrainLayer[]
  /** The same layers prepared to read the weights picture by (`paintLayersFor`). */
  reading: PaintLayers
  /** What decides the layers: a terrain made with other ones is made again. */
  key: string
}

/**
 * The engine's layers of `terrain`: its ground materials in channel order, named by their channel,
 * each with how it blends, which is all the drawing reads — a mask (`LayerInfo.mask`) with its
 * word alone, never drawn, which takes none of a drawn layer's fields. With `physics`, also what only a body
 * or a ray reads: the least weight that lets the layer dominate a quad, and its physical material
 * (named, with its friction, its restitution and what a tyre leaves on it, its rubber and its
 * print; none while it names none). The editor draws without them, so a Layer Info slider never
 * remakes the terrain it shows.
 */
export function engineGround(
  terrain: ReliefLayer,
  infos: readonly LayerInfo[],
  physics: boolean,
): EngineGround {
  const { layers: reading } = preparedFor(terrain, infos)
  const layers = reading.channels.map((channel, index): TerrainLayer => {
    const info = layerInfoIn(infos, terrain.id, channel)
    const blend = reading.blends[index]
    if (blend === 'mask') return { name: channel, mask: true }
    const layer: TerrainLayer = { name: channel, blend }
    if (!physics) return layer
    layer.minimumWeight = info.minimumWeight
    if (info.physicalMaterial)
      layer.physicalMaterial = {
        name: info.physicalMaterial,
        friction: info.friction,
        restitution: info.restitution,
        rubber: info.rubber,
        print: info.print,
      }
    return layer
  })
  return { layers, reading, key: JSON.stringify(layers) }
}

/** Where terrain sample `sample` of `count` falls on a picture of `pixels`, fractions kept. */
const samplePixel = (sample: number, count: number, pixels: number): number =>
  clamp((sample / Math.max(1, count - 1)) * (pixels - 1), 0, pixels - 1)

/**
 * The weight of each engine layer at terrain sample (sx, sz), written into `out`: the picture read
 * between its four nearest pixels, settled as the engine's blend reads them (`settleWeights`), and
 * the first layer alone where nothing is painted or there is no picture. `samples` are the
 * terrain's own; the picture is stretched over them, its first pixel on the first sample and its
 * last on the last. The layers are the ones the terrain is drawn with.
 */
export function groundWeightReader(
  paint: GroundPaint | null,
  samples: { width: number; height: number },
  { offsets, blends }: PaintLayers,
): (sx: number, sz: number, out: Float32Array) => void {
  return (sx, sz, out) =>
    readSettled(
      paint,
      samplePixel(sx, samples.width, paint?.width ?? 1),
      samplePixel(sz, samples.height, paint?.height ?? 1),
      offsets,
      blends,
      out,
    )
}

/** What a terrain's layers are read with, prepared once and kept with its scratch space. */
type Prepared = {
  layers: PaintLayers
  /** Four times each layer's minimum weight: the least a quad's four corners sum to. */
  least: number[]
  physical: string[]
  sums: number[]
  corner: number[]
}

/** The prepared layers of each terrain, kept while its materials and the Layer Infos last. */
const prepared = new WeakMap<ReliefLayer, { infos: readonly LayerInfo[]; held: Prepared }>()

function preparedFor(terrain: ReliefLayer, infos: readonly LayerInfo[]): Prepared {
  const kept = prepared.get(terrain)
  if (kept && kept.infos === infos) return kept.held
  const ordered = orderedLayers(terrain.groundMaterials).map(({ channel }) => ({
    channel,
    info: layerInfoIn(infos, terrain.id, channel),
  }))
  const held: Prepared = {
    layers: paintLayersOf(
      ordered.map(({ channel, info }) => ({ channel, blend: info.mask ? 'mask' : info.blend })),
    ),
    // A mask dominates no quad, as the engine's never does.
    least: ordered.map(({ info }) => (info.mask ? Infinity : 4 * 255 * info.minimumWeight)),
    physical: ordered.map(({ info }) => info.physicalMaterial),
    sums: ordered.map(() => 0),
    corner: ordered.map(() => 0),
  }
  prepared.set(terrain, { infos, held })
  return held
}

/**
 * A terrain's paint layers prepared to be read: channel order, each one's blend, settled by it.
 * Kept per terrain, so a query per point allocates nothing; what a read returns is overwritten by
 * the next.
 */
export const paintLayersFor = (terrain: ReliefLayer, infos: readonly LayerInfo[]): PaintLayers =>
  preparedFor(terrain, infos).layers

/**
 * The ground at a point as the engine's terrain decides it for a body or a ray
 * (`dominantLayer` in the engine): over the quad of the terrain's own `samples` the point is in,
 * the layer of most weight summed over the quad's four corners — each corner's weights settled and
 * stored as bytes —, at least four times its minimum weight; and that layer's weight at the point,
 * read as the drawing reads it, and its physical material (null when it names none). Null where no
 * layer is painted past its minimum.
 */
export function dominantLayer(
  terrain: ReliefLayer,
  paint: GroundPaint | null,
  infos: readonly LayerInfo[],
  samples: { width: number; height: number },
  x: number,
  z: number,
): { channel: GroundMaterialChannel; weight: number; physicalMaterial: string | null } | null {
  if (!containsXZ(terrain, x, z)) return null
  const { layers, least, physical, sums, corner } = preparedFor(terrain, infos)
  const { channels, offsets, blends } = layers
  if (channels.length === 0) return null
  const lastX = Math.max(1, samples.width - 1)
  const lastZ = Math.max(1, samples.height - 1)
  // The quad the point is in, as the engine's `quadAt` finds it on its grid, which is the
  // terrain's padded to whole components: clamped to that grid's last quad. Its corners past the
  // terrain's own samples repeat its edge, as the weights written there do.
  const grid = engineGrid(samples, terrain, terrain.grain)
  const i = Math.min(
    Math.floor(((x - terrain.origin.x) / terrain.size.x) * lastX),
    grid.samplesX - 2,
  )
  const j = Math.min(
    Math.floor(((z - terrain.origin.z) / terrain.size.z) * lastZ),
    grid.samplesZ - 2,
  )
  sums.fill(0)
  for (let corners = 0; corners < 4; corners++) {
    const fx = samplePixel(Math.min(i + (corners & 1), lastX), samples.width, paint?.width ?? 1)
    const fz = samplePixel(Math.min(j + (corners >> 1), lastZ), samples.height, paint?.height ?? 1)
    readSettled(paint, fx, fz, offsets, blends, corner)
    for (let layer = 0; layer < sums.length; layer++)
      sums[layer] = (sums[layer] ?? 0) + Math.round((corner[layer] ?? 0) * 255)
  }
  let best = -1
  let most = 0
  for (let layer = 0; layer < sums.length; layer++) {
    const sum = sums[layer] ?? 0
    if (sum > most && sum >= (least[layer] ?? 0)) {
      best = layer
      most = sum
    }
  }
  const channel = channels[best]
  if (!channel) return null
  // The point's own weights, read once, settled as the drawing settles them.
  const weight = settledWeightsAt(paint, terrain, layers, x, z)[best] ?? 0
  return { channel, weight, physicalMaterial: physical[best] || null }
}

/**
 * The reader of each terrain's combined heights, by its heightmap then by its id, for the edit
 * list, grain and extent it was last asked with: one per terrain (two may share a heightmap), so
 * the edit lists an undo history holds keep no decoded copy.
 */
const heightReaders = new WeakMap<
  HeightmapSamples,
  Map<
    string,
    { edits: readonly ReliefOverlay[]; grain: number; extent: ReliefExtent; read: ReliefRead }
  >
>()

/** World Y of `terrain` at (x, z) from its decoded `samples`, bilinear, through a kept reader. */
function heightOn(terrain: ReliefLayer, samples: HeightmapSamples, x: number, z: number): number {
  const { origin, size, elevation, edits, grain } = terrain
  const extent: ReliefExtent = { origin, size, elevation }
  let byTerrain = heightReaders.get(samples)
  if (!byTerrain) heightReaders.set(samples, (byTerrain = new Map()))
  let held = byTerrain.get(terrain.id)
  if (!held || held.edits !== edits || held.grain !== grain || !sameExtent(held.extent, extent)) {
    held = { edits, grain, extent, read: fastReliefReader(samples, grain, edits, extent) }
    byTerrain.set(terrain.id, held)
  }
  return bilinearHeight(held.read, samples, extent, x, z)
}

/** The topmost terrain at a point (`topmostTerrainAt`). */
export type TopTerrain = { terrain: ReliefLayer; height: number; samples: HeightmapSamples }

/** The slope of the ground `top` stands on at (x, z), read on that terrain alone: its height
 *  where it ends past the point. */
export function slopeOn({ terrain, height, samples }: TopTerrain, x: number, z: number) {
  const near = (atX: number, atZ: number) =>
    containsXZ(terrain, atX, atZ) ? heightOn(terrain, samples, atX, atZ) : height
  return slopeFrom(height, near(x + SLOPE_REACH, z), near(x, z + SLOPE_REACH))
}

/** The weights picture painted on `terrain`, if decoded in `files`; null for none. */
export const paintOf = (terrain: ReliefLayer, files: TerrainFiles): GroundPaint | null =>
  terrain.groundWeights ? (files.groundPaint(terrain.groundWeights.assetId) ?? null) : null

/**
 * The terrain at world (x, z) as the game stands on it: the topmost among `terrains` containing
 * the point (the first when they are as high), with its height there and its decoded samples; a
 * terrain whose heightmap is not decoded is skipped. One rule for `game.surfaceAt`, the
 * `terrain.surfaceAt` action and the foliage.
 */
export function topmostTerrainAt(
  terrains: readonly ReliefLayer[],
  files: TerrainFiles,
  x: number,
  z: number,
): TopTerrain | null {
  let top: TopTerrain | null = null
  for (const terrain of terrains) {
    if (!containsXZ(terrain, x, z)) continue
    const samples = files.heightmap(terrain.heightmap.assetId)
    if (!samples) continue
    const height = heightOn(terrain, samples, x, z)
    if (!top || height > top.height) top = { terrain, height, samples }
  }
  return top
}

/**
 * What `game.surfaceAt` and the `terrain.surfaceAt` action answer, one answer from the document:
 * the topmost terrain at world (x, z) among those overlapping there (the first when they are as
 * high), its height, and the layer that dominates there by the engine's own rule (`dominantLayer`),
 * its weight and its physical material; null off every terrain. The heightmaps and weights
 * pictures must be decoded in `files` first; a terrain whose heightmap is not is left out. The
 * document holds no hole, so every point of a terrain is ground.
 */
export function groundSurfaceAt(
  layers: readonly WorldLayer[],
  files: TerrainFiles,
  infos: readonly LayerInfo[],
  x: number,
  z: number,
): GroundSurface | null {
  const top = topmostTerrainAt(enabledTerrains(layers), files, x, z)
  if (!top) return null
  const { terrain, height, samples } = top
  const layer = dominantLayer(terrain, paintOf(terrain, files), infos, samples, x, z)
  return {
    terrain: terrain.name,
    height,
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
 * weight times its hardness, never below 0. The layers and their hardness are prepared once, the
 * reader allocates nothing per point.
 */
export function softnessReader(
  terrain: ReliefLayer,
  paint: GroundPaint | null,
  infos: readonly LayerInfo[],
): (x: number, z: number) => number {
  const layers = paintLayersFor(terrain, infos)
  // A mask is no ground: its weight is what names it reads, never a softness.
  const hardness = layers.channels.map(channel => {
    const info = layerInfoIn(infos, terrain.id, channel)
    return info.mask ? 0 : info.hardness
  })
  return (x, z) => {
    const weights = settledWeightsAt(paint, terrain, layers, x, z)
    let softness = 1
    for (let index = 0; index < hardness.length; index++)
      softness -= (weights[index] ?? 0) * (hardness[index] ?? 0)
    return Math.max(softness, 0)
  }
}
