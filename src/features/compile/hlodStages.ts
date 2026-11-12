import type { JsonValue } from '@/model/level'
import { withField } from '@shared/collections'
import { isPlainRecord } from '@shared/guards'
import {
  ENGINE_CHAIN,
  gridAt,
  heldGrids,
  isRecord,
  withGrids,
  type Options,
  type PartitionGrid,
} from './hlodModel'
import { gridRange, MAX_LOADING_RANGE } from './loadingDistances'

/**
 * The stages an object goes through from near to far, as the engine's default partition scheme
 * reads them (`hashSet`, docs/compiler/the-partitions-grids.md), by rank: stage 0 the object
 * itself out to its grid's range, then stage `level + 1`, HLOD level `level`, out to its own
 * range — the `hlodLayerGrids` entry naming its layer, its grid's `hlodGrids[level]`, the layer's
 * own `loadingRange`, else `2 << level` times its grid's: each grid has stage ends of its own
 * (`hlod/grids.rs`). The scene's stages are its main grid's, the first (rank 0);
 * an object held on another grid goes through that one's. Past the last level nothing is drawn,
 * unless that layer is always loaded.
 */

/** A layer of a chain as a stage reads it: its name — a layer file's path, the engine's `hlod0`… —
 *  and the range it names for itself (`loadingRange` of its file). */
type StageLayer = { name: string; loadingRange?: number | null }

/** The chain's layers by the stage each one is (`level + 1`): what a stage's range may come from
 *  besides its grid. Left out, a stage reads its grid alone. */
type StageLayers = ReadonlyMap<number, StageLayer>

/** A layer of a chain, read from its file: its path and its settings. */
type ChainLayer = { path: string; layer: Record<string, unknown> }

const rangeOf = (value: unknown): number | null =>
  isPlainRecord(value) && typeof value.loadingRange === 'number' ? value.loadingRange : null

/** The `hlodLayerGrids` entry of `grid` naming the layer `name`, with its rank; null if none. */
function layerGridEntry(
  grid: PartitionGrid,
  name: string,
): { at: number; entries: JsonValue[]; entry: PartitionGrid } | null {
  const entries: JsonValue[] = Array.isArray(grid.hlodLayerGrids) ? grid.hlodLayerGrids : []
  const at = entries.findIndex(
    one => isRecord(one) && Array.isArray(one.layers) && one.layers.includes(name),
  )
  const entry = entries[at]
  return isRecord(entry) ? { at, entries, entry } : null
}

/** The range a `hlodLayerGrids` entry of `grid` gives the layer `name`; null when none names it. */
const layerGridRange = (grid: PartitionGrid, name: string): number | null =>
  rangeOf(layerGridEntry(grid, name)?.entry)

/**
 * What level `level` of `grid` sets for itself: the range the project gives over the layer's
 * own — the engine's order (`the-partitions-grids.md`) puts the `hlodLayerGrids` entry naming the
 * layer first, then the grid's `hlodGrids[level]` — and the layer's own range, the file's. Each
 * null when none names one.
 */
function levelRanges(
  grid: PartitionGrid,
  level: number,
  layers?: StageLayers,
): { override: number | null; own: number | null } {
  const layer = layers?.get(level + 1)
  const held = grid.hlodGrids
  return {
    override:
      (layer ? layerGridRange(grid, layer.name) : null) ??
      rangeOf(Array.isArray(held) ? held[level] : undefined),
    own: typeof layer?.loadingRange === 'number' ? layer.loadingRange : null,
  }
}

/** The range level `level` of `grid` sets for itself: an override, else the layer's own range. */
function levelOwnRange(grid: PartitionGrid, level: number, layers?: StageLayers): number | null {
  const { override, own } = levelRanges(grid, level, layers)
  return override ?? own
}

/** How many times its grid's range level `level` reaches by default (`2 << level`). */
export const levelFactor = (level: number): number => 2 << level

/** How far a stage is drawn on the grid of rank `rank`, the main one by default, metres. */
export function stageEnd(options: Options, stage: number, rank = 0, layers?: StageLayers): number {
  const grid = gridAt(options, rank)
  const object = gridRange(grid)
  return stage === 0
    ? object
    : (levelOwnRange(grid, stage - 1, layers) ?? object * levelFactor(stage - 1))
}

/**
 * Whether a stage of the grid of rank `rank` is set by the project, which a reset takes away: not
 * where it only follows its layer's own range (a file's setting) or the engine's default.
 */
export const stageOwnEnd = (
  options: Options,
  stage: number,
  rank = 0,
  layers?: StageLayers,
): boolean =>
  stage === 0
    ? typeof gridAt(options, rank).loadingRange === 'number'
    : levelRanges(gridAt(options, rank), stage - 1, layers).override !== null

/**
 * The ends a stage may take keeping the scale in order — no stage ending nearer than the one
 * before — out to the farthest a distance loads (`MAX_LOADING_RANGE`). A level ends between its
 * neighbours' ends; the object's end moves every level following it by default, so each level with
 * an end of its own bounds it.
 */
export function stageBounds(
  options: Options,
  levels: number,
  stage: number,
  rank = 0,
  layers?: StageLayers,
): { min: number; max: number } {
  // An end already past the farthest — the engine's default for a far object — stays where it is:
  // a nudge of its field would pull it in.
  const far = Math.max(MAX_LOADING_RANGE, stageEnd(options, stage, rank, layers))
  // In whole metres, as the fields step: an end an agent wrote as 512.5 bounds from 513.
  const whole = (min: number, max: number) => ({
    min: Math.ceil(min),
    max: Math.max(Math.ceil(min), Math.floor(max)),
  })
  if (stage > 0)
    // Ends written out of order read as one value the field takes back into order once moved.
    return whole(
      Math.max(1, stageEnd(options, stage - 1, rank, layers)),
      stage < levels ? stageEnd(options, stage + 1, rank, layers) : far,
    )
  const grid = gridAt(options, rank)
  let min = 1
  let max = far
  // Each pair of neighbours stays in order: an own end against a default one, scaled by the object.
  for (let level = 0; level < levels; level++) {
    const own = levelOwnRange(grid, level, layers)
    if (own === null) continue
    const before =
      level === 0
        ? 1
        : levelOwnRange(grid, level - 1, layers) === null
          ? levelFactor(level - 1)
          : null
    if (before !== null) max = Math.min(max, own / before)
    const after = level + 1 < levels && levelOwnRange(grid, level + 1, layers) === null
    if (after) min = Math.max(min, own / levelFactor(level + 1))
  }
  return whole(min, max)
}

/** `options` with the grid of rank `rank` changed by `change`, the default grid written out first. */
function withGridAt(
  options: Options,
  rank: number,
  change: (grid: PartitionGrid) => PartitionGrid,
): Options {
  return withGrids(
    options,
    heldGrids(options).map((grid, at) => (at === rank ? change(grid) : grid)),
  )
}

/** `grid` with a level's own range; null gives it back to `2 << level` times the grid's. */
function withLevelGridRange(grid: PartitionGrid, level: number, range: number | null) {
  // An empty grid for a level in between, the compiler reading an object at each: one with no
  // setting follows its default.
  const held: PartitionGrid[] = Array.isArray(grid.hlodGrids)
    ? grid.hlodGrids.map(one => (isRecord(one) ? one : {}))
    : []
  while (held.length <= level) held.push({})
  held[level] = withField(held[level] ?? {}, 'loadingRange', range)
  while (held.length && Object.keys(held.at(-1) ?? {}).length === 0) held.pop()
  return withField(grid, 'hlodGrids', held.length ? held : null)
}

/**
 * `options` with a stage's end on the grid of rank `rank`. A level an `hlodLayerGrids` entry sets
 * is written there, the reader taking it before the level's own; else in `hlodGrids`, which the
 * layer file's own range yields to. Null gives it back to what the layer's file or the default
 * says: every override the reader honours for the stage is cleared, the entry's and the level's.
 */
export function withStageEnd(
  options: Options,
  stage: number,
  range: number | null,
  rank = 0,
  layers?: StageLayers,
): Options {
  if (stage === 0) return withGridAt(options, rank, grid => withField(grid, 'loadingRange', range))
  const layer = layers?.get(stage)
  return withGridAt(options, rank, grid => {
    const held = layer ? layerGridEntry(grid, layer.name) : null
    // A level an entry sets a range for is written there; a reset clears it and the level's own.
    if (!held || rangeOf(held.entry) === null) return withLevelGridRange(grid, stage - 1, range)
    const level = range === null ? withLevelGridRange(grid, stage - 1, null) : grid
    return withField(
      level,
      'hlodLayerGrids',
      held.entries.map((one, place) =>
        place === held.at ? withField(held.entry, 'loadingRange', range) : one,
      ),
    )
  })
}

/**
 * The stage each layer of a scene's chain stands for (`level + 1` for HLOD level `level`), and the
 * layers by their stage (`StageLayers`). Named by none (`own` null), the chain is the engine's,
 * read from no file; else each link counts what is read of it in `levels`, and a layer not listed
 * yet counts one past the one before it: stages only ever grow along a chain.
 */
export function stagesOf(
  own: string | null,
  chain: readonly ChainLayer[],
  levels: ReadonlyMap<string, number>,
): { stages: number[]; layers: Map<number, StageLayer> } {
  const stages: number[] = []
  const layers = new Map<number, StageLayer>()
  if (own === null)
    ENGINE_CHAIN.forEach((layer, level) => {
      stages.push(level + 1)
      layers.set(level + 1, {
        name: typeof layer.name === 'string' ? layer.name : '',
        loadingRange: rangeOf(layer),
      })
    })
  for (const link of chain) {
    const stage = Math.max(levels.get(link.path) ?? 0, stages.at(-1) ?? 0) + 1
    stages.push(stage)
    layers.set(stage, { name: link.path, loadingRange: rangeOf(link.layer) })
  }
  return { stages, layers }
}
