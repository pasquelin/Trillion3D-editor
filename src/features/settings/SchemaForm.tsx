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
import { foldForSearch } from '@shared/text'
import { EDIT_GESTURE } from '@/core/gesture'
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
    ([name, schema]) =>
      !filter ||
      foldForSearch(
        `${fieldLabel(t, name, words)} ${fieldHint(t, name, schema, words) ?? ''} ${name} ${schema.description ?? ''}`,
      ).includes(filter),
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
  // A field set away from its default reads at its reset button.
  const label = fieldLabel(t, name, words)
  const described = fieldHint(t, name, schema, words)
  const hint = tipOf(described, blocked)
  const disabled = blocked !== undefined
  const reset = set ? () => onChange(null) : undefined
  const simple = simpleOf(schema)
  const current = value ?? simple.default

  if (simple.type === 'object' && simple.properties) {
    const inner = isPlainRecord(value) ? value : {}
    return (
      <PropertySection title={label} description={described} scId={scId} defaultOpen={false}>
        <SchemaForm
          fields={simple.properties}
          values={inner}
          scId={scId}
          // Its fields under their own scope: `<name>` itself holds the section's own words.
          words={words && fieldWords(childScope(words.scope, name))}
          blocked={
            blocked === undefined
              ? undefined
              : Object.fromEntries(Object.keys(simple.properties).map(field => [field, blocked]))
          }
          onChange={(field, next) => onChange(withField(inner, field, next))}
        />
      </PropertySection>
    )
  }
  if (simple.enum) {
    const options = simple.enum.map(option => ({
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
        onChange={next => onChange(simple.enum?.find(option => String(option) === next) ?? next)}
      />
    )
  }
  if (simple.type === 'boolean')
    return (
      <ToggleField
        label={label}
        value={current === true}
        mixed={mixed}
        hint={hint}
        scId={scId}
        disabled={disabled}
        onReset={reset}
        onChange={onChange}
      />
    )
  const vector = vectorOf(simple, current)
  if (vector && simple.format === 'color')
    return (
      <ColorField
        label={label}
        value={colourFromLinearRgb(vector)}
        mixed={mixed}
        hint={hint}
        scId={scId}
        disabled={disabled}
        onReset={reset}
        onChange={hex => onChange(hexToLinear(hex))}
      />
    )
  const fresh = vector && vectorOf(simple, simple.default)
  const channels = vector?.map((_, at) => fieldChannel(t, name, at, words))
  if (vector && channels?.some(Boolean))
    return (
      <>
        {vector.map((number, at) => {
          const channel = channels[at]
          // A number the engine never reads has no name: it stays in the list, undrawn.
          if (!channel) return null
          const start = fresh?.[at]
          const write = (next: number) =>
            onChange(vector.map((one, index) => (index === at ? next : one)))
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
  if (vector && (vector.length === 2 || vector.length === 3)) {
    const [x, y, z] = vector
    return (
      <VectorField
        {...EDIT_GESTURE}
        label={label}
        value={{ x, y, ...(vector.length === 3 ? { z } : {}) }}
        // The engine's own values, for the row's reset: what it holds until one is typed.
        defaults={
          Array.isArray(simple.default) && fresh?.length === vector.length
            ? { x: fresh[0] ?? 0, y: fresh[1] ?? 0, ...(fresh.length === 3 ? { z: fresh[2] } : {}) }
            : undefined
        }
        step={simple.step ?? 0.1}
        hint={hint}
        scId={scId}
        disabled={disabled}
        onChange={next =>
          onChange(vector.length === 3 ? [next.x, next.y, next.z ?? z] : [next.x, next.y])
        }
      />
    )
  }
  if (simple.type === 'number' || simple.type === 'integer') {
    const min = simple.minimum ?? simple.exclusiveMinimum
    // No default to show: the engine picks the value until one is typed.
    if (typeof current !== 'number')
      return (
        <UnsetNumber
          label={label}
          hint={hint}
          scId={scId}
          disabled={disabled}
          bounds={{ min, max: simple.maximum }}
          onChange={onChange}
        />
      )
    const track = sliderOf(simple)
    if (track)
      return (
        <SliderField
          {...EDIT_GESTURE}
          label={label}
          value={current}
          mixed={mixed}
          min={track.min}
          max={track.max}
          step={track.step}
          hint={hint}
          scId={scId}
          disabled={disabled}
          onReset={reset}
          onChange={onChange}
        />
      )
    return (
      <NumberField
        {...EDIT_GESTURE}
        label={label}
        value={current}
        mixed={mixed}
        min={min}
        max={simple.maximum}
        step={stepOf(simple)}
        hint={hint}
        scId={scId}
        disabled={disabled}
        onReset={reset}
        onChange={onChange}
      />
    )
  }
  if (simple.format === 'color')
    return (
      <ColorField
        label={label}
        value={typeof current === 'string' ? current : '#ffffff'}
        mixed={mixed}
        hint={hint}
        scId={scId}
        disabled={disabled}
        onReset={reset}
        onChange={onChange}
      />
    )
  if (simple.type === 'string')
    return (
      <TextField
        label={label}
        value={typeof current === 'string' ? current : ''}
        mixed={mixed}
        hint={hint}
        scId={scId}
        disabled={disabled}
        onReset={reset}
        onChange={onChange}
      />
    )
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

/** The first plainly drawable alternative of an `anyOf`, or the schema itself. */
export function simpleOf(schema: FieldSchema): FieldSchema {
  if (!schema.anyOf) return schema
  const plain = schema.anyOf.find(
    option => option.type && option.type !== 'array' && option.type !== 'object',
  )
  return plain
    ? {
        ...plain,
        description: schema.description ?? plain.description,
        default: schema.default ?? plain.default,
      }
    : schema
}

/** A fixed-size list of numbers (a direction, a rotation, a linear colour), or null. */
function vectorOf(schema: FieldSchema, value: unknown): number[] | null {
  if (schema.type !== 'array' || schema.items?.type !== 'number') return null
  if (Array.isArray(value) && value.every(item => typeof item === 'number')) return value
  const size = schema.minItems ?? 0
  return size > 0 ? Array.from({ length: size }, () => 0) : null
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

/** Past this many notches a track of a panel's width can no longer land on a chosen one. */
const MOST_NOTCHES = 1000

/** A track for a number with both ends known and notches a hand can hit, else none. */
function sliderOf(schema: FieldSchema): { min: number; max: number; step: number } | null {
  const min = schema.minimum ?? schema.exclusiveMinimum
  const max = schema.maximum
  if (min === undefined || max === undefined) return null
  const step = stepOf(schema)
  return (max - min) / step > MOST_NOTCHES ? null : { min, max, step }
}

/** The notch a numeric field moves by: the schema's, whole for an integer, else a share of its span. */
export function stepOf(schema: FieldSchema): number {
  if (schema.step !== undefined) return schema.step
  if (schema.type === 'integer') return 1
  const span = (schema.maximum ?? 0) - (schema.minimum ?? 0)
  if (span > 0 && span <= 1) return 0.01
  if (span > 0 && span <= 10) return 0.1
  return 1
}

function parsed(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    // Not JSON yet: kept as text, which the engine checks and may refuse.
    return text
  }
}
