import { useTranslation } from 'react-i18next'
import { ColorField } from '@/components/ColorField'
import { NumberField } from '@/components/NumberField'
import { tipOf } from '@/components/fieldDisabled'
import { SelectField } from '@/components/SelectField'
import { TextField } from '@/components/TextField'
import { ToggleField } from '@/components/ToggleField'
import { type AxisValue, VectorField } from '@/components/VectorField'
import type { Vec3 } from '@/model/level'
import { EDIT_GESTURE, ownGesture } from '@/core/gesture'
import type { Point } from '@/engines/core/geometry'

/**
 * The Details panel's field kinds, over the studio's own fields. Each change is one undo step per
 * gesture: a drag or a scrub sends many changes under one `gesture` id the store merges.
 */

type Change<T> = (value: T) => void

const axes = ([x, y, z]: Vec3) => ({ x, y, z })

/** What every vector row is given: its name, its tip, its id, and why it is greyed, if it is. */
type RowBase = { label: string; scId: string; hint?: string; blocked?: string; step?: number }

/** A vector row over values `V` the shared field reads: `defaults` is what its resets put back. */
type RowOf<V extends AxisValue> = RowBase & {
  value: V
  onChange: Change<V>
  defaults?: V
  /** Offers the link that keeps the axes in proportion: a scale's, never a place's. */
  lockable?: boolean
}

/** The one row both kinds are: the shared field, its tip, its greying, one undo step a gesture. */
function VectorRow<V extends AxisValue>({ hint, blocked, step = 0.1, ...field }: RowOf<V>) {
  return (
    <VectorField
      {...EDIT_GESTURE}
      {...field}
      step={step}
      hint={tipOf(hint, blocked)}
      disabled={blocked !== undefined}
    />
  )
}

/** Three numbers on one row; `defaults` is what a fresh actor holds. */
export function Vec3Field({
  value,
  onChange,
  defaults,
  ...row
}: RowBase & { value: Vec3; onChange: Change<Vec3>; defaults?: Vec3 }) {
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
}: {
  label: string
  value: number
  onChange: Change<number>
  min?: number
  max?: number
  step?: number
  scId: string
  hint?: string
  /** Several actors edited together disagree here: « Multiple Values ». */
  mixed?: boolean
  /** What a fresh actor holds; the row's reset puts it back. */
  fallback?: number
  blocked?: string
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
      hint={tipOf(hint, blocked)}
      disabled={blocked !== undefined}
      min={min}
      max={max}
      step={step}
      scId={scId}
      onChange={onChange}
    />
  )
}

export function ColorRow({
  label,
  value,
  onChange,
  scId,
  hint,
  blocked,
}: {
  label: string
  value: string
  onChange: Change<string>
  scId: string
  hint?: string
  blocked?: string
}) {
  return (
    <ColorField
      {...EDIT_GESTURE}
      label={label}
      value={value}
      hint={tipOf(hint, blocked)}
      disabled={blocked !== undefined}
      scId={scId}
      onChange={onChange}
    />
  )
}

export function TextRow({
  label,
  value,
  onChange,
  scId,
  hint,
  blocked,
}: {
  label: string
  value: string
  onChange: Change<string>
  scId: string
  hint?: string
  blocked?: string
}) {
  return (
    <TextField
      {...EDIT_GESTURE}
      label={label}
      value={value}
      scId={scId}
      hint={tipOf(hint, blocked)}
      disabled={blocked !== undefined}
      onChange={onChange}
    />
  )
}

export function ToggleRow({
  label,
  value,
  onChange,
  scId,
  hint,
  blocked,
}: {
  label: string
  value: boolean
  onChange: Change<boolean>
  scId: string
  hint?: string
  blocked?: string
}) {
  return (
    <ToggleField
      label={label}
      value={value}
      hint={tipOf(hint, blocked)}
      scId={scId}
      onChange={ownGesture(onChange)}
      disabled={blocked !== undefined}
    />
  )
}

export function ChoiceRow<V extends string>({
  label,
  value,
  options,
  prefix,
  onChange,
  scId,
  hint,
  blocked,
}: {
  label: string
  value: V
  options: readonly V[]
  prefix: string
  onChange: Change<V>
  scId: string
  hint?: string
  blocked?: string
}) {
  const { t } = useTranslation()
  return (
    <SelectField<V>
      label={label}
      value={value}
      options={options.map(option => ({ value: option, label: t(`${prefix}.${option}`) }))}
      hint={tipOf(hint, blocked)}
      disabled={blocked !== undefined}
      scId={scId}
      onChange={ownGesture(onChange)}
    />
  )
}
