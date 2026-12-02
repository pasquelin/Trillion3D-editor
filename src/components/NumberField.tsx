import {
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from '@/helpers/cn'
import { parseDecimal } from '@/helpers/format'
import { usePointerDrag } from '@/hooks/usePointerDrag'
import { bound, type NumericBounds } from '@shared/numeric'
import { greyed } from './fieldDisabled'
import { PropertyLine } from './PropertyLine'
import { ResetButton } from './ResetButton'
import { Input } from './Input'
import { typingOf } from './Readout'
import { fieldHandle } from './scHandle'
import { type GestureProps, type FieldHandle, type FieldReset } from './styles'
export type NumberFieldProps = NumericBounds &
  GestureProps &
  FieldHandle &
  FieldReset & {
    label: string
    value: number
    onChange: (value: number) => void
    layout?: 'row' | 'inline'
    axis?: 'x' | 'y' | 'z'
    /** Greyed, with no change taken; `hint` says what it waits on (`fieldDisabled`). */
    disabled?: boolean
    hint?: Record<string, string>
    actions?: ReactNode
    /**
     * « Multiple Values »: the actors edited together disagree. The field reads empty under that
     * word, and whatever is typed or scrubbed lands on all of them — the anchor's own value
     * included, which is how two of them are brought back in line.
     */
    mixed?: boolean
    /** Holds nothing: the field reads empty under « None », and any value typed or scrubbed is a first one. */
    unset?: boolean
    /**
     * Not the field's own value: a default it does not hold, which may move with another field.
     * Read greyed, so it is told from one typed; typed or scrubbed, it becomes the field's own.
     */
    follows?: boolean
    /**
     * A value typed is kept as typed, within its ends, not put on a notch: the notch is the arrows'
     * and the drag's. An engine number whose notch is a whole one keeps a typed 0.45.
     */
    exactTyping?: boolean
  }
const DEFAULT_STEP = 0.1
/** How far a press travels before it is a drag rather than a click — a slider row's box too. */
export const SCRUB_SLACK = 4
export const PRIMARY_BUTTON = 0
/** What Shift multiplies a step by, in a drag here and at a slider row's keys. */
export const FAST_MULTIPLIER = 10
type Drag = {
  x: number
  from: number
  last: number
  scrubbing: boolean
  fast: boolean
}

type NumberInputProps = Pick<
  NumberFieldProps,
  'label' | 'value' | 'min' | 'max' | 'disabled' | 'hint' | 'axis' | 'scId' | 'follows'
> & {
  shown: string
  /** What an empty field says and stands under — « Multiple Values » — or none. */
  mixedText?: { said: string; shown: string }
  typed: string | null
  setTyped: (value: string | null) => void
  emit: (value: number) => void
  onKeyDown: (event: ReactKeyboardEvent<HTMLInputElement>) => void
  onPointerDown: (event: ReactPointerEvent<HTMLInputElement>) => void
  onPointerMove: (event: ReactPointerEvent<HTMLInputElement>) => void
  onPointerUp: (event: ReactPointerEvent<HTMLInputElement>) => void
  onPointerCancel: (event: ReactPointerEvent<HTMLInputElement>) => void
  onFocus: () => void
  onBlur: () => void
}

function numberInputClass(
  grey: string | undefined,
  axis: NumberFieldProps['axis'],
  follows: boolean,
): string {
  return cn(
    'flex-1 touch-none',
    follows && 'text-muted',
    grey ?? 'cursor-ew-resize focus:cursor-text',
    axis && 'border-s-2',
    axis === 'x' && 'border-s-axis-x',
    axis === 'y' && 'border-s-axis-y',
    axis === 'z' && 'border-s-axis-z',
  )
}

function numberInput({
  shown,
  mixedText,
  typed,
  setTyped,
  emit,
  axis,
  scId,
  follows = false,
  ...props
}: NumberInputProps) {
  const grey = greyed(!!props.disabled, props.hint)
  return (
    <Input
      type="text"
      inputMode="decimal"
      role="spinbutton"
      aria-label={props.label}
      aria-valuenow={mixedText ? undefined : props.value}
      aria-valuetext={mixedText?.said ?? shown}
      placeholder={mixedText?.shown}
      aria-valuemin={props.min}
      aria-valuemax={props.max}
      value={typed ?? shown}
      onChange={event => {
        if (props.disabled) return
        const text = event.target.value
        setTyped(text)
        if (text.trim() !== '') emit(parseDecimal(text))
      }}
      onKeyDown={props.onKeyDown}
      readOnly={props.disabled}
      {...grey}
      onPointerDown={props.onPointerDown}
      onPointerMove={props.onPointerMove}
      onPointerUp={props.onPointerUp}
      onPointerCancel={props.onPointerCancel}
      onFocus={props.onFocus}
      onBlur={props.onBlur}
      data-sc={scId && fieldHandle(scId)}
      // While typed, the text is the person's own, whatever it followed before.
      className={numberInputClass(grey.className, axis, follows && typed === null)}
    />
  )
}
export function NumberField({
  label,
  value,
  min,
  max,
  step,
  onChange,
  onGestureStart,
  onGestureEnd,
  layout = 'row',
  axis,
  disabled,
  hint,
  scId,
  onReset,
  actions,
  mixed,
  unset,
  follows,
  exactTyping,
}: NumberFieldProps) {
  const drag = usePointerDrag<Drag>()
  const [typed, setTyped] = useState<string | null>(null)
  const { t, i18n } = useTranslation()
  const shown = mixed || unset ? '' : typingOf(value, i18n.language)
  const emit = (raw: number, typedNow = false): void => {
    if (!Number.isFinite(raw)) return
    const next = bound(raw, { min, max, step: typedNow && exactTyping ? undefined : step })
    if (next !== value || mixed || unset) onChange(next)
  }
  const startDrag = (event: ReactPointerEvent<Element>): void => {
    if (disabled || event.button !== PRIMARY_BUTTON) return
    drag.start(event, {
      x: event.clientX,
      from: value,
      last: value,
      scrubbing: false,
      fast: event.shiftKey,
    })
  }
  const onPointerMove = (event: ReactPointerEvent<Element>): void => {
    const started = drag.matching(event)
    if (!started) return
    if (!started.scrubbing) {
      if (Math.abs(event.clientX - started.x) < SCRUB_SLACK) return
      started.x = event.clientX
      started.scrubbing = true
      onGestureStart?.()
      return
    }
    if (event.shiftKey !== started.fast) {
      started.from = started.last
      started.x = event.clientX
      started.fast = event.shiftKey
    }
    const travelled = event.clientX - started.x
    const rate = (step ?? DEFAULT_STEP) * (started.fast ? FAST_MULTIPLIER : 1)
    const next = bound(started.from + travelled * rate, { min, max, step })
    if (next === started.last) return
    started.last = next
    onChange(next)
  }
  const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>): void => {
    const direction = event.key === 'ArrowUp' ? 1 : event.key === 'ArrowDown' ? -1 : 0
    // An unset field shows no value: stepping would write the hidden placeholder plus one.
    if (disabled || unset || direction === 0) return
    event.preventDefault()
    setTyped(null)
    emit(value + direction * (step ?? DEFAULT_STEP))
  }
  const endDrag = (event: ReactPointerEvent<Element>): void => {
    if (drag.end(event)?.scrubbing) onGestureEnd?.()
  }
  const endFieldDrag = (event: ReactPointerEvent<HTMLInputElement>): void => {
    if (event.button !== PRIMARY_BUTTON) return
    const scrubbed = drag.held()?.scrubbing === true
    const field = event.currentTarget
    endDrag(event)
    if (!scrubbed) field.focus()
  }
  return (
    <PropertyLine
      label={label}
      root="div"
      hint={hint}
      name={layout === 'row' ? 'column' : 'none'}
      // A name only names: the value is changed on the field, a press on its tooltip changes nothing.
      nameProps={{ hidden: true }}
      actions={
        layout === 'row' ? (
          <>
            {actions}
            <ResetButton onReset={disabled ? undefined : onReset} />
          </>
        ) : (
          false
        )
      }
    >
      {layout !== 'row' && (
        <span aria-hidden className="text-muted shrink-0">
          {label}
        </span>
      )}

      {numberInput({
        label,
        value,
        min,
        max,
        disabled,
        hint,
        axis,
        scId,
        follows,
        shown,
        // An axis of a folded vector is a few characters wide: the dash stands for the words.
        mixedText: mixed
          ? {
              said: t('details.multipleValues'),
              shown: t(layout === 'row' ? 'details.multipleValues' : 'details.multipleValuesShort'),
            }
          : unset
            ? { said: t('details.unset'), shown: t('details.unset') }
            : undefined,
        typed,
        setTyped,
        emit: typedValue => emit(typedValue, true),
        onKeyDown,
        onPointerMove,
        onPointerDown: event => {
          if (document.activeElement === event.currentTarget || event.button !== PRIMARY_BUTTON)
            return
          event.preventDefault()
          startDrag(event)
        },
        onPointerUp: endFieldDrag,
        onPointerCancel: endDrag,
        onFocus: () => {
          if (!disabled) onGestureStart?.()
        },
        onBlur: () => {
          setTyped(null)
          // Closed whether or not the field is greyed now: it may have been greyed while held.
          onGestureEnd?.()
        },
      })}
    </PropertyLine>
  )
}
