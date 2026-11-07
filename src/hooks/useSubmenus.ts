import { useCallback, useMemo, useState } from 'react'
import { useForgettableTimeout } from './useForgettableTimeout'

/**
 * How long the pointer rests on a row before its submenu replaces the open one. Short enough to
 * feel immediate; long enough that a sweep down the list does not flash every submenu, and that
 * the pointer can cut across a neighbour on its way into the rows already open.
 */
const OPEN_DELAY = 100

/** The one submenu open, the row it hangs from, and whether a key opened it. */
export type OpenedSubmenu = { id: string; row: HTMLElement; byKey: boolean }

export type Submenus = {
  opened: OpenedSubmenu | null
  /** The pointer came onto a row: a submenu's (`id`), or a plain one (`null`), which closes it. */
  hover: (id: string | null, row: HTMLElement | null) => void
  /** Opened at once: a click, or a key. */
  open: (id: string, row: HTMLElement, byKey: boolean) => void
  /** Back to the menu it hangs from. Stable: a submenu hangs its dismissal listeners off it. */
  back: () => void
}

/**
 * One submenu open at a time, held by the MENU rather than by each row: each row with its own
 * hover flyout kept every row crossed open, three submenus stacked under the pointer. Written for
 * the engine views' families, shared with the menu bar's « New ▸ ».
 */
export function useSubmenus(): Submenus {
  const [opened, setOpened] = useState<OpenedSubmenu | null>(null)
  const timeout = useForgettableTimeout()

  const back = useCallback(() => {
    timeout.forget()
    setOpened(null)
  }, [timeout])

  return useMemo(
    () => ({
      opened,
      // On the row already open — or into its rows, which React counts as inside it — nothing
      // waits: a neighbour crossed on the way there loses its turn.
      hover: (id, row) => {
        if (opened && opened.id === id) return timeout.forget()
        timeout.after(OPEN_DELAY, () => setOpened(id && row ? { id, row, byKey: false } : null))
      },
      open: (id, row, byKey) => {
        timeout.forget()
        setOpened({ id, row, byKey })
      },
      back,
    }),
    [back, opened, timeout],
  )
}
