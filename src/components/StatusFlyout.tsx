import { useCallback, useState, type ReactNode } from 'react'
import { HINT_TOP } from '@/helpers/tooltip'
import { Flyout } from './Flyout'
import { STATUS_BUTTON } from './styles'

export type StatusFlyoutProps = {
  /** Names the button after the face's visible words: read, never shown (WCAG 2.5.3 — an
   *  `aria-label` would replace the words on screen, so the button would answer to a name nobody
   *  sees). */
  label: string
  /** What pressing it does — a face that shows a count says nothing about that. */
  hint: string
  /** What the button shows: a count, a bar, an icon. Already translated. */
  face: ReactNode
  /** What it raises, sized by the caller — a list wants a ceiling, a fixed pane wants a height. */
  panel: ReactNode
  /** Run as it opens, for the surface that treats opening as reading. */
  onOpen?: () => void
}

/**
 * A status-line button that raises a panel above itself. Three wear it — the journal, the
 * generations, the tasks — and the two reporting progress share `StatusProgressFace`.
 */
export function StatusFlyout({ label, hint, face, panel, onOpen }: StatusFlyoutProps) {
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null)
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])

  return (
    <>
      <button
        ref={setAnchor}
        type="button"
        {...HINT_TOP(hint)}
        aria-expanded={open}
        onClick={() => {
          if (!open) onOpen?.()
          setOpen(current => !current)
        }}
        className={STATUS_BUTTON}
      >
        {face}
        <span className="sr-only">{label}</span>
      </button>

      {open && (
        <Flyout anchor={anchor} placement="above" onDismiss={close}>
          {panel}
        </Flyout>
      )}
    </>
  )
}
