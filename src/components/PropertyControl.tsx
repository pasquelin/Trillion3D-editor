import type { ReactNode } from 'react'
import { createElement } from 'react'
import { useTranslation } from 'react-i18next'
import { resetTo } from '@/helpers/resetTo'
import { ColorField } from '@/components/ColorField'
import { NumberField } from '@/components/NumberField'
import { SliderField } from '@/components/SliderField'
import { TextField } from '@/components/TextField'
import { SelectField } from '@/components/SelectField'
import { ToggleField } from '@/components/ToggleField'
import { VectorField } from '@/components/VectorField'
import { rowState } from '@/components/fieldDisabled'
import { isVector3, type FieldValue, type PropertyField } from '@shared/domain/propertySpec'
import { EDIT_GESTURE } from '@/core/gesture'
import { useWriteOnRelease } from '@/hooks/useWriteOnRelease'

/**
 * One field of a descriptor, drawn by the control its spec names — the studio's
 * `PropertyControl`, plus the sentence that explains the field (`hint`), which every row of the
 * editor's Details panel carries.
 */
export type PropertyControlProps = {
  field: PropertyField
  label: string
  /** What the field does, in one sentence: its tooltip, never a copy of its label. */
  hint?: string
  /** What to turn on first, where it waits on another option: greyed, taking no change. */
  blocked?: string
  onChange: (value: FieldValue) => void
  /** Takes the value of an `optional` field away: what its reset does. */
  onClear?: () => void
  section: string
  action?: ReactNode
}

type ControlContext = PropertyControlProps & {
  scId: string
  /** The tooltip and the grey, spread on the control (`rowState`). */
  state: ReturnType<typeof rowState>
  onReset: (() => void) | undefined
  t: ReturnType<typeof useTranslation>['t']
}

function booleanControl(context: ControlContext) {
  const { field, label, onChange, scId, action, onReset, state } = context
  if (typeof field.value !== 'boolean') return null
  return (
    <ToggleField
      label={label}
      value={field.value}
      mixed={field.mixed}
      onChange={onChange}
      scId={scId}
      {...state}
      actions={action}
      onReset={onReset}
    />
  )
}

/** What a number's field writes through: each step in the gesture's undo step, or on release. */
type NumberWrites = {
  value: number
  onChange: (value: number) => void
  onGestureStart: () => void
  onGestureEnd: () => void
}

/** A number's field, a slider where its spec says so, writing through `writes`. */
function numberField(context: ControlContext, writes: NumberWrites) {
  const { field, label, scId, action, onReset, state } = context
  const spec = field.spec
  if (spec?.control === 'slider')
    return (
      <SliderField
        {...writes}
        label={label}
        mixed={field.mixed}
        min={spec.min}
        max={spec.max}
        step={spec.step}
        scId={scId}
        {...state}
        onReset={onReset}
        actions={action}
      />
    )
  const { min, max } = spec?.control === 'number' ? spec : {}
  return (
    <NumberField
      {...writes}
      label={label}
      mixed={field.mixed}
      unset={field.unset}
      min={min}
      max={max}
      step={spec?.control === 'number' ? spec.step : undefined}
      scId={scId}
      {...state}
      onReset={onReset}
      actions={action}
    />
  )
}

/** A number written once its drag ends (`PropertyField.onRelease`), shown live meanwhile. */
function ReleasedNumber({ value, context }: { value: number; context: ControlContext }) {
  return numberField(context, useWriteOnRelease(value, context.onChange))
}

function numericControl(context: ControlContext) {
  const { field, onChange } = context
  if (typeof field.value !== 'number') return null
  if (field.onRelease) return <ReleasedNumber value={field.value} context={context} />
  return numberField(context, { ...EDIT_GESTURE, value: field.value, onChange })
}

function vectorControl({ field, label, onChange, scId, state }: ControlContext) {
  if (!isVector3(field.value)) return null
  const [x, y, z] = field.value
  const fallback = isVector3(field.fallback) ? field.fallback : undefined
  return (
    <VectorField
      {...EDIT_GESTURE}
      label={label}
      value={{ x, y, z }}
      step={field.spec?.control === 'vector3' ? field.spec.step : undefined}
      onChange={next => onChange([next.x, next.y, next.z ?? z])}
      scId={scId}
      {...state}
      defaults={fallback && { x: fallback[0], y: fallback[1], z: fallback[2] }}
    />
  )
}

function stringControl(context: ControlContext) {
  const { field, label, onChange, scId, action, onReset, state, t } = context
  const { value, spec } = field
  if (typeof value !== 'string') return null
  if (spec?.control === 'choice')
    return (
      <SelectField
        label={label}
        // The combo names no choice where the actors edited together disagree.
        value={field.mixed ? null : value}
        unnamedLabel={field.mixed ? t('details.multipleValues') : undefined}
        options={spec.options.map(option => ({
          value: option,
          label: t(`${spec.labelPrefix}${option}`, option),
        }))}
        onChange={onChange}
        scId={scId}
        {...state}
        actions={action}
      />
    )
  if (spec?.control === 'color' || value.startsWith('#'))
    return (
      <ColorField
        {...EDIT_GESTURE}
        label={label}
        value={value}
        mixed={field.mixed}
        onChange={onChange}
        scId={scId}
        {...state}
        onReset={onReset}
        actions={action}
      />
    )
  return (
    <TextField
      {...EDIT_GESTURE}
      label={label}
      value={value}
      mixed={field.mixed}
      onChange={onChange}
      scId={scId}
      {...state}
      onReset={onReset}
      actions={action}
    />
  )
}

export function PropertyControl(props: PropertyControlProps) {
  const { field, onChange, section, hint, blocked } = props
  const { t } = useTranslation()
  const { value, fallback } = field
  const scId = `${section}.${field.name}`
  const onReset = field.optional
    ? field.unset || !props.onClear
      ? undefined
      : props.onClear
    : resetTo(value, fallback, onChange)
  const context = { ...props, scId, onReset, state: rowState(hint, blocked), t }
  if (typeof value === 'boolean') return createElement(booleanControl, context)
  if (typeof value === 'number') return createElement(numericControl, context)
  if (isVector3(value)) return createElement(vectorControl, context)
  return createElement(stringControl, context)
}
