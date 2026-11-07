import type { ButtonHTMLAttributes, Ref } from 'react'
import { cn } from '@/helpers/cn'

export type WindowButtonVariant = 'primary' | 'secondary' | 'quiet' | 'danger'

const VARIANT: Record<WindowButtonVariant, string> = {
  primary: 'btn-primary',
  secondary: 'btn-ghost',
  quiet: '',
  danger: 'btn-error btn-outline',
}

const SIZE: Record<'window' | 'dialog' | 'row', string> = {
  window: 'btn-sm',
  dialog: '',
  row: 'btn-xs',
}

export type WindowButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: WindowButtonVariant
  /** `row` for a button repeated down a list. NOT the `compact` DENSITY, which it does not follow. */
  size?: 'window' | 'dialog' | 'row'
  ref?: Ref<HTMLButtonElement>
}

/** A labelled action in an application window, distinct from the compact dock `Button`. */
export function WindowButton({
  variant = 'primary',
  size = 'window',
  type = 'button',
  className,
  disabled,
  onClick,
  onPointerDown,
  onKeyDown,
  ref,
  ...rest
}: WindowButtonProps) {
  return (
    <button
      ref={ref}
      type={type}
      // Unavailable through `aria-disabled`, not `disabled`: a disabled button gets no hover, so
      // its tooltip, the one place that says why it is greyed, never showed.
      aria-disabled={disabled || undefined}
      // The pointer daisyUI takes from a greyed `.btn` is given back in `editor.css`.
      className={cn('btn', SIZE[size], VARIANT[variant], className)}
      {...rest}
      // A refused press reaches nobody: not its own handlers, not the row it sits in. `preventDefault`
      // as well: a refused submit button must not send its form, as `disabled` did not.
      onClick={
        disabled
          ? event => {
              event.preventDefault()
              event.stopPropagation()
            }
          : onClick
      }
      onPointerDown={disabled ? undefined : onPointerDown}
      onKeyDown={disabled ? undefined : onKeyDown}
    />
  )
}
