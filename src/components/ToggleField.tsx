import type { ReactNode } from 'react'
import { cn } from '@/helpers/cn'
import { Checkbox } from './Checkbox'
import { greyed } from './fieldDisabled'
import { PropertyLine } from './PropertyLine'
import { ResetButton } from './ResetButton'
import { fieldHandle } from './scHandle'
import type { FieldHandle, FieldReset } from './styles'

export type ToggleFieldProps = FieldHandle &
  FieldReset & {
    label: string
    value: boolean
    onChange: (value: boolean) => void
    /**
     * Tooltip attributes from the host's own factory, already resolved — as `TextField` takes
     * them. For a switch whose label says WHAT it is and whose effect needs saying.
     */
    hint?: Record<string, string>
    /** Buttons for the row's end column, drawn before the reset — a padlock, say. */
    actions?: ReactNode
    /** « Multiple Values »: the box reads neither ticked nor not, and a click ticks all. */
    mixed?: boolean
    /**
     * Greyed, with no change taken: it depends on something inactive, and `hint` says what. Through
     * `aria-disabled`, not `disabled`: the person has to be able to read why.
     */
    disabled?: boolean
  }

/**
 * A property that is on or off. It carries no gesture props: a checkbox changes once per
 * click, so there is no drag to coalesce into a single history entry.
 */
export function ToggleField({
  label,
  value,
  onChange,
  hint,
  scId,
  actions,
  onReset,
  mixed = false,
  disabled = false,
}: ToggleFieldProps) {
  const grey = greyed(disabled, hint)
  return (
    // The explanation is worn by the ROW, so pointing at the name explains the switch as well.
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
      {/* At the START of the control column like every other field, since 2026-08-19: pinned to
          the far end it was the one line of the panel that began nowhere the others did, and it
          held its name to a gauge that read « Projette une … ». */}
      <Checkbox
        data-sc={scId && fieldHandle(scId)}
        checked={mixed ? false : value}
        // A DOM property only, never an attribute: set as the box mounts and on every render.
        ref={box => {
          if (box) box.indeterminate = mixed
        }}
        aria-checked={mixed ? 'mixed' : undefined}
        {...grey}
        onChange={event => {
          if (!disabled) onChange(event.target.checked)
        }}
        // `me-auto` rather than a filler element: the box keeps its size and takes the column.
        className={cn('me-auto', grey.className)}
      />
    </PropertyLine>
  )
}
