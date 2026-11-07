import type { HeightmapSamples } from '@/shared/domain/heightmap'
import { clamp } from '@/shared/numeric'
import {
  texelStep,
  worldY,
  type ReliefChunkLayout,
  type ReliefExtent,
  type ReliefRead,
} from '@/shared/domain/relief'

/**
 * One terrain chunk's vertex lists, written from the heightmap and its edits. Ported from AI
 * Desktop Studio's `reliefSurfaceGeometry.ts` over plain arrays: the engine geometry holds them
 * (`terrainSurface.ts`), and a stroke rewrites only the rectangle it moved, normals one sample
 * wider since a normal reads its neighbours.
 */

export type SampleRect = { minX: number; maxX: number; minZ: number; maxZ: number }

type ChunkLists = {
  position: Float32Array
  normal: Float32Array
  uv: Float32Array
  index: Uint16Array | Uint32Array
}

/**
 * `read` is the whole terrain's reader, shared by every chunk: one per chunk decoded each edit
 * layer's neighbouring chunks again for every chunk that read across its border.
 */
export function chunkLists(
  samples: HeightmapSamples,
  extent: ReliefExtent,
  layout: ReliefChunkLayout,
  read: ReliefRead,
): ChunkLists {
  const vertices = layout.width * layout.height
  const lists: ChunkLists = {
    position: new Float32Array(vertices * 3),
    normal: new Float32Array(vertices * 3),
    uv: new Float32Array(vertices * 2),
    index: chunkIndex(layout),
  }
  writePositions(lists.position, samples, extent, layout, read)
  writeNormals(lists.normal, lists.position, samples, extent, layout, read, wholeRect(layout))
  writeUv(lists.uv, layout, samples)
  return lists
}

/**
 * The samples whose world position lies within [minX, maxX] × [minZ, maxZ], `margin` samples more
 * on each side, cut to the terrain: what a dab, a ramp, a paste or a spline covers.
 */
export function sampleRect(
  grid: { samples: HeightmapSamples; extent: ReliefExtent; step: { x: number; z: number } },
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  margin = 0,
): SampleRect {
  const { samples, extent, step } = grid
  const lastX = samples.width - 1
  const lastZ = samples.height - 1
  return {
    minX: clamp(Math.floor((minX - extent.origin.x) / step.x) - margin, 0, lastX),
    maxX: clamp(Math.ceil((maxX - extent.origin.x) / step.x) + margin, 0, lastX),
    minZ: clamp(Math.floor((minZ - extent.origin.z) / step.z) - margin, 0, lastZ),
    maxZ: clamp(Math.ceil((maxZ - extent.origin.z) / step.z) + margin, 0, lastZ),
  }
}

/** Where sample (sx, sz) sits in an array laid row by row over `rect`. */
export const indexIn = (rect: SampleRect, sx: number, sz: number): number =>
  (sz - rect.minZ) * (rect.maxX - rect.minX + 1) + (sx - rect.minX)

function wholeRect(layout: ReliefChunkLayout): SampleRect {
  return { minX: 0, maxX: layout.width - 1, minZ: 0, maxZ: layout.height - 1 }
}

export function expandRect(
  rect: SampleRect,
  layout: ReliefChunkLayout,
  amount: number,
): SampleRect {
  return {
    minX: Math.max(0, rect.minX - amount),
    maxX: Math.min(layout.width - 1, rect.maxX + amount),
    minZ: Math.max(0, rect.minZ - amount),
    maxZ: Math.min(layout.height - 1, rect.maxZ + amount),
  }
}

/** The heights of `rect` (chunk-local samples), x and z left where they are. */
export function writeHeights(
  into: Float32Array,
  extent: ReliefExtent,
  layout: ReliefChunkLayout,
  read: ReliefRead,
  rect: SampleRect,
): void {
  for (let z = rect.minZ; z <= rect.maxZ; z++) {
    for (let x = rect.minX; x <= rect.maxX; x++) {
      const at = (z * layout.width + x) * 3 + 1
      into[at] = worldY(read(layout.sampleX + x, layout.sampleZ + z), extent.elevation)
    }
  }
}

/**
 * Central differences over the combined height, clamped at the map's border. The chunk's own
 * heights are the y its `positions` hold, written first; only the ring past its edge is read,
 * rounded to a float as its neighbour's vertices hold it, so both sides of a seam light alike.
 * Reading every height through `read` cost four combined reads a vertex.
 */
export function writeNormals(
  into: Float32Array,
  positions: Float32Array,
  samples: HeightmapSamples,
  extent: ReliefExtent,
  layout: ReliefChunkLayout,
  read: ReliefRead,
  rect: SampleRect,
): void {
  const step = texelStep(extent.size, samples)
  const { width, height } = layout
  const lastX = samples.width - 1
  const lastZ = samples.height - 1
  const yAt = (x: number, z: number): number =>
    x >= 0 && x < width && z >= 0 && z < height
      ? (positions[(z * width + x) * 3 + 1] ?? 0)
      : Math.fround(
          worldY(
            read(clamp(layout.sampleX + x, 0, lastX), clamp(layout.sampleZ + z, 0, lastZ)),
            extent.elevation,
          ),
        )
  for (let z = rect.minZ; z <= rect.maxZ; z++) {
    for (let x = rect.minX; x <= rect.maxX; x++) {
      const nx = (yAt(x - 1, z) - yAt(x + 1, z)) / (2 * step.x)
      const nz = (yAt(x, z - 1) - yAt(x, z + 1)) / (2 * step.z)
      const length = Math.hypot(nx, 1, nz) || 1
      const at = (z * width + x) * 3
      into[at] = nx / length
      into[at + 1] = 1 / length
      into[at + 2] = nz / length
    }
  }
}

/** `rect` grown to hold a sample, in place: a new one from none. */
export function grownTo(rect: SampleRect | null, x: number, z: number): SampleRect {
  if (!rect) return { minX: x, maxX: x, minZ: z, maxZ: z }
  if (x < rect.minX) rect.minX = x
  if (x > rect.maxX) rect.maxX = x
  if (z < rect.minZ) rect.minZ = z
  if (z > rect.maxZ) rect.maxZ = z
  return rect
}

/**
 * Where `before` and `after` disagree inside the chunk, or null when nothing moved; only inside
 * `within` when given, the samples that may have moved.
 */
export function changedRect(
  layout: ReliefChunkLayout,
  before: ReliefRead,
  after: ReliefRead,
  within: SampleRect = wholeRect(layout),
): SampleRect | null {
  let rect: SampleRect | null = null
  for (let z = within.minZ; z <= within.maxZ; z++) {
    for (let x = within.minX; x <= within.maxX; x++) {
      const sampleX = layout.sampleX + x
      const sampleZ = layout.sampleZ + z
      if (before(sampleX, sampleZ) !== after(sampleX, sampleZ)) rect = grownTo(rect, x, z)
    }
  }
  return rect
}

function writePositions(
  into: Float32Array,
  samples: HeightmapSamples,
  extent: ReliefExtent,
  layout: ReliefChunkLayout,
  read: ReliefRead,
): void {
  const step = texelStep(extent.size, samples)
  let cursor = 0
  for (let lz = 0; lz < layout.height; lz++) {
    for (let lx = 0; lx < layout.width; lx++) {
      const sx = layout.sampleX + lx
      const sz = layout.sampleZ + lz
      into[cursor] = extent.origin.x + sx * step.x
      into[cursor + 1] = worldY(read(sx, sz), extent.elevation)
      into[cursor + 2] = extent.origin.z + sz * step.z
      cursor += 3
    }
  }
}

function writeUv(into: Float32Array, layout: ReliefChunkLayout, samples: HeightmapSamples): void {
  const spanX = Math.max(1, samples.width - 1)
  const spanZ = Math.max(1, samples.height - 1)
  let cursor = 0
  for (let lz = 0; lz < layout.height; lz++) {
    for (let lx = 0; lx < layout.width; lx++) {
      into[cursor] = (layout.sampleX + lx) / spanX
      into[cursor + 1] = (layout.sampleZ + lz) / spanZ
      cursor += 2
    }
  }
}

/**
 * Every chunk of one size shares its index list, never written once made: a 1025² terrain built
 * 256 equal lists of 49 KB.
 */
const indexBySize = new Map<string, Uint16Array | Uint32Array>()

function chunkIndex(layout: ReliefChunkLayout): Uint16Array | Uint32Array {
  const key = `${layout.width}x${layout.height}`
  const held = indexBySize.get(key)
  if (held) return held
  const made = quadIndex(layout)
  indexBySize.set(key, made)
  return made
}

/** Two triangles per quad, wound so their faces look up (+Y). */
function quadIndex(layout: ReliefChunkLayout): Uint16Array | Uint32Array {
  const quadsX = Math.max(0, layout.width - 1)
  const quadsZ = Math.max(0, layout.height - 1)
  const count = quadsX * quadsZ * 6
  const indices =
    layout.width * layout.height > 0xffff ? new Uint32Array(count) : new Uint16Array(count)
  let cursor = 0
  for (let z = 0; z < quadsZ; z++) {
    for (let x = 0; x < quadsX; x++) {
      const i = z * layout.width + x
      indices[cursor] = i
      indices[cursor + 1] = i + layout.width
      indices[cursor + 2] = i + 1
      indices[cursor + 3] = i + 1
      indices[cursor + 4] = i + layout.width
      indices[cursor + 5] = i + layout.width + 1
      cursor += 6
    }
  }
  return indices
}
