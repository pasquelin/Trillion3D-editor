import type { ReactNode } from 'react'
import { ModalLayer } from '@/components/ModalWindow'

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
 * modal and nothing over it. What a system window gives it there and the page does not is added by
 * `ModalLayer`: Escape closes it, and the focus stays inside until it does. A press outside does
 * nothing.
 */
export function Dialog({ title, children, actions, onClose }: DialogProps) {
  return (
    <ModalLayer title={title} onClose={onClose} className="modal-box outline-none">
      <h3 className="text-lg font-semibold">{title}</h3>
      <div className="py-4">{children}</div>
      <div className="modal-action">{actions}</div>
    </ModalLayer>
  )
}
