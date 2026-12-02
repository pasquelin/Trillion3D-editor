import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ColorField } from './ColorField'
import { UNCHOSEN } from './panelStyles'
import { NumberField } from './NumberField'
import { rowState } from './fieldDisabled'
import { SelectField, type SelectFieldProps } from './SelectField'
import { choicesOf, type KeyPrefix } from './unionChoices'
import { TextField } from './TextField'
import { ToggleField } from './ToggleField'
import { type AxisValue, VectorField } from './VectorField'
import type { Vec3 } from '@/model/level'
import { EDIT_GESTURE, ownGesture } from '@/core/gesture'
import type { Point } from '@/engines/core/geometry'

/**
 * The rows every panel draws a property with, over the studio's own fields: a name, a tip, a
 * reason when greyed. Each change is one undo step per gesture: a drag or a scrub sends many
 * changes under one `gesture` id the store merges.
 */

type Change<T> = (value: T) => void

const axes = ([x, y, z]: Vec3) => ({ x, y, z })

/** What every row is given: its name, its tip, its id, why it is greyed if it is, its step. */
type RowBase = { label: string; scId: string; hint?: string; blocked?: string; step?: number }

/** A row over one value that takes no step. */
type ValueRow<T> = Omit<RowBase, 'step'> & { value: T; onChange: Change<T> }

/** A vector row over values `V` the shared field reads: `defaults` is what its resets put back. */
type RowOf<V extends AxisValue> = RowBase & {
  value: V
  onChange: Change<V>
  defaults?: V
  /** Offers the link that keeps the axes in proportion: a scale's, never a place's. */
  lockable?: boolean
  /** A button the row ends with, before its reset: what removes it from its list. */
  actions?: ReactNode
}

/** The one row both kinds are: the shared field, its tip, its greying, one undo step a gesture. */
function VectorRow<V extends AxisValue>({ hint, blocked, step = 0.1, ...field }: RowOf<V>) {
  return <VectorField {...EDIT_GESTURE} {...field} step={step} {...rowState(hint, blocked)} />
}

/** Three numbers on one row; `defaults` is what a fresh actor holds. */
export function Vec3Field({
  value,
  onChange,
  defaults,
  ...row
}: RowBase & { value: Vec3; onChange: Change<Vec3>; defaults?: Vec3; actions?: ReactNode }) {
  return (
    <VectorRow
      {...row}
      value={axes(value)}
      defaults={defaults && axes(defaults)}
      onChange={next => onChange([next.x, next.y, next.z])}
    />
  )
}

/** Two numbers on one row — a place or a scale in a plane — each axis in its colour, as in 3D. */
export const Vec2Field = VectorRow<Point>

export function NumberRow({
  label,
  value,
  onChange,
  min,
  max,
  step = 0.1,
  scId,
  hint,
  mixed,
  fallback,
  blocked,
}: RowBase & {
  value: number
  onChange: Change<number>
  min?: number
  max?: number
  /** Several actors edited together disagree here: « Multiple Values ». */
  mixed?: boolean
  /** What a fresh actor holds; the row's reset puts it back. */
  fallback?: number
}) {
  return (
    <NumberField
      {...EDIT_GESTURE}
      label={label}
      value={value}
      mixed={mixed}
      onReset={
        fallback === undefined || (value === fallback && !mixed)
          ? undefined
          : () => onChange(fallback)
      }
      {...rowState(hint, blocked)}
      min={min}
      max={max}
      step={step}
      scId={scId}
      onChange={onChange}
    />
  )
}

export function ColorRow({ hint, blocked, ...field }: ValueRow<string>) {
  return <ColorField {...EDIT_GESTURE} {...field} {...rowState(hint, blocked)} />
}

export function TextRow({ hint, blocked, ...field }: ValueRow<string>) {
  return <TextField {...EDIT_GESTURE} {...field} {...rowState(hint, blocked)} />
}

export function ToggleRow({ label, value, onChange, scId, hint, blocked }: ValueRow<boolean>) {
  return (
    <ToggleField
      label={label}
      value={value}
      {...rowState(hint, blocked)}
      scId={scId}
      onChange={ownGesture(onChange)}
    />
  )
}

/**
 * A choice over a union, its words read under `prefix` (`choicesOf`), each pick its own undo step.
 * Where the values do different things (`explained`), a native list has nowhere to put a sentence
 * per entry, so the tooltip says what the row is, then what the value in hand does. A value it
 * does not list (an older file's, one only an agent gives) is kept and reads « — ».
 */
export function ChoiceRow<V extends string>({
  label,
  value,
  mixed,
  options,
  prefix,
  onChange,
  scId,
  hint,
  blocked,
  explained,
  waiting,
  glyphs,
  resettable,
  onReset,
}: ValueRow<V> & {
  /** Several edited together disagree here: « Multiple Values », and no value's tip. */
  mixed?: boolean
  options: readonly V[]
  /** Where the words live: `gui.fits.` holds `cover` and `coverHint`. */
  prefix: KeyPrefix
  /** The tooltip goes on with the value's own `…Hint` after the row's. */
  explained?: boolean
  /** Values listed but not to be picked, yet or ever: the row's `hint` says why. */
  waiting?: readonly V[]
  /** The glyph of each value, worn in the glyph's column over the list's own (`glyphOf`). */
  glyphs?: Readonly<Record<V, string>>
} & Pick<SelectFieldProps<V>, 'resettable' | 'onReset'>) {
  const { t } = useTranslation()
  const choices = choicesOf(options, prefix, t)
  const said = explained && !mixed && options.includes(value) ? choices.hintOf(value) : undefined
  return (
    <SelectField<V>
      label={label}
      value={mixed ? null : value}
      unnamedLabel={mixed ? t('details.multipleValues') : UNCHOSEN}
      options={
        waiting
          ? choices.options.map(option => ({
              ...option,
              disabled: waiting.includes(option.value),
            }))
          : choices.options
      }
      {...rowState([hint, said].filter(Boolean).join(' '), blocked)}
      scId={scId}
      resettable={resettable}
      onReset={onReset}
      // The value held, offered or not; the leading one's while several disagree, which the
      // select draws quiet.
      glyphOf={glyphs && (held => glyphs[held ?? value])}
      onChange={ownGesture(onChange)}
    />
  )
}
