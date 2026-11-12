import type { TerrainRegion } from 'trillion3d'
import type { ReliefExtent, ReliefRead } from '@/shared/domain/relief'
import {
  chunkCountAlong,
  COMPONENT_SIZES,
  RELIEF_CHUNK_TEXELS,
  texelStep,
  worldY,
} from '@/shared/domain/reliefMetrics'
import type { SampleRect } from './terrainGeometry'

/**
 * A terrain of the level as the engine's terrain takes it (`engine.terrain.create`): components of
 * a grain it cuts by, a quad a sample apart, heights in metres. The engine's terrain is
 * `components · grain + 1` samples a side, one grain for both: a grain that divides the terrain's
 * own quads is taken; failing one, the samples past the terrain's repeat its edge, and their quads
 * are holes — neither drawn nor solid, but a component that holds a hole's contour keeps its
 * finest level, so they are the last resort. The engine's level of detail reads its own units, not
 * the node's scale: the quad is the shorter of the two steps, the other axis stretched over it.
 */

/** The engine's grains (`COMPONENT_SIZES`) in the order one is chosen: its default first. */
const GRAIN_CHOICE: readonly number[] = [64, 128, 32, 256, 16]

export type EngineTerrainGrid = {
  components: [number, number]
  grain: number
  /** Metres between two samples along the shorter step. */
  quad: number
  /** Each axis's step over `quad`: the terrain's scale, 1 for square samples. */
  scaleX: number
  scaleZ: number
  /** Samples the engine holds along x and z: `components · grain + 1`. */
  samplesX: number
  samplesZ: number
  /** The terrain's own samples along x and z; past them, the padding. */
  ownX: number
  ownZ: number
}

export function engineGrid(
  samples: { width: number; height: number },
  extent: Pick<ReliefExtent, 'size'>,
  grain: number,
): EngineTerrainGrid {
  const cut = grainFor(samples.width - 1, samples.height - 1, grain)
  const componentsX = chunkCountAlong(samples.width, cut)
  const componentsZ = chunkCountAlong(samples.height, cut)
  const step = texelStep(extent.size, samples)
  const quad = Math.min(step.x, step.z)
  return {
    components: [componentsX, componentsZ],
    grain: cut,
    quad,
    scaleX: quad > 0 ? step.x / quad : 1,
    scaleZ: quad > 0 ? step.z / quad : 1,
    samplesX: componentsX * cut + 1,
    samplesZ: componentsZ * cut + 1,
    ownX: samples.width,
    ownZ: samples.height,
  }
}

/**
 * The terrain's own grain when the engine takes it and it divides both sides, else the first of
 * the engine's that does; failing one, its own or the engine's default, padded: a smaller grain
 * would pad less but cut many more components — draws, levels of detail and, in a game, bodies.
 */
function grainFor(quadsX: number, quadsZ: number, own: number): number {
  const fits = (cut: number) => quadsX % cut === 0 && quadsZ % cut === 0
  const taken = COMPONENT_SIZES.includes(own)
  if (taken && fits(own)) return own
  return GRAIN_CHOICE.find(fits) ?? (taken ? own : RELIEF_CHUNK_TEXELS)
}

/** Heights in metres over an engine region, row by row along x, and the lowest and highest. */
type RegionHeights = {
  region: TerrainRegion
  heights: Float32Array
  range: { min: number; max: number }
}

/**
 * The engine's samples of `rect` (the editor's samples) and their heights in metres: a rect on the
 * terrain's last row or column runs on over the padding, which repeats it, so the edge's normals
 * read their true neighbours.
 */
export function heightsOver(
  grid: EngineTerrainGrid,
  rect: SampleRect,
  read: ReliefRead,
  elevation: ReliefExtent['elevation'],
): RegionHeights {
  const maxX = rect.maxX >= grid.ownX - 1 ? grid.samplesX - 1 : rect.maxX
  const maxZ = rect.maxZ >= grid.ownZ - 1 ? grid.samplesZ - 1 : rect.maxZ
  const width = maxX - rect.minX + 1
  const depth = maxZ - rect.minZ + 1
  const heights = new Float32Array(width * depth)
  let min = Infinity
  let max = -Infinity
  for (let z = 0; z < depth; z++) {
    const sz = Math.min(rect.minZ + z, grid.ownZ - 1)
    for (let x = 0; x < width; x++) {
      const sx = Math.min(rect.minX + x, grid.ownX - 1)
      const height = worldY(read(sx, sz), elevation)
      heights[z * width + x] = height
      if (height < min) min = height
      if (height > max) max = height
    }
  }
  // A rect holds one sample at least: `min` and `max` are heights.
  return { region: { x: rect.minX, z: rect.minZ, width, depth }, heights, range: { min, max } }
}

/**
 * The quads past the terrain's own, as holes: a strip past its last column, one past its last
 * row; none for a terrain whose samples fit the grain.
 */
export function paddingHoles(
  grid: EngineTerrainGrid,
): readonly { region: TerrainRegion; holes: Uint8Array }[] {
  const quadsX = grid.samplesX - 1
  const quadsZ = grid.samplesZ - 1
  const ownQuadsX = grid.ownX - 1
  const ownQuadsZ = grid.ownZ - 1
  const strips: TerrainRegion[] = []
  if (quadsX > ownQuadsX)
    strips.push({ x: ownQuadsX, z: 0, width: quadsX - ownQuadsX, depth: quadsZ })
  if (quadsZ > ownQuadsZ)
    strips.push({ x: 0, z: ownQuadsZ, width: ownQuadsX, depth: quadsZ - ownQuadsZ })
  // A terrain one sample wide has no quad of its own: no strip along it.
  return strips
    .filter(region => region.width > 0 && region.depth > 0)
    .map(region => ({ region, holes: new Uint8Array(region.width * region.depth).fill(1) }))
}
