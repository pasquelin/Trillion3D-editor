import type { TFunction } from 'i18next'
import { useCallback, type RefObject } from 'react'
import { withNameColumn, type TreeColumn } from '@/components/TreeColumns'
import { columnsThatFit, useColumnsThatFit } from '@/hooks/useColumnsThatFit'
import type { OutlinerView } from './outlinerView'

/** The level's own order, the Outliner's first: the one where a row drops between two others. */
export const LEVEL_ORDER = 'levelOrder'

/** The optional columns after the name (`OutlinerView.columns`), left to right. */
export type OutlinerColumn = keyof OutlinerView['columns']

const OUTLINER_COLUMNS: readonly OutlinerColumn[] = ['type', 'id']

/**
 * Each one's width in rem at the reading size: the head's cell and every row's. The identifier's
 * holds a whole generated one (`newId`, 16 characters).
 */
const COLUMN_REM: Record<OutlinerColumn, number> = { type: 7, id: 8 }

/**
 * The name's own room — its glyph, the row's insets, the eye pinned at its end and the step of
 * indentation every actor starts at: both columns fit the right column the Outliner opens at.
 */
const NAME_REM = 13.5

/**
 * The columns turned on that a tree `width` rem wide has room for: the identifier gives way
 * first, then the kind, the name never.
 */
export function shownOutlinerColumns(
  width: number,
  wanted: OutlinerView['columns'],
): OutlinerColumn[] {
  const on = OUTLINER_COLUMNS.filter(column => wanted[column])
  return columnsThatFit(width, NAME_REM, on, COLUMN_REM, OUTLINER_COLUMNS)
}

/** The columns turned on that the tree in `host` has room for, read again as it is resized. */
export function useOutlinerColumns(
  host: RefObject<HTMLElement | null>,
  wanted: OutlinerView['columns'],
): readonly OutlinerColumn[] {
  const fit = useCallback((width: number) => shownOutlinerColumns(width, wanted), [wanted])
  // Read with none on too: the reading must follow a column turned off, and one turned on must
  // not show for a frame at a width that lacks its room.
  return useColumnsThatFit(host, true, fit)
}

/**
 * The name's column and the others shown, as the head draws them (`head`) and each row its values
 * (`cells`). The name alone orders the tree, as the bar's sort does; the others say what they hold.
 */
export function outlinerColumns(shown: readonly OutlinerColumn[], t: TFunction) {
  const cells = shown.map((key): TreeColumn<OutlinerColumn> => ({
    key,
    label: key === 'type' ? t('outliner.columnType') : t('outliner.columnId'),
    hint: key === 'type' ? t('outliner.columnTypeHint') : t('outliner.columnIdHint'),
    rem: COLUMN_REM[key],
    // A generated identifier starts with the time it was made: its end tells two apart.
    clip: key === 'id' ? 'start' : undefined,
  }))
  return withNameColumn(
    { label: t('outliner.columnName'), hint: t('outliner.columnNameHint') },
    cells,
  )
}

/** The name's title pressed: A to Z, then Z to A, then the level's own order again. */
export function nameTitleSort(current: string | null): string {
  if (current === 'name') return 'nameDesc'
  return current === 'nameDesc' ? LEVEL_ORDER : 'name'
}
