import type { ReactNode } from 'react'
import { START_LOOK } from './startPage'

export type FooterProps = {
  /**
   * The drawers and console line, ahead of the breadcrumb. The studio has none: its journal
   * is a flyout of the right end. Not inside `left`, whose clip would cut the controls' pull-back.
   */
  start?: ReactNode
  /** Breadcrumb: project, current document. */
  left?: ReactNode
  /** Counters and indicators — connection, jobs, memory. */
  right?: ReactNode
}

/**
 * Status line, at the foot of the window. It spans the full width, below the rails: what it
 * shows applies to the whole application, not to a single panel.
 *
 * The rail's inset, not the gutter — the two only coincide in comfort. No height of its own
 * either: a fixed one centred the line and gave its air away to whatever the density was not.
 */
export function Footer({ start, left, right }: FooterProps) {
  return (
    // No top gutter, unlike the studio's: the panel chassis already leaves one under its cards,
    // and a second one set the line two gutters below them and one above the window's edge.
    // Cut at the window's edge on a narrow screen (`overflow-x-clip`, which leaves the controls'
    // pull-back above and below it alone), rather than widening the page past the screen. The
    // classes are the served start page's own (`START_LOOK`): the one line gives way to the other.
    <footer className={START_LOOK.footer}>
      {start !== undefined && <span className={START_LOOK.footerStart}>{start}</span>}
      <span className="truncate">{left}</span>
      <span className="ml-auto flex shrink-0 items-center gap-3">{right}</span>
    </footer>
  )
}
