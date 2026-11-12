import type { Terrain } from 'trillion3d'
import type { ReliefLayer } from '@/model/world'
import type { GroundPaint, PixelRect } from '@/shared/domain/groundPaint'
import type { HeightmapSamples } from '@/shared/domain/heightmap'
import type { ReliefExtent } from '@/shared/domain/relief'
import { clamp } from '@/shared/numeric'
import { groundWeightReader, type EngineGround } from './groundLayers'
import type { TerrainFiles } from './terrainFiles'
import type { SampleRect } from './terrainGeometry'
import { engineGrid, weightsOver, type EngineTerrainGrid } from './terrainGrid'

/**
 * The weights of a terrain's paint layers written into the engine's terrain
 * (`Terrain.writeWeights`) from the layer's weights picture: the rows that differ from the picture
 * they last followed, the live picture while a brush is painting. The engine takes each layer's
 * weights alone and rescales none (`writeLayerWeights`), so the settled weights of every layer are
 * written layer by layer.
 */

/**
 * The samples the engine's weights must be written over to follow `paint`, given the picture they
 * last followed (`before`, undefined before any write, null for none): every sample at first or
 * for a picture of another size; else the samples the pixels that changed reach — `pixels` when
 * the caller knows them (a brush's dabs), found by comparing the pictures when it does not —;
 * nothing where none did.
 */
export function changedWeightsRect(
  before: GroundPaint | null | undefined,
  paint: GroundPaint | null,
  samples: { width: number; height: number },
  pixels?: PixelRect,
): SampleRect | null {
  const whole = { minX: 0, maxX: samples.width - 1, minZ: 0, maxZ: samples.height - 1 }
  if (before === undefined) return whole
  if (before === paint) return null
  if (!before || !paint || before.width !== paint.width || before.height !== paint.height)
    return whole
  const moved = pixels ?? differingPixels(before, paint)
  if (!moved) return null
  // A pixel is read by the samples within one pixel of it (the filtering), one more each side for
  // the rounding; a picture of one pixel is read by all.
  const span = (low: number, high: number, count: number, side: number): [number, number] =>
    side <= 1
      ? [0, count - 1]
      : [
          clamp(Math.floor(((low - 1) / (side - 1)) * (count - 1)) - 1, 0, count - 1),
          clamp(Math.ceil(((high + 1) / (side - 1)) * (count - 1)) + 1, 0, count - 1),
        ]
  const [minX, maxX] = span(moved.minX, moved.maxX, samples.width, paint.width)
  const [minZ, maxZ] = span(moved.minZ, moved.maxZ, samples.height, paint.height)
  return { minX, maxX, minZ, maxZ }
}

/** The pixels where two pictures of one size differ, or null when they do not. */
function differingPixels(before: GroundPaint, paint: GroundPaint): PixelRect | null {
  let minX = Infinity
  let maxX = -Infinity
  let minZ = Infinity
  let maxZ = -Infinity
  for (let at = 0; at < paint.pixels.length; at += 4) {
    if (
      before.pixels[at] === paint.pixels[at] &&
      before.pixels[at + 1] === paint.pixels[at + 1] &&
      before.pixels[at + 2] === paint.pixels[at + 2] &&
      before.pixels[at + 3] === paint.pixels[at + 3]
    )
      continue
    const pixel = at / 4
    const x = pixel % paint.width
    const z = (pixel - x) / paint.width
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (z < minZ) minZ = z
    if (z > maxZ) maxZ = z
  }
  return minX > maxX ? null : { minX, maxX, minZ, maxZ }
}

/** What the weights read of a terrain's view (`terrainSurface.ts`). */
export type WeightsView = {
  /** The layer being drawn and what it was read from; null before the first apply. */
  applied: ReliefLayer | null
  held: { samples: HeightmapSamples; extent: ReliefExtent; grain: number } | null
  /** The engine layers asked for. */
  ground: EngineGround
  /** The picture the drawn weights follow (null: none, first layer alone); undefined before any. */
  weights: GroundPaint | null | undefined
  /** The weights file being read: the terrain keeps what it shows meanwhile. */
  weightsLoading: { path: string; until: Promise<void> } | null
  /** The weights file that could not be read: said once, not asked for again. */
  weightsFailed: string | null
  /**
   * The latest picture a brush painted on this terrain, drawn until the editor says no stroke is
   * left (`release`): the saves of the strokes before it land under it, and it holds their dabs.
   */
  live: GroundPaint | null
  /** The drawn terrain's grid, when one is drawn. */
  drawn: { grid: EngineTerrainGrid } | null
  /** Whether the view is still the terrain's (not let go): a late read lands nowhere else. */
  alive: boolean
  /** What a warning names it by. */
  name: string
}

type WeightsHost = {
  files: TerrainFiles
  onChange(): void
  warn(text: string): void
}

/** The drawn terrain the weights go into, with what they are written over. */
type WeightsTarget = {
  terrain: Terrain
  grid: EngineTerrainGrid
  layer: ReliefLayer
  samples: HeightmapSamples
}

/** The grid the engine's terrain takes `held` on. */
export const gridOf = (held: NonNullable<WeightsView['held']>): EngineTerrainGrid =>
  engineGrid(held.samples, held.extent, held.grain)

/** Region lists up to this many cells are kept for the next write: a dab's, not a terrain's. */
const KEPT_CELLS = 256 * 256

/**
 * `drawnFor` gives the terrain to write into on a grid (none while another is being made, a write
 * meanwhile would land in a terrain about to go).
 */
export function createTerrainWeights<V extends WeightsView>(
  host: WeightsHost,
  drawnFor: (view: V, grid: EngineTerrainGrid) => Terrain | null,
) {
  /** The region lists of the last small write, reused while their size holds. */
  let scratch: Float32Array[] = []
  const targetOf = (view: V, grid: EngineTerrainGrid): WeightsTarget | null => {
    const { applied: layer, held } = view
    if (!layer || !held || view.ground.layers.length === 0) return null
    const terrain = drawnFor(view, grid)
    return terrain ? { terrain, grid, layer, samples: held.samples } : null
  }

  /** `paint`'s weights written over the samples it moved (`pixels` if known): whether any were. */
  const write = (
    view: V,
    target: WeightsTarget,
    paint: GroundPaint | null,
    pixels?: PixelRect,
  ): boolean => {
    const { terrain, grid, samples } = target
    const rect = changedWeightsRect(view.weights, paint, samples, pixels)
    // The same pixels in another picture: followed all the same, so the next diff starts from it.
    view.weights = paint
    if (!rect) return false
    const { ground } = view
    const read = groundWeightReader(paint, samples, ground.reading)
    const { region, weights } = weightsOver(grid, rect, ground.layers.length, read, scratch)
    weights.forEach((list, index) => terrain.writeWeights(index, region, list))
    // A whole terrain's lists are let go: they would stay for good.
    scratch = region.width * region.depth <= KEPT_CELLS ? weights : []
    return true
  }

  /** The weights file `path` read, once, then written; only a failed read marks it unreadable. */
  const load = (view: V, layer: ReliefLayer, path: string) => {
    if (view.weightsLoading?.path === path || view.weightsFailed === path) return
    const until = host.files
      .loadGroundPaint(path)
      .then(
        () => {
          if (!view.alive) return
          syncSafely(view)
          host.onChange()
        },
        error => {
          view.weightsFailed = path
          host.warn(`terrain ${layer.name}: ${path} could not be read (${String(error)})`)
        },
      )
      .finally(() => {
        if (view.weightsLoading?.until === until) view.weightsLoading = null
      })
    view.weightsLoading = { path, until }
  }

  /**
   * The drawn terrain's weights written from the layer's weights picture — the live one while a
   * brush is painting —, the rows that differ from the picture they last followed: nothing for a
   * terrain with no paint layer. While the file is read the terrain keeps what it shows, the first
   * layer alone if it shows nothing yet; a file that cannot be read leaves it so, said once.
   */
  const sync = (view: V, grid: EngineTerrainGrid) => {
    const layer = view.applied
    if (!layer) return
    const path = layer.groundWeights?.assetId ?? null
    // A file that failed is forgotten once the layer moves on.
    if (view.weightsFailed !== path) view.weightsFailed = null
    const target = targetOf(view, grid)
    if (!target) return
    let paint: GroundPaint | null = null
    if (view.live) {
      paint = view.live
    } else if (path) {
      paint = host.files.groundPaint(path) ?? null
      if (!paint) {
        load(view, layer, path)
        if (view.weights !== undefined) return
      }
    }
    write(view, target, paint)
  }

  /** `sync` for a caller with nowhere to let an error go: it is said. */
  const syncSafely = (view: V) => {
    const { held } = view
    if (!held) return
    try {
      sync(view, gridOf(held))
    } catch (error) {
      host.warn(`terrain ${view.name}: weights not drawn (${String(error)})`)
    }
  }

  return {
    sync,
    syncSafely,
    /** Live ground weights, written by the paint brush before the stroke is saved. */
    paint(view: V, paint: GroundPaint, pixels?: PixelRect): boolean {
      if (!view.applied || !view.held || !view.drawn) return false
      view.live = paint
      const target = targetOf(view, view.drawn.grid)
      if (!target) return false
      const done = write(view, target, paint, pixels)
      if (done) host.onChange()
      return done
    },
    /**
     * No stroke is left on the terrain: draw the document. What was last drawn stays what the
     * diff starts from, so a document that holds the same picture writes nothing.
     */
    release(view: V): void {
      view.live = null
      syncSafely(view)
    },
  }
}
