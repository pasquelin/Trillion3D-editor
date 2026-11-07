import { useRef, type MouseEvent } from 'react'
import { useContextMenu } from './useContextMenu'

/**
 * `useContextMenu` for a list that hands its menu callback the item, not the press — `Tree`,
 * `Collection`. Where the press landed is caught on the way down by `capture`, which goes on the
 * list's wrapper as `onContextMenuCapture`; `open` then opens the menu there.
 */
export function usePointerMenu() {
  const { at, open, close } = useContextMenu()
  const pointer = useRef({ clientX: 0, clientY: 0 })
  return {
    at,
    close,
    capture: (event: MouseEvent) => {
      pointer.current = { clientX: event.clientX, clientY: event.clientY }
    },
    open: () => open({ preventDefault: () => undefined, ...pointer.current }),
  }
}
