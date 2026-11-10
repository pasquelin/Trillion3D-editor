import type { ReactNode } from 'react'
import { cn } from '@/helpers/cn'
import { FIELD_CONTROLS, greyed } from './fieldDisabled'
import { PropertyLine } from './PropertyLine'
import { ResetButton } from './ResetButton'
import type { FieldReset } from './styles'

export type SliderFieldShellProps = FieldReset & {
  label: string
  /** `label` when one control fills the row; `div` when several would fight over one binding. */
  root: 'label' | 'div'
  hint?: Record<string, string>
  actions?: ReactNode
  disabled?: boolean
  children: ReactNode
}

/**
 * What a slider row and a range row share around their controls: the line, the buttons before
 * the reset, and the grey that wraps the controls when the field waits on something.
 */
export function SliderFieldShell({
  label,
  root,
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
      root={root}
      hint={hint}
      actions={
        <>
          {actions}
          <ResetButton onReset={disabled ? undefined : onReset} />
        </>
      }
    >
      {disabled ? (
        // On what holds the handles: the sliders take neither a state nor a tooltip, and they give
        // up the pointer so that the track's own cursor and tooltip answer.
        <span {...grey} className={cn(FIELD_CONTROLS, grey.className)}>
          {children}
        </span>
      ) : (
        children
      )}
    </PropertyLine>
  )
}
