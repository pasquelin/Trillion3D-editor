import type { ReactNode } from 'react'
import { cn } from '@/helpers/cn'
import { greyed } from './fieldDisabled'
import { Input } from './Input'
import { NumberField } from './NumberField'
import { PropertyLine } from './PropertyLine'
import { ResetButton } from './ResetButton'
import { fieldHandle } from './scHandle'
import type { FieldReset, GestureProps } from './styles'

/** One end of a span: a number typed or scrubbed, or a word standing for one with no end. */
export type SpanEnd = {
  /** Read before it, and its name for a screen reader: « de », « à ». */
  label: string
  /** A word — « infinie » — reads greyed, an end nobody types. */
  value: number | string
  min?: number
  max?: number
  /** Greyed, with no change taken; `hint` says what it waits on, or why it is not typed. */
  disabled?: boolean
  /** A default the end does not hold, read greyed until typed (`NumberField`). */
  follows?: boolean
  hint?: Record<string, string>
  scId?: string
  onChange?: (value: number) => void
}

type SpanFieldProps = GestureProps &
  FieldReset & {
    label: string
    /** The line's own explanation, worn by its name. */
    hint?: Record<string, string>
    from: SpanEnd
    to: SpanEnd
    /** Read after each end: « m ». */
    unit: string
    /** Greyed whole; `hint` says what it waits on. */
    disabled?: boolean
    /** Buttons for the row's end column, drawn before the reset. */
    actions?: ReactNode
  }

const ignore = () => undefined

/**
 * A span read as a sentence on one line, « de [256] m à [512] m »: where something starts and
 * where it stops, both in sight, each typed or scrubbed in place. A list of them reads as one
 * scale, each line starting where the one above stops.
 */
export function SpanField({
  label,
  hint,
  from,
  to,
  unit,
  disabled = false,
  actions,
  onReset,
  onGestureStart,
  onGestureEnd,
}: SpanFieldProps) {
  const end = (one: SpanEnd) =>
    typeof one.value === 'number' ? (
      <NumberField
        layout="inline"
        label={one.label}
        value={one.value}
        min={one.min}
        max={one.max}
        step={1}
        disabled={disabled || one.disabled}
        follows={one.follows}
        hint={one.hint}
        scId={one.scId}
        onChange={one.onChange ?? ignore}
        onGestureStart={onGestureStart}
        onGestureEnd={onGestureEnd}
      />
    ) : (
      <span className="flex min-w-0 items-center gap-2" {...one.hint}>
        <span aria-hidden className="text-muted shrink-0">
          {one.label}
        </span>
        <Input
          aria-label={one.label}
          value={one.value}
          readOnly
          data-sc={one.scId && fieldHandle(one.scId)}
          {...greyed(true)}
        />
      </span>
    )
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
      <div className="flex min-w-0 flex-1 items-center gap-2">
        {[from, to].map((one, at) => (
          <span key={at} className="flex min-w-0 flex-1 items-center gap-1">
            {end(one)}
            {/* After a word, no unit — « infinie m » —, its room kept so the ends stay in line. */}
            <span
              aria-hidden
              className={cn('text-muted shrink-0', typeof one.value === 'string' && 'invisible')}
            >
              {unit}
            </span>
          </span>
        ))}
      </div>
    </PropertyLine>
  )
}
