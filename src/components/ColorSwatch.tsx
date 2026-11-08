import type { MouseEvent } from 'react'
import { cn } from '@/helpers/cn'
import { greyed } from './fieldDisabled'
import { fieldHandle } from './scHandle'

export type ColorSwatchProps = {
  /** What the swatch is called: the colour it holds is announced by the input itself. */
  label: string
  /** Hexadecimal, `#rrggbb` — what the OS picker speaks. */
  value: string
  onChange: (value: string) => void
  scId?: string
  /** Tooltip attributes already resolved. */
  hint?: Record<string, string>
  /** Greyed, with no picker opening; `hint` says what it waits on (`fieldDisabled`). */
  disabled?: boolean
  /** The picker reports every colour the pointer passes over: one gesture, from open to close. */
  onGestureStart?: () => void
  onGestureEnd?: () => void
  /** Size and place: the frame, the radius and the hover are the swatch's own. */
  className?: string
}

/**
 * A colour that opens the OS picker — the input itself, which already draws its value — framed as
 * every colour of the editor is: in `ColorField`'s rows and in the image editor's colour pair.
 */
export function ColorSwatch({
  label,
  value,
  onChange,
  scId,
  hint,
  disabled,
  onGestureStart,
  onGestureEnd,
  className,
}: ColorSwatchProps) {
  const grey = greyed(!!disabled, hint)
  return (
    <input
      type="color"
      data-sc={scId && fieldHandle(scId)}
      aria-label={label}
      {...(disabled ? {} : hint)}
      value={value}
      onChange={event => {
        if (!disabled) onChange(event.target.value)
      }}
      onPointerDown={() => {
        if (!disabled) onGestureStart?.()
      }}
      // Closed whether or not the swatch is greyed now: it may have been greyed while held.
      onBlur={() => onGestureEnd?.()}
      {...grey}
      // The click, by the pointer, the keyboard or the name, is what opens the picker.
      onClick={disabled ? (event: MouseEvent) => event.preventDefault() : undefined}
      className={cn(
        'border-border shrink-0 rounded-(--radius-sc-sm) border bg-transparent p-0.5',
        '[&::-webkit-color-swatch]:rounded-[2px] [&::-webkit-color-swatch-wrapper]:p-0',
        '[&::-moz-color-swatch]:border-0 [&::-webkit-color-swatch]:border-0',
        'focus-visible:ring-accent focus-visible:ring-2 focus-visible:outline-none',
        grey.className ?? 'hover:border-accent cursor-pointer',
        className,
      )}
    />
  )
}
