import { withField } from '@shared/collections'
import {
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
 * range — its grid's `hlodGrids[level]`, else `2 << level` times its grid's: each grid has stage
 * ends of its own (`hlod/grids.rs`). The scene's stages are its main grid's, the first (rank 0);
 * an object held on another grid goes through that one's. Past the last level nothing is drawn,
 * unless that layer is always loaded.
 */

/** The range level `level` of `grid` sets for itself, metres; null when it follows the grid's. */
function levelOwnRange(grid: PartitionGrid, level: number): number | null {
  const held = grid.hlodGrids
  const own = Array.isArray(held) ? held[level] : undefined
  return isRecord(own) && typeof own.loadingRange === 'number' ? own.loadingRange : null
}

/** How many times its grid's range level `level` reaches by default (`2 << level`). */
export const levelFactor = (level: number): number => 2 << level

/** How far a stage is drawn on the grid of rank `rank`, the main one by default, metres. */
export function stageEnd(options: Options, stage: number, rank = 0): number {
  const grid = gridAt(options, rank)
  const object = gridRange(grid)
  return stage === 0 ? object : (levelOwnRange(grid, stage - 1) ?? object * levelFactor(stage - 1))
}

/** Whether a stage of the grid of rank `rank` sets its own end, rather than the engine's default. */
export const stageOwnEnd = (options: Options, stage: number, rank = 0): boolean =>
  stage === 0
    ? typeof gridAt(options, rank).loadingRange === 'number'
    : levelOwnRange(gridAt(options, rank), stage - 1) !== null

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
): { min: number; max: number } {
  // An end already past the farthest — the engine's default for a far object — stays where it is:
  // a nudge of its field would pull it in.
  const far = Math.max(MAX_LOADING_RANGE, stageEnd(options, stage, rank))
  // In whole metres, as the fields step: an end an agent wrote as 512.5 bounds from 513.
  const whole = (min: number, max: number) => ({
    min: Math.ceil(min),
    max: Math.max(Math.ceil(min), Math.floor(max)),
  })
  if (stage > 0)
    // Ends written out of order read as one value the field takes back into order once moved.
    return whole(
      Math.max(1, stageEnd(options, stage - 1, rank)),
      stage < levels ? stageEnd(options, stage + 1, rank) : far,
    )
  const grid = gridAt(options, rank)
  let min = 1
  let max = far
  // Each pair of neighbours stays in order: an own end against a default one, scaled by the object.
  for (let level = 0; level < levels; level++) {
    const own = levelOwnRange(grid, level)
    if (own === null) continue
    const before =
      level === 0 ? 1 : levelOwnRange(grid, level - 1) === null ? levelFactor(level - 1) : null
    if (before !== null) max = Math.min(max, own / before)
    const after = level + 1 < levels && levelOwnRange(grid, level + 1) === null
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

/** `options` with a level's own range; null gives it back to `2 << level` times its grid's. */
function withLevelRange(
  options: Options,
  level: number,
  range: number | null,
  rank: number,
): Options {
  return withGridAt(options, rank, grid => {
    // An empty grid for a level in between, the compiler reading an object at each: one with no
    // setting follows its default.
    const held: PartitionGrid[] = Array.isArray(grid.hlodGrids)
      ? grid.hlodGrids.map(one => (isRecord(one) ? one : {}))
      : []
    while (held.length <= level) held.push({})
    held[level] = withField(held[level] ?? {}, 'loadingRange', range)
    while (held.length && Object.keys(held.at(-1) ?? {}).length === 0) held.pop()
    return withField(grid, 'hlodGrids', held.length ? held : null)
  })
}

/** `options` with a stage's end on the grid of rank `rank`; null gives it back to the default. */
export const withStageEnd = (
  options: Options,
  stage: number,
  range: number | null,
  rank = 0,
): Options =>
  stage === 0
    ? withGridAt(options, rank, grid => withField(grid, 'loadingRange', range))
    : withLevelRange(options, stage - 1, range, rank)
