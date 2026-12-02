import type { ReactNode } from 'react'
import { SliderBox } from './SliderBox'
import { SliderFieldShell } from './SliderFieldShell'
import type { FieldReset, GestureProps } from './styles'

/** Both ends of one value, kept in order. Declared here rather than imported from an engine:
 * `design/` describes controls, and a field that reached into a workspace would tie the two. */
export type RangeValue = { min: number; max: number }

export type RangeFieldProps = GestureProps &
  FieldReset & {
    label: string
    value: RangeValue
    min: number
    max: number
    step: number
    /** Names the two ends for a screen reader — «from» and «to», in the caller's language. */
    fromLabel: string
    toLabel: string
    onChange: (value: RangeValue) => void
    /** The handle the MCP steers this field by; each end extends it with its own word. */
    scId?: string
    /** Tooltip attributes already resolved, worn by the label as `SliderField` wears them. */
    hint?: Record<string, string>
    /** Buttons for the row's end column, drawn before the reset. */
    actions?: ReactNode
    /** Greyed, the ends taking no move; `hint` says what it waits on (`fieldDisabled`). */
    disabled?: boolean
  }

/**
 * Two ends in one box: what a roughness map holds gets read as *this* much to *that* much, which
 * is how a flat generated channel becomes a material. The box a slider row wears (`SliderBox`),
 * « from » written at its start, « to » at its end, the fill between them; a drag moves the end
 * nearest the pointer, a click types the end it lands on. One box rather than two sliders,
 * because the value being set is the span between them, not two numbers that happen to be near.
 *
 * Ends are allowed to meet and not to cross: a range whose ends swapped would remap the whole
 * map to nothing, silently — the same reason `readRange` holds the order when a file is read.
 */
export function RangeField({
  label,
  value,
  min,
  max,
  step,
  fromLabel,
  toLabel,
  onChange,
  scId,
  hint,
  actions,
  onReset,
  onGestureStart,
  onGestureEnd,
  disabled,
}: RangeFieldProps) {
  return (
    <SliderFieldShell
      label={label}
      hint={hint}
      actions={actions}
      onReset={onReset}
      disabled={disabled}
    >
      <SliderBox
        ends={[
          {
            value: value.min,
            label: fromLabel,
            scId: scId && `${scId}.min`,
            // Held against the other end rather than refused: a drag that ran past it stops
            // there, which is what a pointer already dragging expects to feel.
            onChange: next => onChange({ min: Math.min(next, value.max), max: value.max }),
          },
          {
            value: value.max,
            label: toLabel,
            scId: scId && `${scId}.max`,
            onChange: next => onChange({ min: value.min, max: Math.max(next, value.min) }),
          },
        ]}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        onGestureStart={onGestureStart}
        onGestureEnd={onGestureEnd}
      />
    </SliderFieldShell>
  )
}
