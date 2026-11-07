import { clampAtLeast } from '@shared/numeric'

/**
 * How far a floating menu keeps off every edge of the window, so one opened near an edge is not
 * half outside it: `ContextMenu`'s, and `Flyout`'s on both axes.
 */
const MENU_MARGIN = 8

/**
 * Where a menu set at a point starts on one axis: moved back inside the window when it runs past
 * its edge, as an OS menu is; capped to the window, and so scrolling, only when taller than it.
 */
export function fitted(wanted: number, size: number, within: number): Stacked {
  const room = within - 2 * MENU_MARGIN
  return size > room
    ? { top: MENU_MARGIN, maxHeight: room }
    : { top: clamped(wanted, size, within) }
}

/** Whether a menu ending at `end` stays off the window's far edge, where `clamped` keeps it. */
export const fitsWithin = (end: number, within: number): boolean => end <= within - MENU_MARGIN

/**
 * Where a floating menu starts on one axis, kept inside the window off its edge: rows drawn past
 * it cannot be reached, by pointer or by key.
 */
export function clamped(wanted: number, size: number, within: number): number {
  return clampAtLeast(wanted, MENU_MARGIN, within - size - MENU_MARGIN)
}

type StackedRequest = {
  /** The anchor's box, in window coordinates. */
  anchor: { top: number; bottom: number }
  /** The menu as drawn, under its own CSS cap. */
  height: number
  /** The window's height. */
  within: number
  /** Gap between the anchor and the menu. */
  gap: number
  /** Opens over the anchor by choice, rather than under it. */
  above: boolean
}

type Stacked = {
  top: number
  /** The room left on the side it opens, when the menu is taller: it then scrolls. */
  maxHeight?: number
}

/**
 * Where a menu hung on its anchor's bottom or top edge goes, and how tall it may be drawn.
 *
 * On the side it asks for while it fits there, else on the side with more room, capped to that
 * room. Drawn past the window's edge, its last rows could not be reached: a menu shorter than its
 * own CSS cap does not scroll, so a field low in a panel opened a list that ran off the bottom.
 */
export function stacked({ anchor, height, within, gap, above }: StackedRequest): Stacked {
  const roomAbove = Math.max(0, anchor.top - gap - MENU_MARGIN)
  const roomBelow = Math.max(0, within - anchor.bottom - gap - MENU_MARGIN)
  const asked = above ? roomAbove : roomBelow
  const other = above ? roomBelow : roomAbove
  const up = height <= asked || asked >= other ? above : !above
  const room = up ? roomAbove : roomBelow
  const drawn = Math.min(height, room)
  return {
    top: up ? anchor.top - gap - drawn : anchor.bottom + gap,
    ...(height > room ? { maxHeight: room } : {}),
  }
}
