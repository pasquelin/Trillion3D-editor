import { memo } from 'react'
import { useTranslation } from 'react-i18next'
import { Input } from '@/components/Input'
import { fieldHandle } from '@/components/scHandle'
import { Select } from '@/components/Select'
import { SettingRowColorControl } from '@/components/Setting/SettingRowColorControl'
import { SettingRowTextControl } from '@/components/Setting/SettingRowTextControl'
import { SETTING_COLUMN } from '@/components/Setting/settingStyles'
import { Toggle } from '@/components/Toggle'
import { WINDOW_HELP } from '@/components/windowStyles'
import type { FieldSchema } from '@/engine/engineSchema'
import { useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import {
  useDraftValue,
  useSettingsDraft,
  useSettingStaged,
  type DraftTarget,
} from '@/stores/settingsDraft'
import { hexToLinear } from '@shared/color'
import { colourFromLinearRgb } from '@shared/domain/color'
import { withinBounds } from '@shared/numeric'
import { fieldChoice, fieldHint, fieldLabel, type FieldWords } from './fieldWords'
import { gateKey } from './gates/gate'
import { useGateReasons } from './gates/gateContext'
import { SESSION_NOTES } from './gates/tables/sessionNotes'
import { simpleOf, stepOf } from './SchemaForm'
import { GateableLine } from './Setting/GateableLine'
import { SettingRowControl } from './Setting/SettingRowControl'
import type { Scope, SettingsSectionId } from './sections'

/**
 * Where a run of schema fields is kept, and so which action Apply runs for it: the engine's
 * settings (`world.<family>`, the world itself), the physics world, or the compiler's defaults.
 */
export type FieldSource = 'settings' | 'physics' | 'compiler'

export type SettingSchemaListProps = {
  fields: Record<string, FieldSchema>
  source: FieldSource
  scope: Scope
  section: SettingsSectionId
  /** Where the fields' names and explanations live in the bundle. */
  words: FieldWords
}

/** What the open project — or the open level, over it — stores for `source`. */
function useStoredFields(source: FieldSource, scope: Scope): Record<string, unknown> {
  const project = useProjectStore(state => state.project)
  const level = useLevelStore(state => state.level?.settings.engine)
  if (source === 'compiler') return project?.compiler ?? {}
  const settings = (scope === 'project' ? project?.engine : level) ?? {}
  return (source === 'settings' ? settings.values : settings.physics) ?? {}
}

/** What a project's line says, beneath it, when the open level sets it for itself: it stays editable,
 *  the project's value still applying to every other scene. */
const LEVEL_OVERRIDES = 'settings.gates.levelOverrides'

const NOTHING_OWN: Readonly<Record<string, unknown>> = {}

/**
 * What the open level sets of `source` over the project (`mergedSettings`: the level's win), as seen
 * from the project's screen: changing the project's value there changes nothing on this level.
 */
function useLevelOwnFields(source: FieldSource, scope: Scope): Readonly<Record<string, unknown>> {
  const level = useLevelStore(state => state.level?.settings.engine)
  if (scope !== 'project' || source === 'compiler') return NOTHING_OWN
  return (source === 'settings' ? level?.values : level?.physics) ?? NOTHING_OWN
}

function draftOf(source: FieldSource, scope: Scope, name: string): [string, DraftTarget] {
  switch (source) {
    case 'settings':
      return [
        `engine.${scope}.${name}`,
        { action: 'engine.setSettings', input: { scope }, field: ['values', name] },
      ]
    case 'physics':
      return [
        `physics.${scope}.${name}`,
        { action: 'engine.setPhysicsWorld', input: { scope }, field: ['values', name] },
      ]
    case 'compiler':
      return [
        `compiler.${name}`,
        { action: 'compile.setDefaults', input: {}, field: ['options', name] },
      ]
  }
}

/**
 * Fields of a JSON schema — the engine's, the compiler's — as the settings window lays a setting
 * out (ADS's `SettingRow`): its name, its control on the right, its meaning beneath, a dot while
 * it waits for Apply, ↺ once it is set. Staged, never written on the spot.
 */
export function SettingSchemaList({
  fields,
  source,
  scope,
  section,
  words,
}: SettingSchemaListProps) {
  const stored = useStoredFields(source, scope)
  const reasons = useGateReasons()
  const levelOwn = useLevelOwnFields(source, scope)
  return (
    <div className={SETTING_COLUMN}>
      {Object.entries(fields).map(([name, schema]) => (
        <SchemaLine
          key={name}
          name={name}
          schema={schema}
          stored={stored[name]}
          source={source}
          scope={scope}
          section={section}
          words={words}
          waitsOn={reasons.get(gateKey(source, name))}
          levelStored={levelOwn[name]}
        />
      ))}
    </div>
  )
}

type LineProps = {
  name: string
  schema: FieldSchema
  stored: unknown
  source: FieldSource
  scope: Scope
  section: SettingsSectionId
  words: FieldWords
  /** The key of what this line waits on: it is greyed, and takes no change, until it is met. */
  waitsOn: string | undefined
  /** What the open level stores for this field, seen from the project's screen. */
  levelStored: unknown
}

/** Memoised: a window of 1 800 lines redraws the one a change is about, and none of the others. */
const SchemaLine = memo(function SchemaLine({
  name,
  schema,
  stored,
  source,
  scope,
  section,
  words,
  waitsOn,
  levelStored,
}: LineProps) {
  const { t } = useTranslation()
  const [key, target] = draftOf(source, scope, name)
  const value = useDraftValue(key, stored)
  const staged = useSettingStaged(key)
  const stage = useSettingsDraft(state => state.stage)
  // What the level will hold once applied: a value staged on its screen counts, `null` frees it.
  const levelValue = useDraftValue(draftOf(source, 'level', name)[0], levelStored)
  const levelOwns = scope === 'project' && levelValue !== undefined && levelValue !== null
  const simple = simpleOf(schema)
  const title = fieldLabel(t, name, words)
  const help = fieldHint(t, name, simple, words)
  // `null` is what was staged to go back to the default: the line shows the default again.
  const set = value === undefined || value === null ? undefined : value
  const id = `setting-${key}`
  // Read only when the session opens, or overridden by the open level: it says so, as greying it
  // would hide what it does, or forbid a change the other scenes take.
  const note =
    (source === 'settings' ? SESSION_NOTES[name] : undefined) ??
    (levelOwns ? LEVEL_OVERRIDES : undefined)
  // Tied to the sentence only where there is one: a reference to nothing is read out as nothing.
  const describedBy = help || note ? `${id}-help` : ''
  const reason = waitsOn === undefined ? null : t(waitsOn)
  const control = (
    <SchemaControl
      schema={simple}
      name={name}
      words={words}
      value={set ?? simple.default}
      id={id}
      scId={key}
      describedBy={describedBy}
      onChange={next => {
        if (reason === null) stage(key, { section, value: next, target })
      }}
    />
  )

  return (
    <GateableLine
      reason={reason}
      id={id}
      title={title}
      control={control}
      staged={staged}
      stagedLabel={t('settings.modified')}
      help={
        (help || note) && (
          <p id={describedBy} className={WINDOW_HELP}>
            {help}
            {note && ` ${t(note)}`}
          </p>
        )
      }
      restorable={set !== undefined}
      restoreOf={title}
      onRestore={() => stage(key, { section, value: null, target })}
    />
  )
})

type ControlProps = {
  schema: FieldSchema
  name: string
  words: FieldWords
  value: unknown
  id: string
  scId: string
  describedBy: string
  onChange: (value: unknown) => void
}

/** The control a field's kind brings with it — the same ones `SettingRowControl` draws. */
function SchemaControl({
  schema,
  name,
  words,
  value,
  id,
  scId,
  describedBy,
  onChange,
}: ControlProps) {
  const { t } = useTranslation()
  const labelled = { id, 'data-sc': fieldHandle(scId), 'aria-describedby': describedBy }

  if (schema.enum)
    return (
      <Select
        {...labelled}
        className="w-full max-w-xs"
        value={value === undefined ? '' : String(value)}
        // Handed back as the schema declares it, not as the string the DOM carries.
        onChange={event =>
          onChange(schema.enum?.find(option => String(option) === event.target.value))
        }
      >
        {/* No default and nothing set: the engine picks, and the list says nothing yet. */}
        {value === undefined && <option value="" />}
        {schema.enum.map(option => (
          <option key={String(option)} value={String(option)}>
            {fieldChoice(t, name, option, words)}
          </option>
        ))}
      </Select>
    )

  if (schema.type === 'boolean')
    return (
      <Toggle
        {...labelled}
        checked={value === true}
        onChange={event => onChange(event.target.checked)}
      />
    )

  if (schema.type === 'number' || schema.type === 'integer') {
    const min = schema.minimum ?? schema.exclusiveMinimum
    const max = schema.maximum
    const step = stepOf(schema)
    // A slider where the range is known and a value is in hand, as ADS draws a bounded number;
    // a field otherwise, which can stay empty while the engine picks.
    if (min !== undefined && max !== undefined && typeof value === 'number')
      return (
        <SettingRowControl
          descriptor={{ kind: 'slider', min, max, step, source: {} }}
          id={id}
          scId={scId}
          describedBy={describedBy}
          value={value}
          onChange={onChange}
        />
      )
    return (
      <Input
        {...labelled}
        className="w-24"
        type="number"
        min={min}
        max={max}
        step={step}
        value={typeof value === 'number' ? value : ''}
        onChange={event => {
          const next = event.target.valueAsNumber
          if (
            Number.isFinite(next) &&
            (schema.type !== 'integer' || Number.isInteger(next)) &&
            withinBounds(next, { min, max })
          )
            onChange(next)
        }}
      />
    )
  }

  const linear = colourOf(schema, value)
  if (linear)
    return (
      <SettingRowColorControl
        id={id}
        scId={scId}
        describedBy={describedBy}
        value={colourFromLinearRgb(linear)}
        onChange={hex => typeof hex === 'string' && onChange(hexToLinear(hex))}
      />
    )
  if (schema.format === 'color')
    return (
      <SettingRowColorControl
        id={id}
        scId={scId}
        describedBy={describedBy}
        value={typeof value === 'string' ? value : undefined}
        onChange={onChange}
      />
    )

  if (schema.type === 'string')
    return (
      <SettingRowTextControl
        descriptor={{}}
        id={id}
        scId={scId}
        describedBy={describedBy}
        stored={typeof value === 'string' ? value : undefined}
        onCommit={onChange}
      />
    )

  // A list or a record: written as JSON, taken once it parses — the engine checks the rest.
  return (
    <SettingRowTextControl
      descriptor={{}}
      id={id}
      scId={scId}
      describedBy={describedBy}
      stored={value === undefined ? undefined : JSON.stringify(value)}
      onCommit={text => {
        try {
          onChange(JSON.parse(text))
        } catch {
          // Not JSON: nothing is staged, and the field goes back to the value in hand.
        }
      }}
    />
  )
}

/** A linear colour the schema keeps as three numbers, or null. */
function colourOf(schema: FieldSchema, value: unknown): [number, number, number] | null {
  if (schema.format !== 'color' || schema.type !== 'array') return null
  if (!Array.isArray(value)) return [1, 1, 1]
  const [r, g, b] = value.filter((item): item is number => typeof item === 'number')
  return r === undefined || g === undefined || b === undefined ? [1, 1, 1] : [r, g, b]
}
