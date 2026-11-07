import { entriesByName, type FolderEntry } from '@shared/domain/folder'

/**
 * The columns a listing can be ordered by: its name, the word for its kind, its weight on disk,
 * when it last changed.
 */
export type SortColumn = 'name' | 'type' | 'size' | 'modified'

/**
 * The orders the browser offers: a column, read one way or the other (`Desc`). Folders come first
 * in every one — that is what a file browser IS, and an order that mixed them would be a list
 * rather than a tree.
 */
export type FolderSort =
  'name' | 'nameDesc' | 'type' | 'typeDesc' | 'size' | 'sizeDesc' | 'modified' | 'modifiedDesc'

/** Each column's two orders, the one its header gives first leading. */
export const FOLDER_SORTS: readonly FolderSort[] = [
  'name',
  'nameDesc',
  'type',
  'typeDesc',
  'sizeDesc',
  'size',
  'modifiedDesc',
  'modified',
]

const isFolderSort = (sort: string | null): sort is FolderSort =>
  FOLDER_SORTS.some(one => one === sort)

/** The order stored, or the name's when none (or one that no longer exists) is. */
export const folderSortOf = (sort: string | null): FolderSort =>
  isFolderSort(sort) ? sort : 'name'

/** The column an order reads and which way. */
export function sortedColumn(sort: string | null): { column: SortColumn; descending: boolean } {
  const held = folderSortOf(sort)
  const descending = held.endsWith('Desc')
  // `as`: every order is its column's name, with or without `Desc`.
  return { column: (descending ? held.slice(0, -4) : held) as SortColumn, descending }
}

/**
 * A column's header pressed: the same column turns round, another starts the way a reader looks it
 * up — names A to Z, the heaviest file first, the latest change first.
 */
export function headerSort(current: string | null, column: SortColumn): FolderSort {
  const shown = sortedColumn(current)
  const descending =
    shown.column === column ? !shown.descending : column === 'size' || column === 'modified'
  // `as`: the column and its `Desc` form are the eight values of `FolderSort`.
  return (descending ? `${column}Desc` : column) as FolderSort
}

type Sortable = FolderEntry & { size: number; modified: number }

/**
 * The rows in the order asked for. `kindOf` names an entry's kind as the Type column reads it,
 * which is what that order compares — once per entry, before sorting: it goes through i18n, and
 * a sort compares some n·log n pairs. Ties fall back to the name, A to Z.
 *
 * Sorted here even for `name`, which the disk answers in already — one listing at a time. That
 * is the catch: the whole-folder readers walk several folders AT ONCE, so what they hand back is
 * sorted within each level and interleaved between them, in whatever order the reads came home.
 * A view that trusted the disk drew the same project in a different order on every launch.
 *
 * Sorting the whole array is enough for a tree: it groups rows by parent and keeps the order it
 * was handed, so ordering the lot orders each parent's children.
 */
export function entriesSorted<T extends Sortable>(
  nodes: readonly T[],
  sort: string | null,
  language: string,
  kindOf: (node: T) => string = () => '',
): readonly T[] {
  const { column, descending } = sortedColumn(sort)
  const collator = new Intl.Collator(language)
  if (column === 'name') return [...nodes].sort(entriesByName(collator, descending))
  const byName = entriesByName(collator)
  const kinds = new Map(column === 'type' ? nodes.map(node => [node, kindOf(node)]) : [])
  const measure = (one: T, other: T): number => {
    if (column === 'size') return one.size - other.size
    if (column === 'modified') return one.modified - other.modified
    return collator.compare(kinds.get(one) ?? '', kinds.get(other) ?? '')
  }
  return [...nodes].sort((one, other) => {
    if (one.kind !== other.kind) return byName(one, other)
    const order = measure(one, other)
    return order === 0 ? byName(one, other) : descending ? -order : order
  })
}
