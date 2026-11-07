import type { ReactNode } from 'react'
import { createElement } from 'react'
import { useTranslation } from 'react-i18next'
import { resetTo } from '@/helpers/resetTo'
import { HINT_LEFT } from '@/helpers/tooltip'
import { ColorField } from '@/components/ColorField'
import { NumberField } from '@/components/NumberField'
import { SliderField } from '@/components/SliderField'
import { TextField } from '@/components/TextField'
import { SelectField } from '@/components/SelectField'
import { ToggleField } from '@/components/ToggleField'
import { VectorField } from '@/components/VectorField'
import { isVector3, type FieldValue, type PropertyField } from '@shared/domain/propertySpec'
import { EDIT_GESTURE } from '@/core/gesture'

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
  tip: Record<string, string> | undefined
  disabled: boolean
  onReset: (() => void) | undefined
  t: ReturnType<typeof useTranslation>['t']
}

function booleanControl(context: ControlContext) {
  const { field, label, onChange, scId, action, onReset, tip, disabled } = context
  if (typeof field.value !== 'boolean') return null
  return (
    <ToggleField
      label={label}
      value={field.value}
      mixed={field.mixed}
      onChange={onChange}
      scId={scId}
      hint={tip}
      disabled={disabled}
      actions={action}
      onReset={onReset}
    />
  )
}

function numericControl(context: ControlContext) {
  const { field, label, onChange, scId, action, onReset, tip, disabled } = context
  if (typeof field.value !== 'number') return null
  const spec = field.spec
  if (spec?.control === 'slider')
    return (
      <SliderField
        {...EDIT_GESTURE}
        label={label}
        value={field.value}
        mixed={field.mixed}
        min={spec.min}
        max={spec.max}
        step={spec.step}
        onChange={onChange}
        scId={scId}
        hint={tip}
        disabled={disabled}
        onReset={onReset}
        actions={action}
      />
    )
  const { min, max } = spec?.control === 'number' ? spec : {}
  return (
    <NumberField
      {...EDIT_GESTURE}
      label={label}
      value={field.value}
      mixed={field.mixed}
      unset={field.unset}
      min={min}
      max={max}
      step={spec?.control === 'number' ? spec.step : undefined}
      onChange={onChange}
      scId={scId}
      hint={tip}
      disabled={disabled}
      onReset={onReset}
      actions={action}
    />
  )
}

function vectorControl({ field, label, onChange, scId, tip, disabled }: ControlContext) {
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
      hint={tip}
      disabled={disabled}
      defaults={fallback && { x: fallback[0], y: fallback[1], z: fallback[2] }}
    />
  )
}

function stringControl(context: ControlContext) {
  const { field, label, onChange, scId, action, onReset, tip, disabled, t } = context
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
        hint={tip}
        disabled={disabled}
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
        hint={tip}
        disabled={disabled}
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
      hint={tip}
      disabled={disabled}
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
  const said = [blocked, hint].filter(Boolean).join(' ')
  const tip = said ? HINT_LEFT(said) : undefined
  const context = { ...props, scId, onReset, tip, disabled: blocked !== undefined, t }
  if (typeof value === 'boolean') return createElement(booleanControl, context)
  if (typeof value === 'number') return createElement(numericControl, context)
  if (isVector3(value)) return createElement(vectorControl, context)
  return createElement(stringControl, context)
}
