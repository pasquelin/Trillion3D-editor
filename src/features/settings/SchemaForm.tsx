import { memo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ColorField } from '@/components/ColorField'
import { PropertyClipboard, type ClipboardField } from '@/components/PropertyClipboard'
import { NumberField } from '@/components/NumberField'
import { UNCHOSEN } from '@/components/panelStyles'
import { PropertySection } from '@/components/PropertySection'
import { SelectField } from '@/components/SelectField'
import { SliderField } from '@/components/SliderField'
import { TextField } from '@/components/TextField'
import { ToggleField } from '@/components/ToggleField'
import { tipOf } from '@/components/fieldDisabled'
import { VectorField } from '@/components/VectorField'
import type { FieldSchema } from '@/engine/engineSchema'
import { parseDecimal } from '@/helpers/format'
import { isPlainRecord } from '@shared/guards'
import { hexToLinear } from '@shared/color'
import { colourFromLinearRgb } from '@shared/domain/color'
import { snap, withinBounds } from '@shared/numeric'
import { DEG, TO_DEGREES } from '@shared/vec3'
import { withField } from '@shared/collections'
import { EDIT_GESTURE } from '@/core/gesture'
import { fieldSearchText } from './fieldSearch'
import {
  childScope,
  fieldChannel,
  fieldChoice,
  fieldChoiceHint,
  fieldHint,
  fieldLabel,
  fieldWords,
  type FieldWords,
} from './fieldWords'
import { controlOf, simpleOf, type ControlRules } from './schemaControl'

/**
 * Any JSON-schema object as the studio's property rows: what draws every engine setting, the
 * compiler's options and the engine fields of an actor. A field's value is the override set,
 * else its default; resetting a field sends `null` (back to the engine's default).
 */
export type SchemaFormProps = {
  fields: Record<string, FieldSchema>
  values: Record<string, unknown>
  onChange: (field: string, value: unknown) => void
  /**
   * A row's Paste, where it is not a change like another: over several actors a value pasted is
   * set whole on each, where a change carries only what moved. `onChange` without it.
   */
  onPaste?: (field: string, value: unknown) => void
  scId: string
  /** Only the fields whose words, on screen or the engine's, hold it (folded for search). */
  filter?: string
  /** Where the fields' names and explanations live in the bundle; else the engine's own. */
  words?: FieldWords
  /** The fields on which several actors edited together disagree: « Multiple Values ». */
  mixed?: ReadonlySet<string>
  /**
   * The fields that wait on another option, each with the sentence saying what to turn on first:
   * greyed, taking no change, the sentence opening their tooltip.
   */
  blocked?: Readonly<Record<string, string>>
}

export const SchemaForm = memo(function SchemaForm({
  fields,
  values,
  onChange,
  onPaste = onChange,
  scId,
  filter,
  words,
  mixed,
  blocked,
}: SchemaFormProps) {
  const { t } = useTranslation()
  const entries = Object.entries(fields).filter(
    ([name, schema]) => !filter || fieldSearchText(t, name, schema, words).includes(filter),
  )
  return (
    <>
      {entries.map(([name, schema]) => (
        <SchemaRow
          key={name}
          name={name}
          schema={schema}
          value={values[name]}
          set={name in values}
          scId={scId}
          words={words}
          mixed={mixed?.has(name) === true}
          blocked={blocked?.[name]}
          onChange={onChange}
          onPaste={onPaste}
        />
      ))}
    </>
  )
})

type RowProps = Omit<FieldProps, 'onChange'> & {
  onChange: (field: string, value: unknown) => void
  onPaste: (field: string, value: unknown) => void
}

/** One row, drawn again only when its own value changes: a scrub step redraws one row, not all. */
const SchemaRow = memo(function SchemaRow({
  name,
  schema,
  value,
  set,
  scId,
  words,
  mixed,
  blocked,
  onChange,
  onPaste,
}: RowProps) {
  return (
    // The right-click on a property: Copy, Paste, and a favourite where the panel keeps them —
    // the value as the row shows it, its default where none is set.
    <PropertyClipboard
      field={clipboardFieldOf(name, schema, value)}
      property={`${scId}.${name}`}
      onChange={next => {
        if (!blocked) onPaste(name, next)
      }}
    >
      <SchemaField
        name={name}
        schema={schema}
        value={value}
        set={set}
        scId={`${scId}.${name}`}
        words={words}
        mixed={mixed}
        blocked={blocked}
        onChange={next => onChange(name, next)}
      />
    </PropertyClipboard>
  )
})

type FieldProps = {
  name: string
  schema: FieldSchema
  value: unknown
  set: boolean
  scId: string
  words?: FieldWords
  mixed: boolean
  blocked?: string
  onChange: (value: unknown) => void
}

function SchemaField(props: FieldProps) {
  const { schema, value, onChange } = props
  if (schema.format !== 'angle') return <SchemaFieldShown {...props} />
  // An angle the engine counts in radians, shown and typed in degrees; null stays null (reset).
  return (
    <SchemaFieldShown
      {...props}
      schema={inDegrees(schema)}
      value={typeof value === 'number' ? toDegrees(value) : value}
      onChange={next => onChange(typeof next === 'number' ? next * DEG : next)}
    />
  )
}

/** Radians as degrees read: to the hundredth, where the engine's poles and slopes fall between. */
const toDegrees = (radians: number) => snap(radians * TO_DEGREES, 0.01)

/** An angle's schema in degrees: its default and bounds turned, its notch a degree. */
function inDegrees(schema: FieldSchema): FieldSchema {
  const turned = (value: unknown) => (typeof value === 'number' ? toDegrees(value) : value)
  const { format: _radians, ...rest } = schema
  return {
    ...rest,
    default: turned(schema.default),
    ...(schema.minimum !== undefined && { minimum: schema.minimum * TO_DEGREES }),
    ...(schema.maximum !== undefined && { maximum: schema.maximum * TO_DEGREES }),
    ...(schema.exclusiveMinimum !== undefined && {
      exclusiveMinimum: schema.exclusiveMinimum * TO_DEGREES,
    }),
    step: schema.step === undefined ? 1 : schema.step * TO_DEGREES,
  }
}

function SchemaFieldShown({
  name,
  schema,
  value,
  set,
  scId,
  words,
  mixed,
  blocked,
  onChange,
}: FieldProps) {
  const { t } = useTranslation()
  const label = fieldLabel(t, name, words)
  const described = fieldHint(t, name, schema, words)
  const hint = tipOf(described, blocked)
  const disabled = blocked !== undefined
  // A field set away from its default reads at its reset button.
  const reset = set ? () => onChange(null) : undefined
  const simple = simpleOf(schema)
  const current = value ?? simple.default
  // What the rows of one value take alike: words, greying, « Multiple Values » and reset.
  const row = { label, hint, scId, disabled, mixed, onReset: reset }
  const control = controlOf(simple, current, ROW_RULES)

  switch (control.kind) {
    case 'section': {
      const inner = isPlainRecord(value) ? value : {}
      return (
        <PropertySection title={label} description={described} scId={scId} defaultOpen={false}>
          <SchemaForm
            fields={control.fields}
            values={inner}
            scId={scId}
            // Its fields under their own scope: `<name>` itself holds the section's own words.
            words={words && fieldWords(childScope(words.scope, name))}
            blocked={
              blocked === undefined
                ? undefined
                : Object.fromEntries(Object.keys(control.fields).map(field => [field, blocked]))
            }
            onChange={(field, next) => onChange(withField(inner, field, next))}
          />
        </PropertySection>
      )
    }
    case 'choice': {
      const options = control.options.map(option => ({
        value: String(option),
        label: fieldChoice(t, name, option, words),
      }))
      // A native list has nowhere for a sentence per entry: the row says what the one in hand does.
      const chosen = mixed ? '' : fieldChoiceHint(t, name, current, words)
      const explained = tipOf([described, chosen].filter(Boolean).join(' '), blocked)
      return (
        <SelectField<string>
          label={label}
          value={current === undefined || mixed ? null : String(current)}
          options={options}
          hint={explained}
          scId={scId}
          disabled={disabled}
          unnamedLabel={mixed ? t('details.multipleValues') : UNCHOSEN}
          resettable
          onReset={reset}
          onChange={next =>
            onChange(control.options.find(option => String(option) === next) ?? next)
          }
        />
      )
    }
    case 'toggle':
      return <ToggleField {...row} value={current === true} onChange={onChange} />
    case 'linear':
      return (
        <ColorField
          {...row}
          value={colourFromLinearRgb(control.rgb)}
          onChange={hex => onChange(hexToLinear(hex))}
        />
      )
    case 'list': {
      const { numbers, defaults } = control
      const channels = numbers.map((_, at) => fieldChannel(t, name, at, words))
      if (channels.some(Boolean))
        return (
          <>
            {numbers.map((number, at) => {
              const channel = channels[at]
              // A number the engine never reads has no name: it stays in the list, undrawn.
              if (!channel) return null
              const start = defaults?.[at]
              const write = (next: number) =>
                onChange(numbers.map((one, index) => (index === at ? next : one)))
              return (
                <NumberField
                  {...EDIT_GESTURE}
                  key={at}
                  label={channel}
                  value={number}
                  min={simple.minimum}
                  max={simple.maximum}
                  step={simple.step ?? LIST_STEP}
                  hint={hint}
                  scId={`${scId}.${at}`}
                  disabled={disabled}
                  onReset={start === undefined || start === number ? undefined : () => write(start)}
                  onChange={write}
                />
              )
            })}
          </>
        )
      if (numbers.length === 2 || numbers.length === 3) {
        const [x, y, z] = numbers
        return (
          <VectorField
            {...EDIT_GESTURE}
            label={label}
            value={{ x, y, ...(numbers.length === 3 ? { z } : {}) }}
            // The engine's own values, for the row's reset: what it holds until one is typed.
            defaults={
              Array.isArray(simple.default) && defaults?.length === numbers.length
                ? {
                    x: defaults[0] ?? 0,
                    y: defaults[1] ?? 0,
                    ...(defaults.length === 3 ? { z: defaults[2] } : {}),
                  }
                : undefined
            }
            step={simple.step ?? 0.1}
            hint={hint}
            scId={scId}
            disabled={disabled}
            onChange={next =>
              onChange(numbers.length === 3 ? [next.x, next.y, next.z ?? z] : [next.x, next.y])
            }
          />
        )
      }
      break
    }
    case 'slider':
      return (
        <SliderField
          {...EDIT_GESTURE}
          {...row}
          value={control.value}
          min={control.min}
          max={control.max}
          step={control.step}
          onChange={onChange}
        />
      )
    case 'number':
      // No default to show: the engine picks the value until one is typed.
      if (typeof current !== 'number')
        return (
          <UnsetNumber
            label={label}
            hint={hint}
            scId={scId}
            disabled={disabled}
            bounds={{ min: control.min, max: control.max }}
            onChange={onChange}
          />
        )
      return (
        <NumberField
          {...EDIT_GESTURE}
          {...row}
          value={current}
          min={control.min}
          max={control.max}
          step={control.step}
          onChange={onChange}
        />
      )
    case 'hex':
      return (
        <ColorField
          {...row}
          value={typeof current === 'string' ? current : '#ffffff'}
          onChange={onChange}
        />
      )
    case 'text':
      return (
        <TextField
          {...row}
          value={typeof current === 'string' ? current : ''}
          onChange={onChange}
        />
      )
  }
  // Anything else, and a list of numbers no row names: written as JSON, which the engine checks.
  return (
    <TextField
      label={label}
      value={current === undefined ? '' : JSON.stringify(current)}
      hint={hint}
      scId={scId}
      disabled={disabled}
      onReset={reset}
      onChange={text => onChange(parsed(text))}
    />
  )
}

/**
 * What a row's Copy / Paste works on, and a section's: the value as the row shows it, its default
 * where none is set, and the shape a field the engine left unset takes.
 */
export function clipboardFieldOf(
  name: string,
  schema: FieldSchema,
  value: unknown,
): ClipboardField<unknown> {
  const simple = simpleOf(schema)
  return {
    name,
    value: value ?? simple.default,
    choices: simple.enum,
    shape: shapeOfSchema(simple.type),
  }
}

/** What a value of a schema type is, for a row that holds none to know what it takes. */
function shapeOfSchema(type: FieldSchema['type']): string | undefined {
  if (type === 'integer' || type === 'number') return 'number'
  if (type === 'boolean' || type === 'string') return type
  return undefined
}

/** A number field with nothing set: typed as text, sent once the field is left with a number in range. */
function UnsetNumber({
  label,
  hint,
  scId,
  disabled,
  bounds,
  onChange,
}: {
  label: string
  hint?: Record<string, string>
  scId: string
  disabled: boolean
  bounds: { min?: number; max?: number }
  onChange: (value: number) => void
}) {
  const [draft, setDraft] = useState('')
  const commit = () => {
    const value = parseDecimal(draft)
    if (draft.trim() && Number.isFinite(value) && withinBounds(value, bounds)) onChange(value)
    setDraft('')
  }
  return (
    <TextField
      label={label}
      value={draft}
      hint={hint}
      scId={scId}
      disabled={disabled}
      onChange={setDraft}
      onGestureEnd={commit}
    />
  )
}

/** The notch of a number of a list whose schema names none: they hold fine factors. */
const LIST_STEP = 0.01

/**
 * A row's own rules: past 1 000 notches a track of a panel's width can no longer land on a chosen
 * one, and a linear colour reads as the list of numbers it is.
 */
const ROW_RULES: ControlRules = { mostNotches: 1000, colourAsList: true }

function parsed(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    // Not JSON yet: kept as text, which the engine checks and may refuse.
    return text
  }
}
