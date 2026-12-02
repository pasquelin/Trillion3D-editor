import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from '@/helpers/cn'
import { isComposing } from '@/helpers/composition'
import { parseDecimal } from '@/helpers/format'
import { HINT_LEFT } from '@/helpers/tooltip'
import { SLIDER_KEYS, SLIDER_TYPING_KEYS } from '@/helpers/typing'
import { usePointerDrag } from '@/hooks/usePointerDrag'
import { bound, clamp, lerp, percentIn, type NumericBounds } from '@shared/numeric'
import { FAST_MULTIPLIER, PRIMARY_BUTTON, SCRUB_SLACK } from './NumberField'
import { readingWithTip, typingOf } from './Readout'
import { fieldHandle } from './scHandle'
import { holdGesture } from './SliderTrack'
import { FIELD_BOX, type GestureProps } from './styles'

/** One value the box shows and sets. */
type SliderEnd = {
  value: number
  /** What a screen reader calls it: the row's name, or « from » and « to » for a span's ends. */
  label: string
  /** The handle a script drives this end by, a span's end having already added its own word. */
  scId?: string
  /** Handed a value already on the step and inside the ends, and only while the box acts. */
  onChange: (value: number) => void
}

export type SliderBoxProps = GestureProps & {
  /** One end for a value, the fill running from `min` to it; two for a span, the fill between. */
  ends: readonly [SliderEnd] | readonly [SliderEnd, SliderEnd]
  min: number
  max: number
  step: number
  /** « Multiple Values »: a dash for the value, no fill; a drag or a typed value sets them all. */
  mixed?: boolean
  /** Greyed by what holds it (`SliderFieldShell`): no drag, no key, no typing is taken. */
  disabled?: boolean
}

type Press = {
  x: number
  /** The end the press landed on, which a click types into. */
  pressed: number
  /** The end the drag moves, chosen at its first move. */
  end: number | null
  moved: boolean
  /** Where the box runs from and to, and which way: read once at the press, not at every move. */
  start: number
  width: number
  rtl: boolean
}

/** What an arrow or a page key moves by, in steps; Home and End go to the ends. */
const STEPS: Readonly<Record<string, number>> = {
  ArrowRight: 1,
  ArrowUp: 1,
  ArrowLeft: -1,
  ArrowDown: -1,
  PageUp: FAST_MULTIPLIER,
  PageDown: -FAST_MULTIPLIER,
}

const isRtl = (element: Element): boolean => getComputedStyle(element).direction === 'rtl'

/** The value a key moves to from `value`, or null for a key that moves nothing. */
function keyed(
  event: ReactKeyboardEvent<HTMLElement>,
  value: number,
  bounds: Required<NumericBounds>,
): number | null {
  if (event.key === 'Home') return bounds.min
  if (event.key === 'End') return bounds.max
  const steps = STEPS[event.key]
  if (steps === undefined) return null
  // Left and right are the box's sides: the fill grows from the start edge, so in a right-to-left
  // row the left arrow is the one that grows it.
  const sideways = event.key === 'ArrowLeft' || event.key === 'ArrowRight'
  const side = sideways && isRtl(event.currentTarget) ? -1 : 1
  const fast = event.shiftKey && Math.abs(steps) === 1 ? FAST_MULTIPLIER : 1
  return bound(value + steps * side * fast * bounds.step, bounds)
}

/**
 * The text field an end turns into on a click, its value selected: Enter writes, Escape gives
 * up, leaving it writes. Bare, inside the box it stands in: the box is already the field's.
 */
function SliderTyping({
  label,
  scId,
  text,
  onDone,
}: {
  label: string
  scId?: string
  text: string
  onDone: (text: string | null, byKey: boolean) => void
}) {
  // Enter and Escape unmount the field, and a browser may blur it on the way out: once only.
  const settled = useRef(false)
  const done = (typed: string | null, byKey: boolean): void => {
    if (settled.current) return
    settled.current = true
    onDone(typed, byKey)
  }
  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label={label}
      data-sc={scId && fieldHandle(scId)}
      defaultValue={text}
      autoFocus
      onFocus={event => event.currentTarget.select()}
      onKeyDown={event => {
        // The Enter that picks a word of an input method is that method's, not the field's.
        if (isComposing(event)) return
        if (event.key === 'Enter') {
          event.preventDefault()
          done(event.currentTarget.value, true)
        } else if (event.key === 'Escape') {
          // Given up here, never a flyout around the row closed by the same key.
          event.preventDefault()
          event.stopPropagation()
          done(null, true)
        }
      }}
      onBlur={event => done(event.currentTarget.value, false)}
      className="relative min-w-0 flex-1 cursor-text select-text"
    />
  )
}

/**
 * A slider row's control: ONE box, the box a text field is drawn in (`FIELD_BOX`), holding the
 * value as text and, behind it, a lighter fill from the start edge to the value's share — the
 * fill is the slider. A drag anywhere in the box puts the value where the pointer stands; a click
 * without moving types it; the arrows step it. A span's two ends share one box, the fill between.
 *
 * Each end is the `role="slider"` a screen reader and a script find; the box only holds them,
 * takes the presses and wears the focus ring when one of them has the focus.
 */
export function SliderBox({
  ends,
  min,
  max,
  step,
  mixed,
  disabled,
  onGestureStart,
  onGestureEnd,
}: SliderBoxProps) {
  const { t, i18n } = useTranslation()
  const sliders = useRef<(HTMLSpanElement | null)[]>([])
  const drag = usePointerDrag<Press>()
  const [editing, setEditing] = useState<number | null>(null)
  // The end to hand the focus back to once its field closes by a key, not by a click elsewhere.
  const refocus = useRef<number | null>(null)
  // A run of key presses open as one gesture, closed by its key-up or by the focus leaving first.
  const keyRun = useRef(false)
  const bounds = { min, max, step }

  const closeKeyRun = (): void => {
    if (!keyRun.current) return
    keyRun.current = false
    onGestureEnd?.()
  }

  useEffect(() => {
    if (editing !== null || refocus.current === null) return
    sliders.current[refocus.current]?.focus()
    refocus.current = null
  }, [editing])

  const write = (index: number, next: number): void => {
    const end = ends[index]
    if (disabled || !end || (next === end.value && !mixed)) return
    end.onChange(next)
  }

  /** The value where the pointer stands across the box, measured from its start edge. */
  const valueAt = (clientX: number, { start, width, rtl }: Press): number | null => {
    if (!(width > 0)) return null
    const along = rtl ? start - clientX : clientX - start
    return bound(lerp(min, max, clamp(along / width, 0, 1)), bounds)
  }

  /**
   * The end a drag moves: the nearest to where it first went; at a tie, the side the pointer went
   * to — not the value's, which a coarse notch can round back onto the point where the ends meet.
   */
  const endFor = (value: number, lower: boolean): number => {
    const [low, high] = ends
    if (!high) return 0
    const toLow = Math.abs(value - low.value)
    const toHigh = Math.abs(value - high.value)
    if (toLow !== toHigh) return toLow < toHigh ? 0 : 1
    return lower ? 0 : 1
  }

  const endUnder = (target: EventTarget): number =>
    Math.max(
      0,
      sliders.current.findIndex(end => target instanceof Node && end?.contains(target)),
    )

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (disabled || editing !== null || event.button !== PRIMARY_BUTTON) return
    // One drag at a time: a second finger or a pen would reopen the gesture under the first,
    // whose value would then be shown and never written.
    if (drag.held()) return
    // The press is the box's: no text selected under a drag, the focus put by hand on its end.
    event.preventDefault()
    const pressed = endUnder(event.target)
    sliders.current[pressed]?.focus({ preventScroll: true })
    const rtl = isRtl(event.currentTarget)
    const rect = event.currentTarget.getBoundingClientRect()
    const start = rtl ? rect.right : rect.left
    drag.start(event, {
      x: event.clientX,
      pressed,
      end: null,
      moved: false,
      start,
      width: rect.width,
      rtl,
    })
    holdGesture({ onGestureStart, onGestureEnd })
  }

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const held = drag.matching(event)
    if (!held) return
    if (!held.moved) {
      if (Math.abs(event.clientX - held.x) < SCRUB_SLACK) return
      held.moved = true
    }
    const next = valueAt(event.clientX, held)
    if (next === null) return
    const went = event.clientX - held.x
    held.end ??= endFor(next, held.rtl ? went > 0 : went < 0)
    write(held.end, next)
  }

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const held = drag.end(event)
    if (held && !held.moved && !disabled) setEditing(held.pressed)
  }

  const typed = (index: number, text: string | null, byKey: boolean): void => {
    setEditing(null)
    if (byKey) refocus.current = index
    if (disabled || text === null || text.trim() === '') return
    const raw = parseDecimal(text)
    if (!Number.isFinite(raw)) return
    // One gesture, as one arrow is: one undo step, one write.
    onGestureStart?.()
    write(index, bound(raw, bounds))
    onGestureEnd?.()
  }

  const [low, high] = ends
  const share = (value: number): number => clamp(percentIn(value, min, max), 0, 100)
  const from = share(high ? low.value : min)
  const to = share((high ?? low).value)

  return (
    <div
      data-slider-box=""
      className={cn(
        FIELD_BOX,
        'relative touch-none overflow-hidden tabular-nums select-none',
        disabled ? 'cursor-[inherit]' : 'cursor-ew-resize',
      )}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={event => void drag.end(event)}
      // A capture the platform took back without a release: the box takes presses again.
      onLostPointerCapture={event => {
        if (drag.matching(event)) drag.cancel()
      }}
    >
      {!mixed && (
        <span
          aria-hidden
          data-slider-fill=""
          className="bg-elevated pointer-events-none absolute inset-y-0"
          style={{ insetInlineStart: `${from}%`, inlineSize: `${Math.max(0, to - from)}%` }}
        />
      )}
      {ends.map((end, index) => {
        const key = `end-${index}`
        if (editing === index)
          return (
            <SliderTyping
              key={key}
              label={end.label}
              scId={end.scId}
              text={mixed ? '' : typingOf(end.value, i18n.language)}
              onDone={(text, byKey) => typed(index, text, byKey)}
            />
          )
        const reading = mixed ? null : readingWithTip(end.value, i18n.language)
        return (
          <span
            key={key}
            ref={element => {
              sliders.current[index] = element
            }}
            role="slider"
            tabIndex={0}
            aria-label={end.label}
            aria-valuemin={min}
            aria-valuemax={max}
            aria-valuenow={reading ? end.value : undefined}
            // The whole value: a screen reader has no tooltip to give it what the rounding cut.
            aria-valuetext={reading ? reading.exact : t('details.multipleValues')}
            data-sc={end.scId && fieldHandle(end.scId)}
            onKeyDown={event => {
              if (disabled) return
              if (SLIDER_TYPING_KEYS.has(event.key)) {
                event.preventDefault()
                setEditing(index)
                return
              }
              const next = keyed(event, end.value, bounds)
              if (next === null) return
              event.preventDefault()
              // Opened once per run: `beginGesture` rearms the merge target, so a held arrow would
              // cost one undo entry per repeat instead of one for the whole run.
              if (!keyRun.current) {
                keyRun.current = true
                onGestureStart?.()
              }
              write(index, next)
            }}
            onKeyUp={event => {
              if (SLIDER_KEYS.has(event.key)) closeKeyRun()
            }}
            onBlur={closeKeyRun}
            className={cn('relative min-w-0 flex-1 truncate outline-none', index > 0 && 'text-end')}
          >
            {reading ? (
              <span {...reading.tip}>{reading.shown}</span>
            ) : (
              <span {...HINT_LEFT(t('details.multipleValues'))} className="text-muted">
                {t('details.multipleValuesShort')}
              </span>
            )}
          </span>
        )
      })}
    </div>
  )
}
