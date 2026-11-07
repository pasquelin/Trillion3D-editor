import { mdiChevronDown, mdiChevronUp } from '@mdi/js'
import { cn } from '@/helpers/cn'
import { HINT_BOTTOM } from '@/helpers/tooltip'
import { PANEL_BAR } from './panelStyles'
import { RowChevron } from './RowChevron'
import { ROW_LINE, ROW_QUIET } from './styles'
import { TREE_PINNED } from './TreeViewRow'
import { UiIcon } from './UiIcon'

/**
 * Columns beside the names of a `Tree`, under a head that names them and orders by them: a file
 * manager's detail list. The head sits outside `Tree`'s scroller, so it stays put while the rows
 * scroll, and the two keep one geometry — the same insets, the chevron's column, and each
 * column's width, given here to both. Nested or flat alike: the name's column takes the room
 * left, its indentation included, so the other columns keep their place at the row's end.
 */
export type TreeColumn<K extends string = string> = {
  key: K
  label: string
  /** What pressing the title does, or what the column holds when it orders nothing. */
  hint: string
  /** Its width in rem at the reading size; none for the first, which takes the room left. */
  rem?: number
  /** Figures: on the end, so their digits line up, in tabular figures. */
  numeric?: boolean
  /** Cut from its start: a path, whose end is the part that tells two apart. */
  clip?: 'start'
  sortable?: boolean
}

/**
 * A list's columns as the head draws them (`head`) and each row its values (`cells`): the name's
 * first, which takes the room left and orders by name, then the others shown.
 */
export function withNameColumn<K extends string>(
  name: { label: string; hint: string },
  cells: TreeColumn<K>[],
): { head: TreeColumn<'name' | K>[]; cells: TreeColumn<K>[] } {
  const first: TreeColumn<'name' | K> = { key: 'name', ...name, sortable: true }
  return { head: [first, ...cells], cells }
}

/**
 * The box `Tree` goes in under a `TreeColumnHead`. A classic scrollbar (Windows, macOS with a
 * mouse) takes its width from the rows and not from the head, which would push every column out
 * of line: both keep that gutter, the head on itself, the rows on `Tree`'s scroller — this box's
 * one child. An overlay scrollbar keeps none, and neither does either of them then.
 */
export const TREE_COLUMNS_BODY = 'min-h-0 flex-1 *:[scrollbar-gutter:stable]'

/** The width follows the reading size, as the words in the column do. */
const widthOf = (rem = 0) => ({ width: `calc(${rem}rem * var(--sc-font-scale, 1))` })

const CELL = 'flex shrink-0 ps-3'
/** The first column, which starts where the row's glyph does: `Row`'s own inset. */
const FIRST = 'flex min-w-0 flex-1 px-1'

export type TreeColumnHeadProps<K extends string> = {
  columns: readonly TreeColumn<K>[]
  /** The key of the column the rows are ordered by; none while they keep an order of their own. */
  sorted: K | null
  descending: boolean
  /** A sortable column's title pressed. */
  onSort: (key: K) => void
  /**
   * The rows end on `Tree`'s `renderTrailing` slot: the head keeps its room, empty, so the titles
   * stay over their cells.
   */
  trailing?: boolean
}

export function TreeColumnHead<K extends string>({
  columns,
  sorted,
  descending,
  onSort,
  trailing = false,
}: TreeColumnHeadProps<K>) {
  return (
    <div
      className={cn(
        PANEL_BAR,
        'h-(--sc-control) shrink-0 [scrollbar-gutter:stable] overflow-hidden px-2',
      )}
    >
      {/* The row's own line, the leaf's empty chevron column included, so titles sit over cells. */}
      <div className={cn(ROW_LINE, 'min-w-0 flex-1')}>
        <RowChevron expandable={false} expanded={false} onToggle={() => undefined} />
        {columns.map((column, at) => (
          <ColumnTitle
            key={column.key}
            column={column}
            first={at === 0}
            active={column.key === sorted}
            descending={descending}
            onSort={onSort}
          />
        ))}
        {trailing && <span aria-hidden="true" className={TREE_PINNED} />}
      </div>
    </div>
  )
}

const TITLE = 'text-tiny flex min-w-0 items-center gap-1 self-stretch transition-colors'

/**
 * A column's title, the whole of its cell: a click beside a short word still orders by it, as in
 * a file manager's head.
 */
function ColumnTitle<K extends string>({
  column,
  first,
  active,
  descending,
  onSort,
}: {
  column: TreeColumn<K>
  first: boolean
  active: boolean
  descending: boolean
  onSort: (key: K) => void
}) {
  const cell = cn(TITLE, first ? FIRST : cn(CELL, column.numeric && 'justify-end'))
  const width = first ? undefined : widthOf(column.rem)
  if (!column.sortable)
    return (
      <span style={width} className={cn(cell, 'text-muted')} {...HINT_BOTTOM(column.hint)}>
        <span className="truncate">{column.label}</span>
      </span>
    )
  const arrow = active && <UiIcon path={descending ? mdiChevronDown : mdiChevronUp} size={12} />
  return (
    <button
      type="button"
      style={width}
      className={cn(
        cell,
        'cursor-pointer border-none bg-transparent',
        active ? 'text-text font-medium' : 'text-muted hover:text-text',
      )}
      {...HINT_BOTTOM(column.hint)}
      onClick={() => onSort(column.key)}
    >
      {/* The arrow on the inner side: a figure column's title ends where its figures end. */}
      {column.numeric && arrow}
      <span className="truncate">{column.label}</span>
      {!column.numeric && arrow}
    </button>
  )
}

/** One row's value for a column after the first, in the quiet ink a row lifts when picked. */
export function TreeColumnCell({ column, value }: { column: TreeColumn; value: string }) {
  return (
    <span
      data-column={column.key}
      style={widthOf(column.rem)}
      className={cn(CELL, ROW_QUIET, 'text-tiny', column.numeric && 'justify-end tabular-nums')}
    >
      {/* A value cut from its start — a path, an id — reads whole on hover: its start is gone. */}
      <span
        className={cn('min-w-0', column.clip === 'start' ? 'truncate-start' : 'truncate')}
        title={column.clip === 'start' ? value : undefined}
      >
        {value}
      </span>
    </span>
  )
}
