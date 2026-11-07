import { useCallback } from 'react'
import { columnsIn, type Columns } from '@/components/virtual'
import { useWidthReading } from './useWidthReading'

/** Same values, same object: a resize that changes neither must not re-render the grid. */
const sameGrid = (held: Columns, next: Columns): boolean =>
  held.columns === next.columns && held.columnWidth === next.columnWidth

/**
 * How the cards divide the available width, measured before the first paint (`useWidthReading`).
 * A list-only collection (`enabled` false) never reads it.
 *
 * Answers `Columns`, which `Collection` used to redeclare as `Grid`: the same two fields under
 * another name, and a second JSDoc saying the same thing about `columnWidth`.
 */
export function useGrid(
  host: { current: HTMLElement | null },
  cardWidth: number,
  enabled: boolean,
  maxColumns?: number,
): Columns {
  const read = useCallback(
    (width: number) => columnsIn(width, cardWidth, maxColumns),
    [cardWidth, maxColumns],
  )
  return useWidthReading(
    host,
    enabled,
    () => ({ columns: 1, columnWidth: cardWidth }),
    read,
    sameGrid,
  )
}
