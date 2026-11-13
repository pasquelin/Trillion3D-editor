import { memo } from 'react'
import { useTranslation } from 'react-i18next'
import { Input } from '@/components/Input'
import { fieldHandle } from '@/components/scHandle'
import { Select } from '@/components/Select'
import { SettingRowColorControl } from '@/components/Setting/SettingRowColorControl'
import { SettingRowTextControl } from '@/components/Setting/SettingRowTextControl'
import { SETTING_COLUMN } from '@/components/Setting/settingStyles'
import { Toggle } from '@/components/Toggle'
import { valueRefusal, type FieldSchema } from '@/engine/engineSchema'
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
import { fieldChoice, fieldHint, fieldLabel, fieldWords, type FieldWords } from './fieldWords'
import { gateKey } from './gates/gate'
import { useGateReasons } from './gates/gateContext'
import { SESSION_NOTES } from './gates/tables/sessionNotes'
import { controlOf, fromShown, shownField, simpleOf, type ControlRules } from './schemaControl'
import { GateableLine, helpIdOf } from './Setting/GateableLine'
import { SettingRowControl } from './Setting/SettingRowControl'
import type { FieldRun } from './search'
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

/**
 * How each source of fields is written once applied: the action, where the value sits in its
 * input, and whether it is written at a scope (the engine's two, which check the value as
 * `valueRefusal` of its schema does — Apply runs that first, `DraftTarget.check`).
 */
type Write = { prefix: string; action: string; group: string; scoped: boolean }
const WRITES: Record<FieldSource, Write> = {
  settings: { prefix: 'engine', action: 'engine.setSettings', group: 'values', scoped: true },
  physics: { prefix: 'physics', action: 'engine.setPhysicsWorld', group: 'values', scoped: true },
  compiler: { prefix: 'compiler', action: 'compile.setDefaults', group: 'options', scoped: false },
}

/** The name a row's staged value is kept under: what it is read back by. */
function draftKey(source: FieldSource, scope: Scope, name: string): string {
  const { prefix, scoped } = WRITES[source]
  return scoped ? `${prefix}.${scope}.${name}` : `${prefix}.${name}`
}

/** Where a row's value is written once applied, built when it is staged, never per render. */
function draftTarget(
  source: FieldSource,
  scope: Scope,
  name: string,
  schema: FieldSchema,
): DraftTarget {
  const { action, group, scoped } = WRITES[source]
  return {
    action,
    input: scoped ? { scope } : {},
    field: [group, name],
    ...(scoped && { check: (value: unknown) => valueRefusal(schema, value) }),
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

/** One run of fields (`schemaRuns`), drawn where it is kept, on its screen, in its words. */
export function FieldRunList({ run, scope }: { run: FieldRun; scope: Scope }) {
  return (
    <SettingSchemaList
      fields={run.fields}
      source={run.source}
      scope={scope}
      section={run.section}
      words={fieldWords(run.scope)}
    />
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
  const key = draftKey(source, scope, name)
  const value = useDraftValue(key, stored)
  const staged = useSettingStaged(key)
  const stage = useSettingsDraft(state => state.stage)
  // What the level will hold once applied: a value staged on its screen counts, `null` frees it.
  const levelValue = useDraftValue(draftKey(source, 'level', name), levelStored)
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
  // The field's sentence, then the note's: none where neither has a word to say.
  const sentence = [help, note && t(note)].filter(Boolean).join(' ') || undefined
  // Tied to the sentence only where there is one: a reference to nothing is read out as nothing.
  const describedBy = sentence === undefined ? '' : helpIdOf(id)
  const reason = waitsOn === undefined ? null : t(waitsOn)
  // Built when a value is staged, never per render.
  const stageAs = (next: unknown) =>
    // Built when it is staged, never for each row at each render.
    stage(key, {
      section,
      label: title,
      value: next,
      target: draftTarget(source, scope, name, schema),
    })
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
        if (reason === null) stageAs(next)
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
      help={sentence}
      restorable={set !== undefined}
      restoreOf={title}
      onRestore={() => stageAs(null)}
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

/**
 * A line's own rules: every bounded number slides, however many notches, and a linear colour
 * reads its first three numbers.
 */
const LINE_RULES: ControlRules = { mostNotches: Number.POSITIVE_INFINITY, colourAsList: false }

/** The control a field's kind brings with it — the same ones `SettingRowControl` draws. */
function SchemaControl(props: ControlProps) {
  const { name, words, id, scId, describedBy } = props
  // An angle counted in radians, shown and typed in degrees.
  const { schema, value } = shownField(props.schema, props.value)
  const onChange = (next: unknown) => props.onChange(fromShown(props.schema, next))
  const { t } = useTranslation()
  const labelled = { id, 'data-sc': fieldHandle(scId), 'aria-describedby': describedBy }
  const control = controlOf(schema, value, LINE_RULES)

  switch (control.kind) {
    case 'choice':
      return (
        <Select
          {...labelled}
          className="w-full max-w-xs"
          value={value === undefined ? '' : String(value)}
          // Handed back as the schema declares it, not as the string the DOM carries.
          onChange={event =>
            onChange(control.options.find(option => String(option) === event.target.value))
          }
        >
          {/* No default and nothing set: the engine picks, and the list says nothing yet. */}
          {value === undefined && <option value="" />}
          {control.options.map(option => (
            <option key={String(option)} value={String(option)}>
              {fieldChoice(t, name, option, words)}
            </option>
          ))}
        </Select>
      )
    case 'toggle':
      return (
        <Toggle
          {...labelled}
          checked={value === true}
          onChange={event => onChange(event.target.checked)}
        />
      )
    // A slider where the range is known and a value is in hand, as ADS draws a bounded number;
    // a field otherwise, which can stay empty while the engine picks.
    case 'slider':
      return (
        <SettingRowControl
          descriptor={{
            kind: 'slider',
            min: control.min,
            max: control.max,
            step: control.step,
            source: {},
          }}
          id={id}
          scId={scId}
          describedBy={describedBy}
          value={control.value}
          onChange={onChange}
        />
      )
    case 'number': {
      const { min, max } = control
      return (
        <Input
          {...labelled}
          className="w-24"
          type="number"
          min={min}
          max={max}
          step={control.step}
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
    case 'linear':
      return (
        <SettingRowColorControl
          id={id}
          scId={scId}
          describedBy={describedBy}
          value={colourFromLinearRgb(control.rgb)}
          onChange={hex => typeof hex === 'string' && onChange(hexToLinear(hex))}
        />
      )
    case 'hex':
      return (
        <SettingRowColorControl
          id={id}
          scId={scId}
          describedBy={describedBy}
          value={typeof value === 'string' ? value : undefined}
          onChange={onChange}
        />
      )
    case 'text':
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
  }
  // A list or a record — a field holding fields too, as a line holds one control: written as
  // JSON, taken once it parses; the engine checks the rest.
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
