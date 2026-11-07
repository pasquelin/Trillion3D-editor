import { useTranslation } from 'react-i18next'
import { ColorField } from '@/components/ColorField'
import { NumberField } from '@/components/NumberField'
import { tipOf } from '@/components/fieldDisabled'
import { SelectField } from '@/components/SelectField'
import { TextField } from '@/components/TextField'
import { ToggleField } from '@/components/ToggleField'
import { VectorField } from '@/components/VectorField'
import type { Vec3 } from '@/model/level'
import { EDIT_GESTURE, inEditGesture, newEditGesture } from '@/core/gesture'

/**
 * The Details panel's field kinds, over the studio's own fields. Each change is one undo step per
 * gesture: a drag or a scrub sends many changes under one `gesture` id the store merges.
 */

type Change<T> = (value: T) => void

const axes = ([x, y, z]: Vec3) => ({ x, y, z })

/**
 * A switch or a choice has no drag to hold: left alone, two of them in a row would merge into one
 * undo step. Each change is a gesture of its own.
 */
const discrete =
  <T,>(onChange: Change<T>): Change<T> =>
  value =>
    inEditGesture(newEditGesture(), () => onChange(value))

/** Three numbers on one row. */
export function Vec3Field({
  label,
  value,
  onChange,
  step = 0.1,
  scId,
  hint,
  defaults,
  blocked,
}: {
  label: string
  value: Vec3
  onChange: Change<Vec3>
  step?: number
  scId: string
  hint?: string
  /** What a fresh actor holds: each axis and the whole row reset to it. */
  defaults?: Vec3
  blocked?: string
}) {
  return (
    <VectorField
      {...EDIT_GESTURE}
      label={label}
      value={axes(value)}
      defaults={defaults && axes(defaults)}
      hint={tipOf(hint, blocked)}
      disabled={blocked !== undefined}
      step={step}
      scId={scId}
      onChange={next => onChange([next.x, next.y, next.z ?? value[2]])}
    />
  )
}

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
      onChange={discrete(onChange)}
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
      onChange={discrete(onChange)}
    />
  )
}
