import type { ButtonHTMLAttributes, Ref } from 'react'
import { cn } from '@/helpers/cn'
import { BUTTON_BASE, BUTTON_NEUTRAL } from './styles'

type ButtonVariant = 'primary' | 'neutral'

// The hover is a token, not an alpha of the fill: an alpha lets the surface through, so it
// darkened this button on the dark theme and lightened it on the light one — 3.52:1 for the label.
const VARIANT: Record<ButtonVariant, string> = {
  primary: 'bg-accent text-accent-content hover:bg-accent-hover',
  neutral: BUTTON_NEUTRAL,
}

/** What a refused button keeps under the pointer: its resting fill, as `ToolButton` keeps its own. */
const REFUSED_HOVER: Record<ButtonVariant, string> = {
  primary: 'aria-disabled:hover:bg-accent',
  neutral: 'aria-disabled:hover:bg-surface',
}

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  /** `primary` for the one action a surface exists for; `neutral` for the rest. */
  variant?: ButtonVariant
  ref?: Ref<HTMLButtonElement>
}

/** The labelled action button of the docks, next to `ToolButton` which carries a glyph. */
export function Button({
  variant = 'neutral',
  className,
  type = 'button',
  disabled,
  onClick,
  onPointerDown,
  onKeyDown,
  children,
  ref,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      ref={ref}
      // Unavailable through `aria-disabled`, not `disabled`: a disabled button gets no hover, so
      // its tooltip, the one place that says why it is greyed, never showed.
      aria-disabled={disabled || undefined}
      className={cn(
        BUTTON_BASE,
        'aria-disabled:cursor-not-allowed aria-disabled:opacity-40',
        'h-(--sc-control) px-3 text-xs font-medium',
        VARIANT[variant],
        REFUSED_HOVER[variant],
        className,
      )}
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
    >
      {children}
    </button>
  )
}
