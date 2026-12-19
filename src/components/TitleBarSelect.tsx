import { mdiChevronDown } from '@mdi/js'
import type { ReactNode } from 'react'
import { cn } from '@/helpers/cn'
import { TIP_BOTTOM, withoutTip } from '@/helpers/tooltip'
import { useHoverFlyout } from '@/hooks/useHoverFlyout'
import { Flyout } from './Flyout'
import { TITLE_BAR_TRIGGER } from './styles'
import { UiIcon } from './UiIcon'

export type TitleBarSelectProps = {
  /** Drawn before the label — a folder glyph, a connection dot. Decorative: `name` carries it. */
  leading: ReactNode
  /**
   * What the eye reads: the project that is open, the account in use, or a line of cells — the
   * engine's readout, whose cells hold their own widths (`FIGURE_CELL`). Truncated, never wrapped.
   */
  label: ReactNode
  /** The accessible name. `MenuRow` handles its own; this is the closed button's. */
  name: string
  /** The sentence the tooltip explains it with, since the label alone says nothing about acting. */
  hint: string
  /** How many rows the menu holds. One or none makes the button act instead of opening. */
  rowCount: number
  /** Drawn inside the flyout. `close` lets a row dismiss the menu it was chosen from. */
  rows: (close: () => void) => ReactNode
  /**
   * What the button does when there is no menu to open — the one thing left to do anyway.
   * Absent for a caller whose `rowCount` can never fall to one: the branch is then unreachable,
   * and a handler nothing can call is a line no test can cover.
   */
  onAct?: () => void
  /** Run when the menu appears, for a caller whose rows report something read over the network. */
  onOpen?: () => void
  /**
   * The label's ceiling. It is per caller: a project name is longer than an account's. Absent for
   * a label of cells, which hold their own widths and must not be cut.
   */
  width?: string
  /**
   * Why it cannot be used now, said in its tooltip: the button greyed (`aria-disabled`, so the
   * tooltip still shows), opening nothing. Absent, it works.
   */
  unavailable?: string
}

/**
 * The right end of the title bar: what the studio is pointed at, and the menu that repoints it.
 *
 * Written once for the two that live there. They were the same forty lines twice — the anchoring,
 * the grace period, the `aria-haspopup`/`aria-expanded` pair and the `truncate` under a ceiling —
 * which is the drift `MenuButton` was written to stop for the panel headers. This is that
 * component's other host: `ToolButton` is square by gauge and its bare hosts wear `BUTTON_BASE`, and this end
 * of the bar wears `TITLE_BAR_GHOST` over a draggable chrome.
 */
export function TitleBarSelect({
  leading,
  label,
  name,
  hint,
  rowCount,
  rows,
  onAct,
  onOpen,
  width,
  unavailable,
}: TitleBarSelectProps) {
  // No menu to open while it is unavailable: neither a click nor the pointer resting on it opens one.
  const flyout = useHoverFlyout(unavailable === undefined ? rowCount : 0, { onShow: onOpen })
  const tip = TIP_BOTTOM(name, false, unavailable ?? hint)

  return (
    <div {...flyout.wrapProps} className="contents">
      <button
        type="button"
        // The tip hangs below, where the menu does: shown together, one covers the other, as
        // `MenuButton` knows. The name stays — it is not the tooltip's to lose.
        {...(flyout.showing ? withoutTip(tip) : tip)}
        // The anchor, the ARIA pair and the `Alt+ArrowDown` chord, all from the hook. This site
        // declared the first two by hand and had never had the third: on the title bar's own
        // selectors, the gesture that opens every other menu of the studio did nothing.
        {...flyout.triggerProps}
        aria-disabled={unavailable !== undefined || undefined}
        onClick={unavailable !== undefined ? undefined : flyout.hasFlyout ? flyout.open : onAct}
        className={cn(
          TITLE_BAR_TRIGGER,
          // Shrinks with a narrow window, its label cut short, rather than running over its neighbours.
          'min-w-0 aria-disabled:cursor-not-allowed aria-disabled:opacity-40 aria-disabled:hover:bg-transparent',
          width,
        )}
      >
        {leading}
        <span className="truncate">{label}</span>
        <UiIcon path={mdiChevronDown} size={12} />
      </button>

      {flyout.showing && (
        <Flyout anchor={flyout.anchor} placement="below" role="menu" {...flyout.flyoutProps}>
          {rows(flyout.close)}
        </Flyout>
      )}
    </div>
  )
}
