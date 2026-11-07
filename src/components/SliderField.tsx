import type { FieldHandle, FieldReset } from './styles'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from '@/helpers/cn'
import { bound } from '@shared/numeric'
import { HINT_LEFT } from '@/helpers/tooltip'
import { FIELD_CONTROLS, greyed } from './fieldDisabled'
import { FIELD_READOUT } from './styles'
import { Readout } from './Readout'
import { PropertyLine } from './PropertyLine'
import { ResetButton } from './ResetButton'
import { Slider } from './Slider'
import type { GestureProps } from './styles'

export type SliderFieldProps = GestureProps &
  FieldHandle &
  FieldReset & {
    label: string
    value: number
    min: number
    max: number
    step: number
    onChange: (value: number) => void
    /** Buttons for the row's end column, drawn before the reset — a padlock, say. */
    actions?: ReactNode
    /** Tooltip attributes already resolved, worn by the row as `NumberField` wears them. */
    hint?: Record<string, string>
    /** « Multiple Values »: the handle stands on the anchor's, the number says they differ. */
    mixed?: boolean
    /** Greyed, the handle taking no move; `hint` says what it waits on (`fieldDisabled`). */
    disabled?: boolean
  }

/**
 * A bounded value — roughness, metalness, the penumbra of a spot. The number stays beside the
 * slider: "somewhere past the middle" is not a value anyone can write down.
 */
export function SliderField({
  label,
  value,
  min,
  max,
  step,
  onChange,
  scId,
  onReset,
  actions,
  hint,
  onGestureStart,
  onGestureEnd,
  mixed,
  disabled,
}: SliderFieldProps) {
  const { t } = useTranslation()
  const body = (
    <>
      <Slider
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={raw => {
          if (!disabled) onChange(bound(raw, { min, max, step }))
        }}
        scId={scId}
        onGestureStart={disabled ? undefined : onGestureStart}
        // Starting needs the field to act; closing a gesture it held does not.
        onGestureEnd={onGestureEnd}
        className={cn('flex-1', disabled && 'pointer-events-none')}
      />

      {mixed ? (
        <span {...HINT_LEFT(t('details.multipleValues'))} className={FIELD_READOUT}>
          {t('details.multipleValuesShort')}
        </span>
      ) : (
        <Readout values={[value]} />
      )}
    </>
  )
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
      {disabled ? (
        // On what holds the handle: `Slider` takes neither a state nor a tooltip, and the handle
        // gives up the pointer so that the track's own cursor and tooltip answer.
        <span {...grey} className={cn(FIELD_CONTROLS, grey.className)}>
          {body}
        </span>
      ) : (
        body
      )}
    </PropertyLine>
  )
}
