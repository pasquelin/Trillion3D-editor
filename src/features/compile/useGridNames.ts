import { useMemo } from 'react'
import { gridNamesOf, type Options } from './hlodModel'

/**
 * The grids' names, one array while they stay: which grid an object loads on is read by name, so
 * what counts objects per grid is not redone at each step of a range or a cell size.
 */
export function useGridNames(options: Options): readonly string[] {
  const names = gridNamesOf(options)
  // Keyed on the names as JSON, whatever they hold: the array of the render they last changed in.
  const key = JSON.stringify(names)
  return useMemo(() => names, [key])
}
