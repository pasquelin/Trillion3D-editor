import type { ReactNode } from 'react'
import { SliderBox } from './SliderBox'
import { SliderFieldShell } from './SliderFieldShell'
import type { FieldHandle, FieldReset, GestureProps } from './styles'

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
    /** « Multiple Values »: the box reads a dash and draws no fill; a move sets them all. */
    mixed?: boolean
    /** Greyed, the box taking no move; `hint` says what it waits on (`fieldDisabled`). */
    disabled?: boolean
  }

/**
 * A bounded value — roughness, metalness, the penumbra of a spot — in one box: its number written
 * in it, the fill behind showing its share of the range (`SliderBox`).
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
  return (
    <SliderFieldShell
      label={label}
      hint={hint}
      actions={actions}
      onReset={onReset}
      disabled={disabled}
    >
      <SliderBox
        ends={[{ value, label, scId, onChange }]}
        min={min}
        max={max}
        step={step}
        mixed={mixed}
        disabled={disabled}
        onGestureStart={onGestureStart}
        onGestureEnd={onGestureEnd}
      />
    </SliderFieldShell>
  )
}
