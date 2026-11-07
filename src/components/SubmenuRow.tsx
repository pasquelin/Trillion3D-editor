import { useCallback, useState, type KeyboardEvent, type ReactNode } from 'react'
import { cn } from '@/helpers/cn'
import type { Submenus } from '@/hooks/useSubmenus'
import { Flyout } from './Flyout'
import { MenuRow } from './MenuRow'

export type SubmenuRowProps = {
  /** Which of the menu's submenus this is, for `useSubmenus`. */
  id: string
  /** Already translated. */
  label: string
  icon?: string
  submenus: Submenus
  /** Its rows, drawn in a flyout to its right while it is open. */
  children: ReactNode
}

/**
 * A row whose own rows hang to its right. The studio has no cascading menu to port: this is the
 * engine views' family row, shared with the menu bar.
 *
 * ArrowRight, Enter or Space open it from the keyboard; ArrowLeft and Escape come back to it,
 * this level only — both stop there, or the menu it sits in would take them for its own (the menu
 * bar's arrows move to the next title, its Escape back to the title).
 */
export function SubmenuRow({ id, label, icon, submenus, children }: SubmenuRowProps) {
  const [row, setRow] = useState<HTMLElement | null>(null)
  const { opened, hover, open, back: close } = submenus
  const shown = opened?.id === id && opened.row === row

  // Stable: the submenu hangs its dismissal listeners off it.
  const back = useCallback(() => {
    close()
    row?.querySelector('button')?.focus()
  }, [close, row])

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    // Only the row's own keys: the submenu's bubble up here through the React tree.
    if (!row || event.target !== row.querySelector('button')) return
    if (event.key !== 'ArrowRight' && event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    event.stopPropagation()
    open(id, row, true)
  }

  return (
    // A flex column like the menu itself, so the row stretches edge to edge: inside a plain block,
    // a button keeps the width of its words. Lit while its rows are open, as any cascading menu.
    <div
      ref={setRow}
      className={cn(
        'flex flex-col',
        shown && '[&>button]:bg-accent [&>button]:text-accent-content',
      )}
      onPointerEnter={() => row && hover(id, row)}
      onKeyDown={onKeyDown}
    >
      <MenuRow
        label={label}
        icon={icon}
        note="›"
        // No tooltip on a row that opens a submenu: its rows are the explanation, and a tip over
        // the parent covered them.
        tip={{}}
        onSelect={() => row && open(id, row, false)}
      />
      {shown && (
        <Flyout
          anchor={row}
          role="menu"
          // A press outside it closes this level only: the menu above answers for itself
          // (`portalOpenInside`).
          onDismiss={back}
          // The keyboard walk and the focus, only when a key opened it: under the pointer it would
          // take the focus from wherever the caret was.
          onKeyClose={opened?.byKey ? back : undefined}
          onKeyDown={event => {
            if (event.key !== 'ArrowLeft' && event.key !== 'Escape') return
            event.preventDefault()
            event.stopPropagation()
            back()
          }}
        >
          {children}
        </Flyout>
      )}
    </div>
  )
}
