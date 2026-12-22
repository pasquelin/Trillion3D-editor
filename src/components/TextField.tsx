import { useId, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from '@/helpers/cn'
import { greyed } from './fieldDisabled'
import { Input } from './Input'
import { PropertyLine } from './PropertyLine'
import { ResetButton } from './ResetButton'
import { fieldHandle } from './scHandle'
import type { GestureProps, FieldHandle, FieldReset } from './styles'

export type TextFieldProps = GestureProps &
  FieldHandle &
  FieldReset & {
    label: string
    value: string
    onChange: (value: string) => void
    /**
     * Tooltip attributes from the host's own factory, already resolved — `HINT_LEFT` in the
     * inspector. For a field whose label says WHAT it is and whose contents need saying HOW: a CEL
     * expression naming its wires is the case that asked for it.
     */
    hint?: Record<string, string>
    /** Buttons for the row's end column, drawn before the reset — a padlock, say. */
    actions?: ReactNode
    /** « Multiple Values »: the actors edited together disagree here. */
    mixed?: boolean
    /** What the empty field reads, « Multiple Values » aside: where a value unset comes from. */
    placeholder?: string
    /** `password` masks what is typed: an API secret. */
    type?: 'text' | 'password'
    /** The caret lands here when the field appears: a rename just asked for. */
    autoFocus?: boolean
    /** Greyed, with no change taken; `hint` says what it waits on (`fieldDisabled`). */
    disabled?: boolean
    /**
     * Why what is typed is not taken as it stands — a JSON draft that does not parse —, said
     * under the field (`FieldAlert`).
     */
    invalid?: string
  }

/**
 * A line of text in a property row — a node's name, or any descriptor value no table describes.
 * A field the inspector cannot type is still one the user must see and edit.
 */
export function TextField({
  label,
  value,
  onChange,
  hint,
  scId,
  onReset,
  actions,
  onGestureStart,
  onGestureEnd,
  mixed,
  placeholder,
  type = 'text',
  autoFocus,
  disabled,
  invalid,
}: TextFieldProps) {
  const { t } = useTranslation()
  const grey = greyed(!!disabled, hint)
  const alertId = useId()
  return (
    // The explanation is worn by the ROW, so pointing at the name explains the field as well.
    <PropertyLine
      label={label}
      root="label"
      hint={hint}
      alert={invalid}
      alertId={alertId}
      actions={
        <>
          {actions}
          <ResetButton onReset={disabled ? undefined : onReset} />
        </>
      }
    >
      <Input
        type={type}
        autoFocus={autoFocus}
        data-sc={scId && fieldHandle(scId)}
        value={mixed ? '' : value}
        placeholder={mixed ? t('details.multipleValues') : placeholder}
        onChange={event => {
          if (!disabled) onChange(event.target.value)
        }}
        readOnly={disabled}
        aria-invalid={invalid ? true : undefined}
        aria-describedby={invalid ? alertId : undefined}
        {...grey}
        // One entry per session at the field, not one per keystroke.
        onFocus={() => {
          if (!disabled) onGestureStart?.()
        }}
        // Closed whether or not the field is greyed now: it may have been greyed while held.
        onBlur={() => {
          onGestureEnd?.()
        }}
        className={cn('flex-1', invalid && 'border-error', grey.className)}
      />
    </PropertyLine>
  )
}
