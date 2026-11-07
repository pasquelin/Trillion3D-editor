import type { ReactNode } from 'react'
import { cn } from '@/helpers/cn'
import { HINT_LEFT } from '@/helpers/tooltip'
import { greyed } from './fieldDisabled'

type GreyedGroupProps = {
  /** What the group waits on, already worded; `null` for one that acts. */
  reason: string | null
  /** Which side the tooltip opens on; to the left by default. */
  hint?: (reason: string) => Record<string, string>
  /** The holder's layout while it is greyed; it takes no box of its own while it acts. */
  className?: string
  children: ReactNode
}

/**
 * A control that waits on something else: greyed as a field is (`greyed`), deaf, saying what to do
 * first. On what holds it, not on the control: some of the studio's own controls take neither a
 * state nor a tooltip. Inside, `inert` keeps every gesture away and passes the pointer to the
 * holder; the holder stays in the tab order and is named by the reason, so a keyboard and a screen
 * reader get it too. Always the same two boxes, so a control keeps its place, and an open menu, as
 * the wait moves.
 */
export function GreyedGroup({
  reason,
  hint = HINT_LEFT,
  className = 'flex min-w-0 items-center',
  children,
}: GreyedGroupProps) {
  const waiting = reason !== null
  const grey = greyed(waiting, waiting ? hint(reason) : undefined)
  return (
    <span
      role="group"
      {...grey}
      aria-label={reason ?? undefined}
      tabIndex={waiting ? 0 : undefined}
      className={waiting ? cn(className, grey.className) : 'contents'}
    >
      <span inert={waiting} className="contents">
        {children}
      </span>
    </span>
  )
}

/** The name of a greyed line, explaining as its control does: the row is one thing to point at. */
export function GreyedTitle({ reason, children }: { reason: string; children: ReactNode }) {
  return <span {...HINT_LEFT(reason)}>{children}</span>
}
