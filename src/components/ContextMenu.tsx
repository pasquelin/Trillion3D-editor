import { useCallback, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { cn } from '@/helpers/cn'
import { markScrolling, SCROLL_ROOM } from '@/helpers/scrollRoom'
import type { ContextMenuAt } from '@/hooks/useContextMenu'
import { useDismiss } from '@/hooks/useDismiss'
import { useMenuKeys } from '@/hooks/useMenuKeys'
import { clamped, fitted } from './flyoutStack'
import { MENU_FLOATING } from './styles'

export type ContextMenuProps = {
  /** Where the pointer was — `useContextMenu` is what produces it. */
  at: ContextMenuAt
  onClose: () => void
  children: ReactNode
}

/**
 * A menu at the pointer, rather than hung from a control.
 *
 * `Flyout` anchors to an element and cannot serve this: a right-click has coordinates and no
 * anchor. Everything else is shared — the rows are `MenuRow`, the surface is the same token, and
 * it portals to the document root for the same reason (a menu drawn inside a panel is clipped by
 * the panel's own overflow).
 *
 * **The portal does not detach it from what raised it.** React bubbles synthetic events through
 * the React tree, not the DOM one, so every press here still reaches the element the menu was
 * opened over — which in a `Collection` is a cell that opens a project on a single click. The
 * menu therefore stops its own presses: it is a surface of its own, and nothing chosen in it is
 * also a press on what lies underneath.
 */
export function ContextMenu({ at, onClose, children }: ContextMenuProps) {
  const menu = useRef<HTMLDivElement | null>(null)

  // A press inside is a row being chosen; the row closes the menu itself.
  useDismiss(onClose, menu)

  // Opened from the keyboard, the menu used to leave focus where it was — and it portals to the
  // end of `body`, so reaching it meant tabbing through the whole document.
  useMenuKeys(menu, onClose)

  // Placed through a callback ref rather than state, as `Flyout` does: measuring in an effect
  // would draw the menu once off-screen and then move it. Memoised because React re-runs a
  // callback ref whose identity changed, and each run forces a layout read then two writes.
  const place = useCallback(
    (node: HTMLDivElement | null): void => {
      menu.current = node
      if (!node) return

      node.style.maxHeight = ''
      const box = node.getBoundingClientRect()
      const { top, maxHeight } = fitted(at.y, box.height, window.innerHeight)
      node.style.top = `${top}px`
      node.style.maxHeight = maxHeight === undefined ? '' : `${maxHeight}px`
      // Scrolling only when cut: an overflow set always would clip what a row draws past the
      // menu's edge, its focus ring.
      node.style.overflowY = maxHeight === undefined ? '' : 'auto'
      markScrolling(node)
      node.style.left = `${clamped(at.x, node.offsetWidth, window.innerWidth)}px`
    },
    [at],
  )

  return createPortal(
    <div
      ref={place}
      role="menu"
      className={cn(MENU_FLOATING, 'min-w-44', SCROLL_ROOM)}
      onPointerDown={event => event.stopPropagation()}
      onClick={event => event.stopPropagation()}
      onContextMenu={event => {
        event.preventDefault()
        // Or the host that opened this menu takes the press for a fresh right-click and
        // re-anchors the open menu under the pointer, which is how one tries to dismiss it.
        event.stopPropagation()
      }}
    >
      {children}
    </div>,
    document.body,
  )
}
