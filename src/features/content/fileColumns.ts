import type { TFunction } from 'i18next'
import { useCallback, type RefObject } from 'react'
import { withNameColumn, type TreeColumn } from '@/components/TreeColumns'
import { columnsThatFit, useColumnsThatFit } from '@/hooks/useColumnsThatFit'

/** The list's columns after the name, left to right. */
export type FileColumn = 'folder' | 'type' | 'size' | 'modified'

/** Each one's width in rem at the reading size: the head's cell and every row's. */
const COLUMN_REM: Record<FileColumn, number> = {
  folder: 10,
  type: 7.5,
  size: 5.5,
  modified: 7,
}

/** Left to right, after the name. */
export const FILE_COLUMNS: readonly FileColumn[] = ['folder', 'type', 'size', 'modified']

/**
 * What the list keeps longest as it narrows, and gives up last: the size, then the type, then
 * where a found file sits, then the date — so the date goes first.
 */
const KEPT_LONGEST: readonly FileColumn[] = ['size', 'type', 'folder', 'modified']

/** The name's own room, its glyph and the row's insets: the name never shrinks below it. */
const NAME_REM = 12

/**
 * The columns a list `width` rem wide shows: as many as leave the name its room, in the order
 * they give way. The folder only while the files come from several folders (`scattered`).
 */
export function shownColumns(width: number, scattered: boolean): FileColumn[] {
  const wanted = scattered ? KEPT_LONGEST : KEPT_LONGEST.filter(column => column !== 'folder')
  return columnsThatFit(width, NAME_REM, wanted, COLUMN_REM, FILE_COLUMNS)
}

/** The columns the list in `host` has room for, read again as it is resized. */
export function useShownColumns(
  host: RefObject<HTMLElement | null>,
  scattered: boolean,
  enabled: boolean,
): readonly FileColumn[] {
  const fit = useCallback((width: number) => shownColumns(width, scattered), [scattered])
  return useColumnsThatFit(host, enabled, fit)
}

/**
 * The name's column and the others shown, as the head draws them (`head`) and each row its
 * values (`cells`). Every one orders the list but the folder, which only says where a file sits.
 */
export function treeColumns(shown: readonly FileColumn[], t: TFunction) {
  const cells = shown.map((key): TreeColumn<FileColumn> => ({
    key,
    label: t(`content.columns.${key}`),
    hint: t(`content.columns.${key}Hint`),
    rem: COLUMN_REM[key],
    numeric: key === 'size',
    clip: key === 'folder' ? 'start' : undefined,
    sortable: key !== 'folder',
  }))
  return withNameColumn(
    { label: t('content.columns.name'), hint: t('content.columns.nameHint') },
    cells,
  )
}
