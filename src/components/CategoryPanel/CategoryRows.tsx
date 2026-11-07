import type { ReactNode } from 'react'
import { PropertySectionHead } from '@/components/PropertySectionHead'

/**
 * One category of a list: its heading that folds, and its rows on `Collection`'s gauge: 12 px each
 * side (the scroller keeps 8 of them on its right for the scrollbar), and a 4 px step between rows.
 * Whatever lists tile rows under a heading draws them through here, so they all stand alike.
 */
export function CategoryRows({
  title,
  open,
  toggle,
  scId,
  role,
  children,
}: {
  title: string
  open: boolean
  toggle: () => void
  scId: string
  /** `listbox` for rows that are chosen, `list` for rows that are only read. */
  role: 'listbox' | 'list'
  children: ReactNode
}) {
  return (
    <section className="border-border border-b last:border-b-0">
      <PropertySectionHead title={title} open={open} toggle={toggle} scId={scId} />
      {open && (
        <div role={role} aria-label={title} className="flex flex-col gap-1 ps-3 pe-1 pb-2">
          {children}
        </div>
      )}
    </section>
  )
}
