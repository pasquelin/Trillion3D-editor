import type { ReactNode } from 'react'
import { cn } from '@/helpers/cn'

/** The cell ADS's tables write by hand, written once: figures line up, in a fixed-width face. */
export function TableCell({
  numeric = false,
  children,
}: {
  numeric?: boolean
  children: ReactNode
}) {
  return <td className={cn('px-2 py-1.5', numeric && 'text-right font-mono')}>{children}</td>
}
