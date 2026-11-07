import type { MouseEventHandler, ReactNode } from 'react'
import { rowSkin } from '@/components/styles'
import { cn } from '@/helpers/cn'

type TableRowProps = {
  children: ReactNode
  /** The row picked: worn as every list wears it (`rowSkin`). */
  selected?: boolean
  onClick?: MouseEventHandler<HTMLTableRowElement>
  onContextMenu?: MouseEventHandler<HTMLTableRowElement>
}

export function TableRow({ children, selected = false, onClick, onContextMenu }: TableRowProps) {
  return (
    <tr
      className={cn('border-base-300 border-b last:border-b-0', rowSkin(selected))}
      aria-current={selected || undefined}
      data-selected={selected || undefined}
      onClick={onClick}
      onContextMenu={onContextMenu}
    >
      {children}
    </tr>
  )
}
