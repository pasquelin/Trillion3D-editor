import { mdiCheck } from '@mdi/js'
import type { ReactNode } from 'react'
import { cn } from '@/helpers/cn'
import { RTL_MIRRORED } from './panelStyles'
import { ROW_MEDIA_CONTROL } from './styles'
import { UiIcon } from './UiIcon'

/**
 * What a tick means, which is not the same question twice.
 *
 * `one-of` is a row among alternatives — a tool's mode, an account, the size of a shelf — and
 * ticking one unticks the rest. `on-off` is a row that answers for itself, like a layer's two
 * padlocks, where any number can be on at once.
 */
type MenuTick = 'one-of' | 'on-off'

const ROLE: Record<MenuTick, 'menuitemradio' | 'menuitemcheckbox'> = {
  'one-of': 'menuitemradio',
  'on-off': 'menuitemcheckbox',
}

export type MenuRowBase = {
  /** Already translated: the row draws what it is handed and looks nothing up. */
  label: string
  /**
   * Absent for a row whose meaning is entirely in its tick — a filter that is on or off. The
   * column is KEPT when it is, exactly as the tick's is: a menu mixing rows with and without a
   * glyph would step its labels in and out by fourteen pixels, and the first caller to leave one
   * out did precisely that.
   */
  icon?: string
  /**
   * The glyph's hue, for a row that stands for a kind of file — its `KIND_INK`, the colour the
   * Content Browser gives that kind. Under the pointer the glyph takes the row's ink, as the words
   * do: a hue on the solid accent would be lost.
   */
  ink?: string
  /** A glyph that points along the reading, an arrow: mirrored right to left, as its button. */
  mirrored?: boolean
  /**
   * The picture of what the row stands for — a project file in a list of them — in the box a row
   * keeps for one (`ROW_MEDIA_CONTROL`), at the row's own height. A row without one draws no box.
   */
  picture?: ReactNode
  /** The chord that runs the row, drawn at its right end. */
  shortcut?: string
  /** A figure the row reports there instead — an account's remaining credit. */
  note?: string
  disabled?: boolean
  /**
   * The row a searchable menu's arrows light while the keys stay in its search field — the one
   * Enter takes. Drawn as the pointer's row: the menu moves it under the pointer too, so one row
   * is ever lit.
   */
  lit?: boolean
  /**
   * Tooltip attributes from the host's factory, already resolved. Required, like `ToolButton`'s
   * own: it was optional over thirty-three rows, and thirty-two of them said nothing. A row
   * whose label is already on screen wants `HINT_*` — `TIP_*` would set an `aria-label` over a
   * visible name (WCAG 2.5.3).
   */
  tip: Record<string, string>
  onSelect: () => void
}

/**
 * A row either has no tick at all, or has one AND says what it means. There is no default: a
 * guess would be wrong for exactly one caller — the padlocks — and wrong in silence, since a
 * reader hears "radio button" and takes the other rows for alternatives it does not have.
 */
export type MenuRowChoice =
  { checked?: undefined; tick?: undefined } | { checked: boolean; tick: MenuTick }

export type MenuRowProps = MenuRowBase & MenuRowChoice

/**
 * One row of a flyout menu, wherever the flyout hangs from — the toolbar's mode groups, a panel
 * title bar's add button. Written once so a row keeps one height, one tick column and one
 * disabled look across all of them.
 *
 * The role follows the tick, and it has to: `aria-checked` is not allowed on a plain `menuitem`,
 * so a row that drew the tick and kept the role announced nothing at all — which is what every
 * menu of the studio did.
 *
 * No `tabIndex` here on purpose. A menu is one stop in the tab sequence and `useMenuKeys` drives
 * which row holds it; written here as well, React would put it back on every render.
 */
export function MenuRow({
  label,
  icon,
  ink,
  mirrored,
  picture,
  shortcut,
  note,
  disabled,
  lit,
  checked,
  tick,
  tip,
  onSelect,
}: MenuRowProps) {
  // In a searchable menu the lit row is the one fill: the pointer moves it, and a hover fill of
  // its own would light a second row whenever the arrows move away from under the pointer.
  const pointed = lit === undefined
  return (
    <button
      type="button"
      role={tick ? ROLE[tick] : 'menuitem'}
      {...(tick ? { 'aria-checked': checked } : {})}
      // Unavailable through `aria-disabled`, not `disabled`: a disabled button gets no pointer
      // event, so its tooltip, the one place that says why it is greyed, never showed.
      aria-disabled={disabled || undefined}
      {...tip}
      className={cn(
        // The tick marks what is armed; the accent marks what the pointer is on. Two
        // different questions, and colouring the armed row would answer neither.
        'group text-text flex cursor-pointer items-center',
        pointed && 'hover:bg-accent hover:text-accent-content',
        // `shrink-0` next to the height, not instead of it: a row is a flex item of a column
        // that stops at `max-h`, so a full menu squeezed every row to 16.5px of the gauge's 28.
        'h-(--sc-control) shrink-0 gap-2 rounded-(--radius-sc-md) border-none bg-transparent px-2',
        'text-tiny text-start transition-colors',
        'aria-disabled:cursor-not-allowed aria-disabled:opacity-40',
        'aria-disabled:hover:text-text aria-disabled:hover:bg-transparent',
        // The keyboard walks these rows without the pointer being anywhere near them, so the
        // focused row has to light up on its own — `hover:` alone left the walk invisible. A FILL
        // and not a ring: the studio draws none any more, and `index.css` says why.
        'focus-visible:bg-accent focus-visible:text-accent-content',
        lit && 'bg-accent text-accent-content',
      )}
      data-lit={lit}
      onClick={disabled ? undefined : onSelect}
    >
      {/* The tick keeps its column even when absent: rows whose labels shift left by a glyph
          are unreadable as a list. */}
      {/* `data-menu-*` say whether this row USES the column: a menu where no row does closes it
          (`editor.css`), so its words start right after what is drawn. */}
      <span data-menu-tick={tick ? 'yes' : 'no'} className="flex w-3.5 shrink-0 justify-center">
        {checked && <UiIcon path={mdiCheck} size={12} />}
      </span>
      <span data-menu-icon={icon ? 'yes' : 'no'} className="flex w-3.5 shrink-0 justify-center">
        {icon && (
          <UiIcon
            path={icon}
            size={14}
            className={cn(
              ink,
              mirrored && RTL_MIRRORED,
              // A row that cannot run takes no fill under the pointer, so its glyph keeps the hue.
              ink && !disabled && pointed && 'group-hover:text-accent-content',
              ink && !disabled && 'group-focus-visible:text-accent-content',
              ink && lit && 'text-accent-content',
            )}
          />
        )}
      </span>
      {picture !== undefined && (
        <span data-menu-picture className={ROW_MEDIA_CONTROL}>
          {picture}
        </span>
      )}
      <span className="flex-1 truncate">{label}</span>
      {/* `group-focus-within` beside the hover: the keyboard walks these rows without a pointer
          anywhere near them, and the shortcut was the one thing left at `muted` on the accent —
          1.33:1 there, 2.03 on a picked yellow. The row's own fill already follows both. */}
      {(shortcut ?? note) && (
        <span
          className={cn(
            'text-muted text-mini shrink-0 ps-3',
            pointed && 'group-hover:text-accent-content',
            'group-focus-within:text-accent-content',
            lit && 'text-accent-content',
          )}
        >
          {shortcut ?? note}
        </span>
      )}
    </button>
  )
}
