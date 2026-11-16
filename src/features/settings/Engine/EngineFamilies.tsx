import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { Spinner } from '@/components/Spinner'
import { WINDOW_GROUP_LABEL } from '@/components/windowStyles'
import { useProjectModules } from '@/engine/openProjectModules'
import { moduleOn } from '@/engine/projectModules'
import { useEngineSchema } from '@/hooks/useEngineSchema'
import { schemaRuns } from '../search'
import { SettingSchemaList } from '../SettingSchemaList'
import { familySection, type Scope } from '../sections'

/**
 * One quality group's rendering families, as the engine's schema lists them: a run of settings
 * per family under its name, as ADS's shortcuts screen runs its commands under their scope.
 */
export function EngineFamilies({ group, scope }: { group: string; scope: Scope }) {
  const { t } = useTranslation()
  const schema = useEngineSchema()
  const modules = useProjectModules()
  // Every family's fields, sorted once per schema rather than at each render.
  const runs = useMemo(() => (schema ? schemaRuns(schema) : []), [schema])
  if (!schema) return <Spinner label={t('common.loading')} />
  const section = familySection(group)
  // A family with nothing left to show is not drawn either: a heading over nothing says nothing;
  // nor one of a module the project switched off, which nothing it holds would change.
  const families = runs.filter(
    run =>
      run.source === 'settings' &&
      run.section === section &&
      moduleOn(modules, run.module) &&
      Object.keys(run.fields).length,
  )
  return (
    <div className="flex flex-col gap-4">
      {families.map(family => (
        <section key={family.id}>
          <h3 className={WINDOW_GROUP_LABEL}>
            {t(`settings.families.${family.id}`, { defaultValue: family.id })}
          </h3>
          <SettingSchemaList run={family} scope={scope} />
        </section>
      ))}
    </div>
  )
}
