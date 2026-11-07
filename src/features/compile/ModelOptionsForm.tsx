import { useCallback, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { act } from '@/core/actions/registry'
import { ResetButton } from '@/components/ResetButton'
import { Spinner } from '@/components/Spinner'
import { WindowFailure } from '@/components/WindowFailure'
import { WindowNote } from '@/components/WindowNote'
import { WINDOW_CAPTION } from '@/components/windowStyles'
import type { FieldSchema } from '@/engine/engineSchema'
import { fieldLabel, fieldWords } from '@/features/settings/fieldWords'
import { SchemaForm } from '@/features/settings/SchemaForm'
import { cn } from '@/helpers/cn'
import { HINT_LEFT } from '@/helpers/tooltip'
import { useEngineSchema } from '@/hooks/useEngineSchema'
import type { JsonValue } from '@/model/level'
import { useProjectStore } from '@/stores/project'
import { joinPath } from '@/vfs/types'
import { isRecord, type Options } from './hlodModel'
import { COMPILE_FILE, useModelSettings } from './modelSettings'
import { BRIDGE_FIELDS } from './options'

const NO_OPTIONS: Options = {}
const WORDS = fieldWords('compiler')

/** `schema` showing `value` as its default, down its nested fields: the project's value. */
function showing(schema: FieldSchema, value: JsonValue): FieldSchema {
  const properties =
    schema.properties && isRecord(value)
      ? Object.fromEntries(
          Object.entries(schema.properties).map(([name, field]) => {
            const held = value[name]
            return [name, held === undefined || held === null ? field : showing(field, held)]
          }),
        )
      : schema.properties
  return { ...schema, default: value, ...(properties ? { properties } : {}) }
}

/**
 * The compiler's fields, each a model does not set showing the project's value as its default:
 * the form reads pre-filled with the project's options, and ↺ stands on the model's own alone.
 */
function fieldsFor(
  all: Record<string, FieldSchema>,
  defaults: Options,
  own: Options,
): Record<string, FieldSchema> {
  const fields: Record<string, FieldSchema> = {}
  for (const [name, schema] of Object.entries(all)) {
    if (BRIDGE_FIELDS.includes(name)) continue
    const project = defaults[name]
    fields[name] =
      name in own || project === undefined || project === null ? schema : showing(schema, project)
  }
  return fields
}

export type ModelOptionsFormProps = {
  /** The model's folder. */
  model: string
}

/**
 * Every compiler option for one model: the project's defaults shown as they are, the options this
 * model sets marked by their ↺. A change is `compile.setModelSettings`, as an agent's would be.
 */
export function ModelOptionsForm({ model }: ModelOptionsFormProps) {
  const { t } = useTranslation()
  const schema = useEngineSchema()
  const loaded = useModelSettings(model)
  const defaults = useProjectStore(state => state.project?.compiler) ?? NO_OPTIONS
  const own = loaded?.settings.options ?? NO_OPTIONS
  const fields = useMemo(
    () => (schema ? fieldsFor(schema.compiler.properties, defaults, own) : null),
    [schema, defaults, own],
  )
  const set = useCallback(
    (name: string, value: unknown) => {
      const project = defaults[name]
      // A nested field changed on an option the project sets: the model takes the project's whole
      // option with it, as its own option replaces the project's whole one.
      const next =
        value !== null && !(name in own) && isRecord(project) && typeof value === 'object'
          ? { ...project, ...value }
          : value
      act('compile.setModelSettings', { model, options: { [name]: next } })
    },
    [model, defaults, own],
  )

  if (!fields || !loaded) return <Spinner label={t('common.loading')} />
  const overridden = Object.keys(own)
  return (
    <>
      {loaded.error && <WindowFailure>{loaded.error}</WindowFailure>}
      <WindowNote>
        {t('compile.inspector.savedIn', { file: joinPath(model, COMPILE_FILE) })}
      </WindowNote>
      {overridden.length === 0 ? (
        <WindowNote>{t('compile.inspector.noneOverridden')}</WindowNote>
      ) : (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className={WINDOW_CAPTION}>{t('compile.inspector.overridden')}</span>
          {overridden.map(name => (
            <span
              key={name}
              className={cn(WINDOW_CAPTION, 'text-base-content flex items-center')}
              {...HINT_LEFT(t('compile.inspector.overriddenHint'))}
            >
              {fieldLabel(t, name, WORDS)}
              <ResetButton onReset={() => set(name, null)} />
            </span>
          ))}
        </div>
      )}
      <SchemaForm fields={fields} values={own} onChange={set} scId="compile.model" words={WORDS} />
    </>
  )
}
