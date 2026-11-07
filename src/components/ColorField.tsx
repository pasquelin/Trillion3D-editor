import { useTranslation } from 'react-i18next'
import { cn } from '@/helpers/cn'
import { greyed } from './fieldDisabled'
import { fieldHandle } from './scHandle'
import type { MouseEvent, ReactNode } from 'react'
import { PropertyLine } from './PropertyLine'
import { ResetButton } from './ResetButton'
import { COLOR_READOUT, type GestureProps, type FieldHandle, type FieldReset } from './styles'

export type ColorFieldProps = GestureProps &
  FieldHandle &
  FieldReset & {
    label: string
    /** Hexadecimal, `#rrggbb` — what the OS picker speaks and what a descriptor stores. */
    value: string
    onChange: (value: string) => void
    /** Buttons for the row's end column, drawn before the reset — a padlock, say. */
    actions?: ReactNode
    /** Tooltip attributes already resolved, worn by the row as `NumberField` wears them. */
    hint?: Record<string, string>
    /** « Multiple Values »: the swatch shows the anchor's, the readout says they differ. */
    mixed?: boolean
    /** Greyed, with no picker opening; `hint` says what it waits on (`fieldDisabled`). */
    disabled?: boolean
  }

/** A colour swatch that opens the OS picker — the input itself, which already draws its value. */
export function ColorField({
  label,
  value,
  onChange,
  scId,
  onReset,
  actions,
  hint,
  onGestureStart,
  onGestureEnd,
  mixed,
  disabled,
}: ColorFieldProps) {
  const { t } = useTranslation()
  const grey = greyed(!!disabled, hint)
  return (
    <PropertyLine
      label={label}
      root="label"
      hint={hint}
      actions={
        <>
          {actions}
          <ResetButton onReset={disabled ? undefined : onReset} />
        </>
      }
    >
      <input
        type="color"
        data-sc={scId && fieldHandle(scId)}
        // Named here rather than by the label around it: that label also holds the hexadecimal,
        // and a swatch called "Colour #ff0000" is a swatch nobody can find.
        aria-label={label}
        value={value}
        onChange={event => {
          if (!disabled) onChange(event.target.value)
        }}
        // The picker stays open and reports every colour the pointer passes over: the gesture
        // runs from the click that opened it to the focus leaving the swatch behind.
        onPointerDown={() => {
          if (!disabled) onGestureStart?.()
        }}
        // Closed whether or not the field is greyed now: it may have been greyed while held.
        onBlur={() => {
          onGestureEnd?.()
        }}
        // The click, by the pointer, the keyboard or the name, is what opens the picker.
        {...grey}
        onClick={disabled ? (event: MouseEvent) => event.preventDefault() : undefined}
        className={cn(
          'border-border h-(--sc-control) w-8 shrink-0',
          grey.className ?? 'cursor-pointer',
          'rounded-(--radius-sc-sm) border bg-transparent p-0.5',
        )}
      />

      {/* Hidden from the accessibility tree: the swatch already announces the colour it holds,
          and a second copy would end up inside the field's own name. */}
      {/* The words in the panel's own voice: the readout's capitals and mono are a hexadecimal's. */}
      <span
        aria-hidden
        className={mixed ? 'text-muted text-tiny min-w-0 flex-1 truncate' : COLOR_READOUT}
      >
        {mixed ? t('details.multipleValues') : value}
      </span>
    </PropertyLine>
  )
}
