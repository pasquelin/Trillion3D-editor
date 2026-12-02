import type { ReactNode } from 'react'
import { cn } from '@/helpers/cn'
import { FIELD_CONTROLS, greyed } from './fieldDisabled'
import { PropertyLine } from './PropertyLine'
import { ResetButton } from './ResetButton'
import type { FieldReset } from './styles'

export type SliderFieldShellProps = FieldReset & {
  label: string
  hint?: Record<string, string>
  actions?: ReactNode
  disabled?: boolean
  children: ReactNode
}

/**
 * What a slider row and a range row share around their box: the line, the buttons before the
 * reset, and the grey that wraps the box when the field waits on something.
 *
 * A `div` line, never a wrapping label: a bound label would hand a press on the name to the box's
 * typing field, and each end of the box names itself (`aria-label`).
 */
export function SliderFieldShell({
  label,
  hint,
  actions,
  onReset,
  disabled,
  children,
}: SliderFieldShellProps) {
  const grey = greyed(!!disabled, hint)
  return (
    <PropertyLine
      label={label}
      root="div"
      hint={hint}
      actions={
        <>
          {actions}
          <ResetButton onReset={disabled ? undefined : onReset} />
        </>
      }
    >
      {disabled ? (
        // On what holds the box: its ends take neither a state nor a tooltip, so the reason is
        // read wherever the pointer stands on it.
        <span {...grey} className={cn(FIELD_CONTROLS, grey.className)}>
          {children}
        </span>
      ) : (
        children
      )}
    </PropertyLine>
  )
}
