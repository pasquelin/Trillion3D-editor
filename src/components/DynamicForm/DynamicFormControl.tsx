import { mdiDiceMultipleOutline } from '@mdi/js'
import { memo, useState } from 'react'
import { useController, type Control } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import type { FieldDescriptor } from '@shared/domain/model'
import { bound } from '@shared/numeric'
import {
  blankToUndefined,
  fieldDefault,
  isNumeric,
  randomSeed,
  type FormValues,
} from '@/helpers/dynamicForm'
import { cn } from '@/helpers/cn'
import { parseDecimal } from '@/helpers/format'
import { sameValues } from '@/helpers/objects'
import { HINT_LEFT, TIP_LEFT } from '@/helpers/tooltip'
import { useModelText } from '@/hooks/useModelText'
import { ColorField } from '../ColorField'
import { NumberField } from '../NumberField'
import { PropertyRow } from '../PropertyRow'
import { ResetButton } from '../ResetButton'
import { SelectField } from '../SelectField'
import { TextArea } from '../TextArea'
import { TextField } from '../TextField'
import { ToggleField } from '../ToggleField'
import { ToolButton } from '../ToolButton'
import { fieldHandle } from '../scHandle'
import { FIELD_HELP, TONE_TEXT, UNCHOSEN } from '../styles'
import { DynamicFormFile } from './DynamicFormFile'

type DynamicFormControlProps = {
  field: FieldDescriptor
  control: Control<FormValues>
}

/** One field, as the row the editor draws for its kind — what Details and the settings draw. */
export type FieldRow = {
  field: FieldDescriptor
  /** What the model calls it. */
  name: string
  /** That name, starred where the model requires the field. */
  label: string
  /** The model's own explanation, where a control has nowhere to wear it as a tooltip. */
  help?: string
  /** The same explanation on the name, the row's tooltip. */
  hint?: Record<string, string>
  scId: string
  value: unknown
  set: (value: unknown) => void
  onBlur: () => void
  /** Back to the field's default; absent where it already stands there. */
  onReset?: () => void
}

/**
 * A field of the model's form, wired to the form by its own controller: an edit redraws this row
 * and no other.
 */
export const DynamicFormControl = memo(function DynamicFormControl({
  field,
  control,
}: DynamicFormControlProps) {
  const { t } = useTranslation()
  const say = useModelText()
  const { field: input, fieldState } = useController({ name: field.key, control })
  const fallback = fieldDefault(field)
  const name = say(field.label)
  const help = field.help && say(field.help)
  const row: FieldRow = {
    field,
    name,
    // A property line has no slot for a required mark: the star is part of its name.
    label: field.required ? `${name} *` : name,
    help,
    hint: help ? HINT_LEFT(help) : undefined,
    scId: `generation.${field.key}`,
    value: input.value,
    set: input.onChange,
    onBlur: input.onBlur,
    onReset: sameValues(blankToUndefined(input.value), blankToUndefined(fallback))
      ? undefined
      : () => input.onChange(fallback),
  }

  return (
    <>
      {editorOf(row)}
      {fieldState.error && (
        <span role="alert" className={cn(TONE_TEXT.danger, 'text-tiny')}>
          {t('errors.invalidValue')}
        </span>
      )}
    </>
  )
})

function editorOf(row: FieldRow) {
  const { field } = row
  if (field.kind === 'longText') return <LongText {...row} />
  if (field.kind === 'image' || field.kind === 'mesh') return <DynamicFormFile {...row} />
  if (isNumeric(field.kind)) return <NumberRow {...row} />
  if (field.kind === 'boolean')
    return (
      <ToggleField
        label={row.label}
        hint={row.hint}
        scId={row.scId}
        value={row.value === true}
        onChange={row.set}
        onReset={row.onReset}
      />
    )
  if (field.kind === 'color')
    return (
      <ColorField
        label={row.label}
        hint={row.hint}
        scId={row.scId}
        // `#rrggbb`, as the swatch writes it: the API's schema declares no format of its own.
        value={typeof row.value === 'string' ? row.value : ''}
        onChange={row.set}
        onGestureEnd={row.onBlur}
        onReset={row.onReset}
      />
    )
  if ((field.kind === 'choice' || field.kind === 'task') && field.options?.length)
    return <Choice {...row} options={field.options} />
  return (
    <TextField
      label={row.label}
      hint={row.hint}
      scId={row.scId}
      value={textOf(row.value)}
      onChange={row.set}
      onGestureEnd={row.onBlur}
      onReset={row.onReset}
    />
  )
}

/** A value a text field can show: a preset may carry a number where the model asks for text. */
function textOf(value: unknown): string {
  if (typeof value === 'string') return value
  return typeof value === 'number' || typeof value === 'boolean' ? String(value) : ''
}

function Choice({
  label,
  hint,
  scId,
  value,
  set,
  onReset,
  options,
}: FieldRow & { options: NonNullable<FieldDescriptor['options']> }) {
  const say = useModelText()
  return (
    <SelectField<string>
      label={label}
      hint={hint}
      scId={scId}
      value={typeof value === 'string' && value !== '' ? value : null}
      unnamedLabel={UNCHOSEN}
      options={options.map(option => ({ value: option.value, label: say(option.label) }))}
      onChange={set}
      actions={<ResetButton onReset={onReset} />}
    />
  )
}

/**
 * Several lines — a prompt, the case a property row stacks for: too wide for the name's column, so
 * its name stands above it and, with no name to wear as a tooltip, its explanation under it.
 */
function LongText({ field, name, label, help, scId, value, set, onBlur }: FieldRow) {
  return (
    <>
      <PropertyRow label={label} shape="stacked">
        <TextArea
          // Named here: a stacked property row draws its name as text, bound to nothing.
          aria-label={name}
          aria-required={field.required || undefined}
          data-sc={fieldHandle(scId)}
          rows={4}
          value={textOf(value)}
          onChange={event => set(event.target.value)}
          onBlur={onBlur}
        />
      </PropertyRow>
      {help && <span className={FIELD_HELP}>{help}</span>}
    </>
  )
}

/**
 * A number, and a seed with its dice. Unset — the model then decides, or a seed draws one — it is
 * typed as text, since a number field always shows a number: held by the form from the first digit
 * (Enter submits without leaving the field), kept in bounds as a number field keeps it, and drawn
 * as one once the field is left. Not on the first digit: the swap would take the caret with it.
 */
function NumberRow({ field, label, hint, scId, value, set, onBlur, onReset }: FieldRow) {
  const { t } = useTranslation()
  const [typed, setTyped] = useState<string | null>(null)
  const bounds = {
    min: field.min,
    max: field.max,
    step: field.step ?? (field.kind === 'number' ? undefined : 1),
  }
  const dice = field.kind === 'seed' && (
    <ToolButton
      icon={mdiDiceMultipleOutline}
      label={t('generation.randomSeed')}
      description={t('generation.randomSeedHint')}
      tooltip={TIP_LEFT}
      variant="header"
      onClick={() => set(randomSeed())}
    />
  )
  if (typed === null && typeof value === 'number' && Number.isFinite(value))
    return (
      <NumberField
        label={label}
        hint={hint}
        scId={scId}
        value={value}
        {...bounds}
        onChange={set}
        onGestureEnd={onBlur}
        onReset={onReset}
        actions={dice}
      />
    )

  return (
    <TextField
      label={label}
      hint={hint}
      scId={scId}
      value={typed ?? ''}
      onChange={text => {
        setTyped(text)
        const number = parseDecimal(text)
        set(text.trim() !== '' && Number.isFinite(number) ? bound(number, bounds) : '')
      }}
      onGestureEnd={() => {
        setTyped(null)
        onBlur()
      }}
      actions={dice}
    />
  )
}
