import { useTranslation } from 'react-i18next'
import { Spinner } from '@/components/Spinner'
import { WINDOW_GROUP_LABEL } from '@/components/windowStyles'
import { useEngineSchema } from '@/hooks/useEngineSchema'
import { fieldWords } from '../fieldWords'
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
  if (!schema) return <Spinner label={t('common.loading')} />
  const section = familySection(group)
  // A family with nothing left to show is not drawn either: a heading over nothing says nothing.
  const families = schemaRuns(schema).filter(
    run => run.source === 'settings' && run.section === section && Object.keys(run.fields).length,
  )
  return (
    <div className="flex flex-col gap-4">
      {families.map(family => (
        <section key={family.id}>
          <h3 className={WINDOW_GROUP_LABEL}>
            {t(`settings.families.${family.id}`, { defaultValue: family.id })}
          </h3>
          <SettingSchemaList
            fields={family.fields}
            source="settings"
            scope={scope}
            section={section}
            words={fieldWords(family.scope)}
          />
        </section>
      ))}
    </div>
  )
}
