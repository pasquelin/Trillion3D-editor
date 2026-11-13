import { mdiChevronRight } from '@mdi/js'
import { Fragment, type ReactNode } from 'react'
import { cn } from '@/helpers/cn'
import type { HintFactory } from '@/helpers/tooltip'
import { UiIcon } from './UiIcon'

const CRUMB = cn(
  'text-mini cursor-pointer truncate border-none bg-transparent p-0 transition-colors',
  'underline-offset-2 hover:underline',
)

type CrumbsProps = {
  /** The way down, outermost first, the one shown last; each crumb its own id. */
  trail: readonly string[]
  /** What a crumb shows: its name, or a glyph and its name. */
  face: (crumb: string) => ReactNode
  onPick: (crumb: string) => void
  /** Already translated: `hint` explains a crumb above the one shown, `here` the one shown. */
  labels: { nav: string; hint: string; here: string }
  tip: HintFactory
  /**
   * The crumbs above the one shown truncate when the row runs short, rather than push what follows
   * the trail — a panel's tools on its title row. Absent, they keep their width.
   */
  shrinking?: boolean
  className?: string
}

/**
 * A way back up, for a view that shows one thing at a time — a folder, a sequence gone down into
 * from another: walking down a level would shut a door behind you.
 *
 * Every crumb is a way there, the one shown included: a search or a filter can hide it behind
 * what it found, and its crumb shows it whole again. Underlined under the pointer, as a link is:
 * muted words alone did not read as something to press.
 *
 * Not a factory: a crumb shows its own name (WCAG 2.5.3).
 */
export function Crumbs({ trail, face, onPick, labels, tip, shrinking, className }: CrumbsProps) {
  return (
    <nav
      aria-label={labels.nav}
      className={cn('flex min-w-0 items-center gap-2 px-2 py-1.5', className)}
    >
      {trail.map((crumb, index) => {
        const here = index === trail.length - 1
        return (
          <Fragment key={crumb}>
            {index > 0 && (
              <UiIcon path={mdiChevronRight} size={12} className="text-muted shrink-0" />
            )}
            <button
              type="button"
              aria-current={here ? 'location' : undefined}
              {...tip(here ? labels.here : labels.hint)}
              onClick={() => onPick(crumb)}
              className={cn(
                CRUMB,
                here ? 'text-text' : 'text-muted hover:text-text',
                !here && (shrinking ? 'min-w-0' : 'shrink-0'),
              )}
            >
              {face(crumb)}
            </button>
          </Fragment>
        )
      })}
    </nav>
  )
}
