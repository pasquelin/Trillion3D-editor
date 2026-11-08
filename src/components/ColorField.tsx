import { useTranslation } from 'react-i18next'
import type { ReactNode } from 'react'
import { ColorSwatch } from './ColorSwatch'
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

/** A row holding a colour (`ColorSwatch`) and its hexadecimal. */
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
      <ColorSwatch
        label={label}
        value={value}
        onChange={onChange}
        scId={scId}
        hint={disabled ? hint : undefined}
        disabled={disabled}
        onGestureStart={onGestureStart}
        onGestureEnd={onGestureEnd}
        className="h-(--sc-control) w-8"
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
