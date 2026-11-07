import type { ReactNode } from 'react'
import { DRAGGABLE } from '@/helpers/appRegion'

export type WindowTitleBarProps = {
  /** Already translated, as every design component takes its words. */
  title: string
  /** What sits at the right of the bar — a period picker, a filter. Dragged, so a control inside needs `CLICKABLE`. */
  actions?: ReactNode
}

/**
 * The top of every window: it names what the window is on, and it drags the window. Its inset at
 * the start is the room of the close button `ModalWindow` lays over it.
 *
 * Its height is `--sc-title-bar`, the height of that button's row.
 */
export function WindowTitleBar({ title, actions }: WindowTitleBarProps) {
  return (
    <header
      style={DRAGGABLE}
      className="text-body flex h-(--sc-title-bar) shrink-0 items-center ps-12 pe-6 font-medium"
    >
      {/* A heading rather than bare words: it is the only thing naming the window to a reader,
          and Tailwind's preflight leaves an `h1` at the size its container gives it. */}
      <h1>{title}</h1>
      {actions}
    </header>
  )
}
