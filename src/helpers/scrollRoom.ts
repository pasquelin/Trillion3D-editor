/**
 * Room for the scrollbar on a scroller whose two sides must match while it has none — a menu.
 *
 * On macOS the scrollbar is drawn OVER the content, so it needs room kept for it, as
 * `PANEL_SCROLL` keeps it; but a short menu reserving that room would stand off-centre for a
 * scrollbar it never shows. So the room follows the fact: measured, marked, then drawn.
 */
export const SCROLL_ROOM = 'data-scrolls:pe-2'

/** Marks a scroller worn with `SCROLL_ROOM`. Called before it is placed: the room widens it. */
export function markScrolling(node: HTMLElement): void {
  node.toggleAttribute('data-scrolls', node.scrollHeight > node.clientHeight)
}
