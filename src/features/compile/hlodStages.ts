import type { JsonValue } from '@/model/level'
import { withField } from '@shared/collections'
import { isPlainRecord } from '@shared/guards'
import { gridsOf, withGrids, type Options, type PartitionGrid } from './hlodModel'
import { gridRange } from './loadingDistances'

/**
 * The stages an object goes through from near to far, as the engine's default partition scheme
 * reads them (`hashSet`, docs/compiler/the-partitions-grids.md): the object itself out to its
 * grid's range, then HLOD level `i` out to its own range — the main grid's `hlodGrids[i]`, else
 * `2 << i` times the main grid's. Past the last level nothing is drawn, unless that layer is
 * always loaded.
 */

/** The main grid, the first: the one `hlodGrids` is read on. */
const mainGrid = (options: Options): PartitionGrid => gridsOf(options)[0] ?? {}

const levelGrids = (options: Options): JsonValue[] => {
  const held = mainGrid(options).hlodGrids
  return Array.isArray(held) ? held : []
}

/** How far the object itself is drawn, metres: the main grid's range. */
export const objectRange = (options: Options): number => gridRange(mainGrid(options))

/** The range level `level` sets for itself, metres; null when it follows the main grid's. */
export function levelOwnRange(options: Options, level: number): number | null {
  const own = levelGrids(options)[level]
  return isPlainRecord(own) && typeof own.loadingRange === 'number' ? own.loadingRange : null
}

/** How many times the main grid's range level `level` reaches by default (`2 << level`). */
export const levelFactor = (level: number): number => 2 << level

/** How far HLOD level `level` (from 0) is drawn, metres. */
export const levelRange = (options: Options, level: number): number =>
  levelOwnRange(options, level) ?? objectRange(options) * levelFactor(level)

/** `options` with the main grid changed by `change`, written out first if it was the default. */
function withMainGrid(options: Options, change: (grid: PartitionGrid) => PartitionGrid): Options {
  const [first = {}, ...rest] = gridsOf(options)
  const main = change(first)
  // The default grid alone, back to the engine's own settings, is no grid to write.
  const bare = rest.length === 0 && Object.keys(main).length === 0
  return withGrids(options, bare ? [] : [main, ...rest])
}

/** `options` with the object's own range; null gives it back to the engine's default. */
export const withObjectRange = (options: Options, range: number | null): Options =>
  withMainGrid(options, grid => withField(grid, 'loadingRange', range))

/** `options` with level `level`'s range; null gives it back to `2 << level` times the main's. */
export function withLevelRange(options: Options, level: number, range: number | null): Options {
  return withMainGrid(options, grid => {
    const held = Array.isArray(grid.hlodGrids) ? [...grid.hlodGrids] : []
    while (held.length <= level) held.push(null)
    const own = held[level]
    const entry = withField(isPlainRecord(own) ? own : {}, 'loadingRange', range)
    held[level] = Object.keys(entry).length ? entry : null
    while (held.length && held[held.length - 1] === null) held.pop()
    return withField(grid, 'hlodGrids', held.length ? held : null)
  })
}
