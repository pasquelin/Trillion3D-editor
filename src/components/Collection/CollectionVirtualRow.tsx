import type { VirtualItem, Virtualizer } from '@tanstack/react-virtual'
import { cn } from '@/helpers/cn'
import { GAP } from '../virtual'
import { CollectionVirtualCell, type CollectionVirtualCellProps } from './CollectionVirtualCell'

/** A cell's props, less what the row works out for each of its items. */
type CollectionVirtualRowProps<T extends { id: string }> = Omit<
  CollectionVirtualCellProps<T>,
  'item' | 'index' | 'total'
> & {
  row: VirtualItem
  items: readonly T[]
  columns: number
  virtualizer: Virtualizer<HTMLDivElement, Element>
}

export function CollectionVirtualRow<T extends { id: string }>(
  props: CollectionVirtualRowProps<T>,
) {
  const { row, items, columns, rowPixels, openable, grid, virtualizer } = props
  const slice = items.slice(row.index * columns, (row.index + 1) * columns)
  return (
    <div
      role="presentation"
      data-index={row.index}
      ref={openable ? virtualizer.measureElement : undefined}
      style={{
        transform: `translateY(${row.start}px)`,
        ['--sc-row-height' as string]: `${rowPixels}px`,
        ...(openable ? {} : { height: row.size }),
        ...(grid
          ? { gap: GAP, gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }
          : { paddingBottom: 4 }),
      }}
      className={cn(
        'absolute inset-x-0 top-0 box-border',
        grid ? 'grid items-start' : openable ? 'flex flex-col' : 'flex',
      )}
    >
      {slice.map((item, column) => (
        <CollectionVirtualCell
          key={item.id}
          {...props}
          item={item}
          index={row.index * columns + column}
          total={items.length}
        />
      ))}
    </div>
  )
}
