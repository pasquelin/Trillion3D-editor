import { useRef, type ReactNode } from 'react'
import { useModalFocus } from '@/components/ModalWindow'
import { useEscapeClose } from '@/hooks/useEscapeClose'

export type DialogProps = {
  title: string
  children: ReactNode
  /** Its buttons, in reading order — the one that confirms last, where the eye ends. */
  actions: ReactNode
  /** Escape, which is the Cancel of a dialog with no system window around it. */
  onClose: () => void
}

/**
 * A question the application asks as an application — AI Desktop Studio's `Dialog`, daisyUI's
 * modal and nothing over it. What a system window gives it there and the page does not is added
 * here: Escape closes it, and the focus stays inside until it does. A press outside does nothing.
 */
export function Dialog({ title, children, actions, onClose }: DialogProps) {
  const surface = useRef<HTMLDivElement>(null)
  useEscapeClose(onClose, surface)
  const trapTab = useModalFocus(surface)

  return (
    <div
      className="modal modal-open z-40"
      // A press on the veil must not take the focus out of the dialog.
      onPointerDown={event => event.target === event.currentTarget && event.preventDefault()}
    >
      <div
        ref={surface}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        onKeyDown={trapTab}
        className="modal-box outline-none"
      >
        <h3 className="text-lg font-semibold">{title}</h3>
        <div className="py-4">{children}</div>
        <div className="modal-action">{actions}</div>
      </div>
    </div>
  )
}
