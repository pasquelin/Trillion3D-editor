import type {
  PackedReliefChunk,
  ReliefLayer,
  ReliefMask,
  ReliefSculpt,
  TerrainEditLayer,
} from '@/model/world'
import { patchTerrain, refuseLockedSculpt, terrainOf } from '@/model/worldEdits'
import { emptyGroundWeights, type GroundPaint } from '@/shared/domain/groundPaint'
import type { HeightmapSamples } from '@/shared/domain/heightmap'
import { texelStep } from '@/shared/domain/relief'
import { terrainEditLayer } from '@/shared/domain/world'
import { editLevel, requireLevel } from '@/stores/level'
import { dirname } from '@/vfs/types'
import { COMPONENT_SIZES } from '@/shared/domain/reliefMetrics'
import { componentRefusal, MOST_SAMPLES } from './landscapeComponents'
import { shiftRegion } from './region'
import { createDeltaStore } from './sculptField'
import { editorTerrainFiles, writeGroundWeights, writeHeightmap } from './terrainProject'

/**
 * The Components tool's operations, on the studio's terrain, which is one heightmap and edit
 * layers stored by component: components added and removed at its edges (one rectangle stays one
 * rectangle, so a component is added or removed along a whole side), and Change component size,
 * which resamples the relief and its edit layers to another component size or count, keeping its
 * extent. Each is one undo step; the files written before stay for the undo.
 */

/** Components added (positive) or removed (negative) on each side. */
export type TerrainEdges = { minusX: number; plusX: number; minusZ: number; plusZ: number }

const NO_EDGES: TerrainEdges = { minusX: 0, plusX: 0, minusZ: 0, plusZ: 0 }

/** The deltas of a packed sculpt (or painted mask), dense over the whole grid. */
function denseOf(sculpt: ReliefSculpt | undefined, samples: HeightmapSamples, grain: number) {
  const store = createDeltaStore(samples.width, samples.height, grain, sculpt)
  const values = new Float32Array(samples.width * samples.height)
  for (let sz = 0; sz < samples.height; sz++)
    for (let sx = 0; sx < samples.width; sx++) values[sz * samples.width + sx] = store.at(sx, sz)
  return values
}

/** A dense grid of deltas packed into the chunks of `grain`, empty chunks left out. */
function packedOf(
  values: Float32Array,
  width: number,
  height: number,
  grain: number,
): ReliefSculpt {
  const store = createDeltaStore(width, height, grain, undefined)
  for (let sz = 0; sz < height; sz++)
    for (let sx = 0; sx < width; sx++) {
      const value = values[sz * width + sx] ?? 0
      if (value !== 0) store.set(sx, sz, value)
    }
  return { chunks: store.take().filter(chunk => chunk.payload !== '') }
}

/** Every chunk moved by whole components, those that leave the grid dropped. */
function shifted(
  sculpt: ReliefSculpt | undefined,
  by: { columns: number; rows: number },
  size: { columns: number; rows: number },
): ReliefSculpt | undefined {
  if (!sculpt) return undefined
  const chunks: PackedReliefChunk[] = sculpt.chunks.flatMap(chunk => {
    const column = chunk.column + by.columns
    const row = chunk.row + by.rows
    const inside = column >= 0 && row >= 0 && column < size.columns && row < size.rows
    return inside ? [{ ...chunk, column, row }] : []
  })
  return { chunks }
}

/** An edit layer's sculpt and painted mask passed through `move`, the rest kept. */
function movedEdit(
  edit: TerrainEditLayer,
  move: (sculpt: ReliefSculpt | undefined) => ReliefSculpt | undefined,
): TerrainEditLayer {
  const sculpt = move(edit.sculpt)
  const mask: ReliefMask | undefined =
    edit.mask?.kind === 'painted'
      ? { kind: 'painted', weights: move(edit.mask.weights) ?? { chunks: [] } }
      : edit.mask
  return terrainEditLayer({
    ...edit,
    ...(sculpt ? { sculpt } : {}),
    ...(mask ? { mask } : {}),
  })
}

/** The ground weights laid over a new extent, the paint staying where it was in the world. */
function reframedPaint(
  paint: GroundPaint,
  before: Pick<ReliefLayer, 'origin' | 'size'>,
  after: Pick<ReliefLayer, 'origin' | 'size'>,
): GroundPaint {
  const out = emptyGroundWeights(paint.width, paint.height)
  for (let pz = 0; pz < out.height; pz++)
    for (let px = 0; px < out.width; px++) {
      const x = after.origin.x + (px / (out.width - 1)) * after.size.x
      const z = after.origin.z + (pz / (out.height - 1)) * after.size.z
      const ox = Math.round(((x - before.origin.x) / before.size.x) * (paint.width - 1))
      const oz = Math.round(((z - before.origin.z) / before.size.z) * (paint.height - 1))
      if (ox < 0 || oz < 0 || ox >= paint.width || oz >= paint.height) continue
      out.pixels.set(
        paint.pixels.subarray((oz * paint.width + ox) * 4, (oz * paint.width + ox) * 4 + 4),
        (pz * out.width + px) * 4,
      )
    }
  return out
}

/**
 * Adds or removes whole components along each side. New ground repeats the edge it grows from;
 * the edit layers and the ground paint stay where they were in the world.
 */
export async function growTerrain(terrainId: string, edges: Partial<TerrainEdges>) {
  const terrain = terrainOf(requireLevel(), terrainId)
  if (terrain.locked.sculpt || terrain.locked.placement)
    throw new Error(`Terrain ${terrain.name} is locked: unlock its sculpting and its placement`)
  const add = { ...NO_EDGES, ...edges }
  const grain = terrain.grain
  const samples = await editorTerrainFiles.loadHeightmap(terrain.heightmap.assetId)
  const refusal = componentRefusal(samples.width, grain) ?? componentRefusal(samples.height, grain)
  if (refusal) throw new Error(refusal)
  const width = samples.width + (add.minusX + add.plusX) * grain
  const height = samples.height + (add.minusZ + add.plusZ) * grain
  if (width < grain + 1 || height < grain + 1)
    throw new Error('A terrain keeps at least one component a side')
  if (width > MOST_SAMPLES || height > MOST_SAMPLES)
    throw new Error(`A terrain holds at most ${MOST_SAMPLES} samples a side`)
  const values = new Float32Array(width * height)
  for (let sz = 0; sz < height; sz++) {
    const from = Math.min(Math.max(sz - add.minusZ * grain, 0), samples.height - 1)
    for (let sx = 0; sx < width; sx++) {
      const fromX = Math.min(Math.max(sx - add.minusX * grain, 0), samples.width - 1)
      values[sz * width + sx] = samples.values[from * samples.width + fromX] ?? 0
    }
  }
  const step = texelStep(terrain.size, samples)
  const origin = {
    x: terrain.origin.x - add.minusX * grain * step.x,
    z: terrain.origin.z - add.minusZ * grain * step.z,
  }
  const size = { x: (width - 1) * step.x, z: (height - 1) * step.z }
  const by = { columns: add.minusX, rows: add.minusZ }
  const fits = { columns: (width - 1) / grain, rows: (height - 1) / grain }
  const edits = terrain.edits.map(edit => movedEdit(edit, sculpt => shifted(sculpt, by, fits)))
  const folder = dirname(terrain.heightmap.assetId)
  const heightmap = await writeHeightmap(folder, { width, height, values })
  const groundWeights = terrain.groundWeights
    ? {
        assetId: await writeGroundWeights(
          folder,
          reframedPaint(
            await editorTerrainFiles.loadGroundPaint(terrain.groundWeights.assetId),
            terrain,
            { origin, size },
          ),
        ),
      }
    : null
  // Before the edit: the view tints the new heightmap while the level changes, and a region still
  // at the old size would be dropped there.
  shiftRegion(terrainId, { x: add.minusX * grain, z: add.minusZ * grain }, samples, {
    width,
    height,
  })
  const next = editLevel(`terrain:${terrainId}:grow:${heightmap}`, level =>
    patchTerrain(level, terrainId, {
      heightmap: { assetId: heightmap },
      origin,
      size,
      edits,
      groundWeights,
    }),
  )
  return terrainOf(next, terrainId)
}

/**
 * Change component size, resampling: the relief, its edit layers and their painted masks
 * resampled to `components` of `grain` quads, the terrain's extent kept. With the
 * same samples a side, the edit layers are only cut anew into the new components.
 */
export async function resampleTerrain(
  terrainId: string,
  target: { grain?: number; components?: { x: number; z: number } },
) {
  const terrain = terrainOf(requireLevel(), terrainId)
  refuseLockedSculpt(terrain)
  const grain = target.grain ?? terrain.grain
  if (!COMPONENT_SIZES.includes(grain))
    throw new Error(`A component is ${COMPONENT_SIZES.join(', ')} quads a side`)
  const samples = await editorTerrainFiles.loadHeightmap(terrain.heightmap.assetId)
  const width = target.components ? target.components.x * grain + 1 : samples.width
  const height = target.components ? target.components.z * grain + 1 : samples.height
  const refusal = componentRefusal(width, grain) ?? componentRefusal(height, grain)
  if (refusal) throw new Error(refusal)
  if (width > MOST_SAMPLES || height > MOST_SAMPLES)
    throw new Error(`A terrain holds at most ${MOST_SAMPLES} samples a side`)
  const resample = (values: Float32Array) =>
    bilinear(values, samples.width, samples.height, width, height)
  const moved = (sculpt: ReliefSculpt | undefined) =>
    sculpt && packedOf(resample(denseOf(sculpt, samples, terrain.grain)), width, height, grain)
  const edits = terrain.edits.map(edit => movedEdit(edit, moved))
  const same = width === samples.width && height === samples.height
  const heightmap = same
    ? terrain.heightmap.assetId
    : await writeHeightmap(dirname(terrain.heightmap.assetId), {
        width,
        height,
        values: resample(samples.values),
      })
  const next = editLevel(`terrain:${terrainId}:resample:${heightmap}:${grain}`, level =>
    patchTerrain(level, terrainId, { heightmap: { assetId: heightmap }, grain, edits }),
  )
  return terrainOf(next, terrainId)
}

/** Bilinear, corners on corners: the relief keeps its extent and its shape. */
export function bilinear(
  from: Float32Array,
  w: number,
  h: number,
  width: number,
  height: number,
): Float32Array {
  if (w === width && h === height) return from
  const out = new Float32Array(width * height)
  const sx = (w - 1) / Math.max(width - 1, 1)
  const sz = (h - 1) / Math.max(height - 1, 1)
  for (let z = 0; z < height; z++) {
    const tz = z * sz
    const z0 = Math.min(Math.floor(tz), h - 1)
    const z1 = Math.min(z0 + 1, h - 1)
    const fz = tz - z0
    for (let x = 0; x < width; x++) {
      const tx = x * sx
      const x0 = Math.min(Math.floor(tx), w - 1)
      const x1 = Math.min(x0 + 1, w - 1)
      const fx = tx - x0
      const near = (from[z0 * w + x0] ?? 0) * (1 - fx) + (from[z0 * w + x1] ?? 0) * fx
      const far = (from[z1 * w + x0] ?? 0) * (1 - fx) + (from[z1 * w + x1] ?? 0) * fx
      out[z * width + x] = near * (1 - fz) + far * fz
    }
  }
  return out
}
