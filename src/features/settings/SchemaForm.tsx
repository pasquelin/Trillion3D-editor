import { mdiInfinity, mdiPlus, mdiTrashCanOutline } from '@mdi/js'
import { memo, useCallback, useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ColorField } from '@/components/ColorField'
import { PropertyClipboard, type ClipboardField } from '@/components/PropertyClipboard'
import { NumberField } from '@/components/NumberField'
import { UNCHOSEN } from '@/components/panelStyles'
import { PropertySection } from '@/components/PropertySection'
import { SelectField } from '@/components/SelectField'
import { SliderField } from '@/components/SliderField'
import { JsonField } from '@/components/JsonField'
import { useLatest } from '@/hooks/useLatest'
import { TextField } from '@/components/TextField'
import { ToggleField } from '@/components/ToggleField'
import { ToolButton } from '@/components/ToolButton'
import { rowState } from '@/components/fieldDisabled'
import { VectorField } from '@/components/VectorField'
import type { FieldSchema } from '@/engine/engineSchema'
import { parseDecimal } from '@/helpers/format'
import { isPlainRecord } from '@shared/guards'
import { hexToLinear } from '@shared/color'
import { colourFromLinearRgb } from '@shared/domain/color'
import { withinBounds } from '@shared/numeric'
import { EDIT_GESTURE } from '@/core/gesture'
import { TIP_BOTTOM, TIP_LEFT } from '@/helpers/tooltip'
import { fieldSearchText } from './fieldSearch'
import {
  childScope,
  fieldChannel,
  fieldChoice,
  fieldChoiceHint,
  fieldHint,
  fieldLabel,
  fieldWords,
  itemWords,
  type FieldWords,
} from './fieldWords'
import {
  controlOf,
  fromShown,
  isSection,
  NONE,
  shownField,
  simpleOf,
  withRowValue,
  type ControlRules,
} from './schemaControl'

/**
 * Any JSON-schema object as the studio's property rows: what draws every engine setting, the
 * compiler's options and the engine fields of an actor. A field's value is the override set,
 * else its default; resetting a field sends `null` (back to the engine's default), and a field's
 * « none » (`FieldSchema.none`) `NONE`, which its holder writes as `null` (`withRowValue`).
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
  /** Where this form sits in the one `blocked` map: a section's children are `section.child`. */
  path?: string
  /** What the section holding this form waits on itself: all its fields wait on it too. */
  waiting?: string
  /**
   * A button drawn at the end of a field's line, by the field's name (`DescriptorSection`'s): the
   * key of a sequence in front. The same function at every render, or every row draws again.
   */
  actionFor?: (name: string) => ReactNode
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
  path = '',
  waiting,
  actionFor,
}: SchemaFormProps) {
  const { t } = useTranslation()
  // Which fields draw as sections, once per set of fields: only they read the whole gate map.
  const sections = useMemo(
    () =>
      new Set(
        Object.entries(fields)
          .filter(([, schema]) => isSection(simpleOf(schema)))
          .map(([name]) => name),
      ),
    [fields],
  )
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
          blocked={waiting ?? blocked?.[`${path}${name}`]}
          // Only a section reads the whole map, so a gate changing redraws no other row.
          blockedMap={sections.has(name) ? blocked : undefined}
          path={path}
          actionFor={actionFor}
          onChange={onChange}
          onPaste={onPaste}
        />
      ))}
    </>
  )
})

type RowProps = Omit<FieldProps, 'onChange' | 'action'> & {
  onChange: (field: string, value: unknown) => void
  onPaste: (field: string, value: unknown) => void
  actionFor?: (name: string) => ReactNode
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
  blockedMap,
  path,
  actionFor,
  onChange,
  onPaste,
}: RowProps) {
  // An angle counted in radians, shown, typed and copied in degrees.
  const simple = simpleOf(schema)
  const shown = shownField(simple, value)
  // What a control or a paste hands back, as the engine counts it; an open end — where a control
  // stops, a track's end — is no value the engine takes, and nothing is written.
  const take = (next: unknown, send: (field: string, value: unknown) => void) => {
    const taken = fromShown(simple, next)
    const { exclusiveMinimum = -Infinity, exclusiveMaximum = Infinity } = simple
    if (typeof taken !== 'number' || (taken > exclusiveMinimum && taken < exclusiveMaximum))
      send(name, taken)
  }
  return (
    // The right-click on a property: Copy, Paste, and a favourite where the panel keeps them —
    // the value as the row shows it, its default where none is set.
    <PropertyClipboard
      field={clipboardFieldOf(name, schema, value)}
      property={`${scId}.${name}`}
      onChange={next => {
        if (!blocked) take(pastedInto(value, next, blockedMap, `${path}${name}.`), onPaste)
      }}
    >
      <SchemaField
        name={name}
        schema={shown.schema}
        value={shown.value}
        set={set}
        scId={`${scId}.${name}`}
        words={words}
        mixed={mixed}
        blocked={blocked}
        blockedMap={blockedMap}
        path={path}
        action={actionFor?.(name)}
        onChange={next => take(next, onChange)}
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
  /** A section's: the form's whole map of what waits, which its children read by path. */
  blockedMap?: Readonly<Record<string, string>>
  /** The path of the form this row sits in, empty at the top. */
  path: string
  /** The button its line ends with, before its reset (`actionFor`). */
  action?: ReactNode
  onChange: (value: unknown) => void
}

/**
 * What a paste writes over a section: what was copied, but for the children that wait on
 * something (`blockedMap`, by path under `prefix`), which keep the value they hold.
 */
function pastedInto(
  current: unknown,
  pasted: unknown,
  blockedMap: Readonly<Record<string, string>> | undefined,
  prefix: string,
): unknown {
  if (!blockedMap || !isPlainRecord(pasted)) return pasted
  const held = isPlainRecord(current) ? current : {}
  const next: Record<string, unknown> = {}
  // Every key either side names: a gated child keeps what it holds, named by the clipboard or not.
  for (const key of new Set([...Object.keys(pasted), ...Object.keys(held)])) {
    const at = `${prefix}${key}`
    if (blockedMap[at] !== undefined) {
      if (key in held) next[key] = held[key]
    } else if (key in pasted) next[key] = pastedInto(held[key], pasted[key], blockedMap, `${at}.`)
  }
  return next
}

type SectionFieldProps = {
  name: string
  fields: Record<string, FieldSchema>
  value: unknown
  label: string
  described?: string
  scId: string
  words?: FieldWords
  blocked?: string
  blockedMap?: Readonly<Record<string, string>>
  path: string
  onChange: (value: unknown) => void
}

/** A nested object: its fields as a form of their own, which hands back the section whole. */
function SectionField({
  name,
  fields,
  value,
  label,
  described,
  scId,
  words,
  blocked,
  blockedMap,
  path,
  onChange,
}: SectionFieldProps) {
  const inner = isPlainRecord(value) ? value : NO_VALUES
  // The form below is memoised: its change handler keeps its identity across renders.
  const latest = useLatest({ inner, onChange })
  const onInnerChange = useCallback(
    (field: string, next: unknown) =>
      latest.current.onChange(withRowValue(latest.current.inner, field, next)),
    [latest],
  )
  return (
    <PropertySection title={label} description={described} scId={scId} defaultOpen={false}>
      <SchemaForm
        fields={fields}
        values={inner}
        scId={scId}
        // Its fields under their own scope: `<name>` itself holds the section's own words.
        words={words && fieldWords(childScope(words.scope, name))}
        blocked={blockedMap}
        path={`${path}${name}.`}
        waiting={blocked}
        onChange={onInnerChange}
      />
    </PropertySection>
  )
}

type ItemsFieldProps = Omit<SectionFieldProps, 'value' | 'blockedMap' | 'path'> & {
  items: Record<string, unknown>[]
  /** The most items the engine takes (`maxItems`): none is added past it. */
  most?: number
}

/**
 * A list of items holding fields (a vehicle's differentials, each wheel's own spec): a section of
 * its items, each a section of its fields, added at the end and taken away by the list's buttons —
 * Add greyed once it holds the most the engine takes. The list is handed back whole; once empty,
 * the field goes back to the engine's default.
 */
function ItemsField({
  name,
  fields,
  items,
  most,
  label,
  described,
  scId,
  words,
  blocked,
  onChange,
}: ItemsFieldProps) {
  const { t } = useTranslation()
  const full = most !== undefined && items.length >= most
  const write = (next: Record<string, unknown>[]) => onChange(next.length ? next : null)
  // A new item holds what its fields' declarations default to; the engine says what it lacks.
  const fresh = () =>
    Object.fromEntries(
      Object.entries(fields).flatMap(([field, schema]) =>
        schema.default === undefined ? [] : [[field, schema.default]],
      ),
    )
  return (
    <PropertySection
      title={label}
      description={described}
      scId={scId}
      defaultOpen={false}
      aside={String(items.length)}
      actions={
        !blocked && (
          <ToolButton
            icon={mdiPlus}
            label={t('settings.items.add')}
            description={
              full
                ? t('settings.items.full', { name: label, most })
                : t('settings.items.addHint', { name: label })
            }
            tooltip={TIP_BOTTOM}
            variant="header"
            disabled={full}
            onClick={() => write([...items, fresh()])}
          />
        )
      }
    >
      {items.map((item, at) => (
        <ItemSection
          // An item is its rank: the list has no ids, and one taken away shifts the rest.
          key={at}
          name={name}
          fields={fields}
          item={item}
          title={t('settings.items.item', { name: label, index: at + 1 })}
          scId={`${scId}.${at}`}
          words={words}
          blocked={blocked}
          onChange={next => write(items.map((one, rank) => (rank === at ? next : one)))}
          onRemove={() => write(items.filter((_, rank) => rank !== at))}
        />
      ))}
    </PropertySection>
  )
}

/** One item of a list (`ItemsField`): its fields as a form of their own, and its removal. */
function ItemSection({
  name,
  fields,
  item,
  title,
  scId,
  words,
  blocked,
  onChange,
  onRemove,
}: {
  name: string
  fields: Record<string, FieldSchema>
  item: Record<string, unknown>
  title: string
  scId: string
  words?: FieldWords
  blocked?: string
  onChange: (item: Record<string, unknown>) => void
  onRemove: () => void
}) {
  const { t } = useTranslation()
  // The form below is memoised: its change handler keeps its identity across renders.
  const latest = useLatest({ item, onChange })
  const onField = useCallback(
    (field: string, next: unknown) =>
      latest.current.onChange(withRowValue(latest.current.item, field, next)),
    [latest],
  )
  return (
    <PropertySection
      title={title}
      scId={scId}
      defaultOpen={false}
      actions={
        !blocked && (
          <ToolButton
            icon={mdiTrashCanOutline}
            label={t('settings.items.remove')}
            description={t('settings.items.removeHint')}
            tooltip={TIP_BOTTOM}
            variant="header"
            onClick={onRemove}
          />
        )
      }
    >
      <SchemaForm
        fields={fields}
        values={item}
        scId={scId}
        words={words && itemWords(words, name)}
        waiting={blocked}
        onChange={onField}
      />
    </PropertySection>
  )
}

function SchemaField({
  name,
  schema,
  value,
  set,
  scId,
  words,
  mixed,
  blocked,
  blockedMap,
  path,
  action,
  onChange,
}: FieldProps) {
  // `schema` comes plain (`simpleOf`) and as the row shows it (`shownField`): `SchemaRow`.
  const { t } = useTranslation()
  const label = fieldLabel(t, name, words)
  const described = fieldHint(t, name, schema, words)
  const state = rowState(described, blocked)
  // A field set away from its default reads at its reset button. Where the anchor holds nothing but
  // another target does (« Multiple Values »), it still acts on that one, as `commonFields` keeps it.
  const reset = set || mixed ? () => onChange(null) : undefined
  // A field whose null is the engine's « none » (`none`): held as null, it shows no number, and
  // its button beside the number sets it or takes it back to the default.
  const none = schema.none === true && set && value === null && !mixed
  const current = none ? undefined : (value ?? schema.default)
  const actions =
    schema.none === true ? (
      <>
        <ToolButton
          icon={mdiInfinity}
          label={t('settings.none.label')}
          description={t('settings.none.hint')}
          tooltip={TIP_LEFT}
          variant="row"
          active={none}
          disabled={blocked !== undefined}
          onClick={() => onChange(none ? null : NONE)}
        />
        {action}
      </>
    ) : (
      action
    )
  // What the rows of one value take alike: words, greying, « Multiple Values », reset, and the
  // buttons the line ends with.
  const row = { label, ...state, scId, mixed, onReset: reset, actions }
  const control = controlOf(schema, current, ROW_RULES)
  switch (control.kind) {
    case 'section':
      return (
        <SectionField
          name={name}
          fields={control.fields}
          value={value}
          label={label}
          described={described}
          scId={scId}
          words={words}
          blocked={blocked}
          blockedMap={blockedMap}
          path={path}
          onChange={onChange}
        />
      )
    case 'items':
      return (
        <ItemsField
          name={name}
          fields={control.fields}
          items={control.items}
          most={schema.maxItems}
          label={label}
          described={described}
          scId={scId}
          words={words}
          blocked={blocked}
          onChange={onChange}
        />
      )
    case 'choice': {
      const options = control.options.map(option => ({
        value: String(option),
        label: fieldChoice(t, name, option, words),
      }))
      // A native list has nowhere for a sentence per entry: the row says what the one in hand does.
      const chosen = mixed ? '' : fieldChoiceHint(t, name, current, words)
      return (
        <SelectField<string>
          label={label}
          value={current === undefined || mixed ? null : String(current)}
          options={options}
          {...rowState([described, chosen].filter(Boolean).join(' '), blocked)}
          scId={scId}
          unnamedLabel={mixed ? t('details.multipleValues') : UNCHOSEN}
          actions={action}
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
      // The field's button ends its first line: one per field, never one per number.
      const first = channels.findIndex(Boolean)
      if (first >= 0)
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
                  min={schema.minimum}
                  max={schema.maximum}
                  step={schema.step ?? LIST_STEP}
                  exactTyping
                  {...state}
                  scId={`${scId}.${at}`}
                  actions={at === first ? action : undefined}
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
              Array.isArray(schema.default) && defaults?.length === numbers.length
                ? {
                    x: defaults[0] ?? 0,
                    y: defaults[1] ?? 0,
                    ...(defaults.length === 3 ? { z: defaults[2] } : {}),
                  }
                : undefined
            }
            step={schema.step ?? 0.1}
            exactTyping
            {...state}
            scId={scId}
            actions={action}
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
            {...state}
            scId={scId}
            mixed={mixed}
            actions={actions}
            onReset={reset}
            bounds={{ min: control.min, max: control.max }}
            whole={schema.type === 'integer'}
            // None written, the parent's value holds (`inherited`): said where the number goes,
            // unless the objects edited together disagree (« Multiple Values »).
            placeholder={schema.inherited && !mixed ? t('details.inherited') : undefined}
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
          // The notch is a drag's and the arrows': a value typed is kept, a whole one for a count.
          exactTyping={schema.type !== 'integer'}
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
  return <JsonField {...row} value={current} onChange={onChange} />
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
  // As the row shows it, an angle in degrees, unrounded: a paste takes it back (`fromShown`). A
  // default of none holds no value: a row left unset takes any of its shape.
  const simple = simpleOf(schema)
  const shown = shownField(simple, value ?? simple.default ?? undefined, true)
  return {
    name,
    value: shown.value,
    choices: shown.schema.enum,
    shape: shapeOfSchema(shown.schema.type),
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
  mixed,
  actions,
  onReset,
  bounds,
  whole,
  placeholder,
  onChange,
}: {
  label: string
  hint?: Record<string, string>
  scId: string
  disabled: boolean
  /** « Multiple Values »: the objects edited together disagree here. */
  mixed?: boolean
  actions?: ReactNode
  onReset?: () => void
  bounds: { min?: number; max?: number }
  /** A count (`integer`): what is typed is taken whole, as the slider's notch of 1 gives it. */
  whole: boolean
  /** What the empty field reads: where its value comes from while none is written. */
  placeholder?: string
  onChange: (value: number) => void
}) {
  const [draft, setDraft] = useState('')
  const commit = () => {
    const typed = parseDecimal(draft)
    const value = whole ? Math.round(typed) : typed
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
      // A draft held shows: it is sent only once the field is left, the selection mixed till then.
      mixed={mixed && !draft}
      actions={actions}
      onReset={onReset}
      placeholder={placeholder}
      onChange={setDraft}
      onGestureEnd={commit}
    />
  )
}

/** A section with nothing set: the same object each render, for the memoised form. */
const NO_VALUES: Record<string, unknown> = {}

/** The notch of a number of a list whose schema names none: they hold fine factors. */
const LIST_STEP = 0.01

/**
 * A row's own rules: past 1 000 notches a track of a panel's width can no longer land on a chosen
 * one, and a linear colour reads as the list of numbers it is. A sequence's key value is drawn by
 * them too (`SequenceSettingsKey`): one field, one control, in Details and at its key.
 */
export const ROW_RULES: ControlRules = { mostNotches: 1000, colourAsList: true }
