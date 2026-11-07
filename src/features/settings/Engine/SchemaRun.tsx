import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { Spinner } from '@/components/Spinner'
import { useEngineSchema } from '@/hooks/useEngineSchema'
import { fieldWords } from '../fieldWords'
import { schemaRuns } from '../search'
import { SettingSchemaList } from '../SettingSchemaList'
import type { Scope } from '../sections'

/**
 * The one run of schema fields a screen of its own holds: the engine's world options, the physics
 * world a game plays in, or the project's defaults for the model compiler.
 */
export function SchemaRun({
  section,
  scope,
}: {
  section: 'world' | 'physics' | 'compiler'
  scope: Scope
}) {
  const { t } = useTranslation()
  const schema = useEngineSchema()
  const run = useMemo(
    () => (schema ? schemaRuns(schema).find(found => found.section === section) : undefined),
    [schema, section],
  )
  if (!run) return <Spinner label={t('common.loading')} />
  return (
    <SettingSchemaList
      fields={run.fields}
      source={run.source}
      scope={scope}
      section={section}
      words={fieldWords(run.scope)}
    />
  )
}
