import { useCallback, useState, type KeyboardEvent } from 'react'
import { isComposing } from '@/helpers/composition'

/** Lit whichever row comes first, for as long as nothing else is chosen. */
const FIRST = Symbol('first row')

/** What Enter takes the lit row from: on any other control, the press is that control's own. */
const TAKES_ENTER = 'input[type="search"], [role="option"], [role="menuitem"]'

/**
 * The row the arrows light in a list whose keys stay in a search field, and that Enter takes.
 * Held by its id, not its rank: folding a group above it must not light another row.
 */
export function useLitRow(rows: readonly string[], firstLit: boolean) {
  const [held, setHeld] = useState<string | typeof FIRST | null>(firstLit ? FIRST : null)
  const chosen = held === FIRST ? rows[0] : held !== null && rows.includes(held) ? held : undefined
  const light = useCallback((id: string) => setHeld(id), [])
  const litFirst = useCallback(() => setHeld(FIRST), [])
  /** The arrows move the lit row, Enter takes it; while an input method composes, both are its own. */
  const onKeys = (event: KeyboardEvent, onPick: (id: string) => void) => {
    if (isComposing(event)) return
    if (event.key === 'Enter') {
      const { target } = event
      if (chosen !== undefined && target instanceof Element && target.matches(TAKES_ENTER))
        onPick(chosen)
      return
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    const step = event.key === 'ArrowDown' ? 1 : -1
    const next = rows[Math.max(0, Math.min(rows.length - 1, rows.indexOf(chosen ?? '') + step))]
    if (next !== undefined) setHeld(next)
  }
  return { chosen, light, litFirst, onKeys }
}
