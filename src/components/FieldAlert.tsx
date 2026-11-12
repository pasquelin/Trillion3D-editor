import type { ReactNode } from 'react'
import { cn } from '@/helpers/cn'
import { TONE_TEXT } from './panelStyles'

/**
 * What went wrong with a field or a row of a panel — a value it refuses, a job that failed —, said
 * under it in the panels' danger tone (a window says it with `WindowFailure`), and at once to a
 * screen reader; `id` lets the field it speaks of point to it (`aria-describedby`).
 */
export function FieldAlert({ children, id }: { children: ReactNode; id?: string }) {
  return (
    <span id={id} role="alert" className={cn(TONE_TEXT.danger, 'text-tiny')}>
      {children}
    </span>
  )
}
