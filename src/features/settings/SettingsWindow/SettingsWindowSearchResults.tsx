import { useTranslation } from 'react-i18next'
import { WindowNote } from '@/components/WindowNote'
import { HINT_RIGHT } from '@/helpers/tooltip'
import { WINDOW_CAPTION, WINDOW_GROUP_LABEL } from '@/components/windowStyles'
import { cn } from '@/helpers/cn'
import { fieldWords } from '../fieldWords'
import { hitId, sectionsOf, type SearchHit } from '../search'
import { findSection, type Scope, type SettingsSectionId } from '../sections'
import { SettingList } from '../Setting/SettingList'
import { SettingSchemaList } from '../SettingSchemaList'
import { SettingsWindowResultRow } from './SettingsWindowResultRow'

/**
 * What was found, grouped by the screen it lives on and labelled so a hit can be acted upon
 * without first working out what kind of thing it is — AI Desktop Studio's search results.
 *
 * A command is not editable here: it is shown with its key, and the section it belongs to says
 * where to go. Rendering a capture button in a result list would give two places to remap from.
 */
export function SettingsWindowSearchResults({
  found,
  scope,
  onGo,
}: {
  found: readonly SearchHit[]
  scope: Scope
  onGo: (id: SettingsSectionId) => void
}) {
  const { t } = useTranslation()

  if (found.length === 0) {
    return <WindowNote>{t('settings.noResult')}</WindowNote>
  }

  return (
    <div className="flex flex-col gap-4">
      {sectionsOf(found).map(section => {
        const runs = found.filter(
          (hit): hit is Extract<SearchHit, { kind: 'fields' }> =>
            hit.section === section && hit.kind === 'fields',
        )
        return (
          <section key={section}>
            <button
              type="button"
              {...HINT_RIGHT(t('settings.searchSectionHint'))}
              onClick={() => onGo(section)}
              className={cn(WINDOW_GROUP_LABEL, 'hover:text-base-content')}
            >
              {t(findSection(section)?.labelKey ?? '')}
            </button>

            <SettingList
              descriptors={found.flatMap(hit =>
                hit.section === section && hit.kind === 'setting' ? [hit.descriptor] : [],
              )}
            />

            {runs.map(run => (
              <div key={hitId(run)}>
                {/* Several families on one screen: each run says whose fields these are. */}
                {runs.length > 1 && (
                  <p className={cn(WINDOW_CAPTION, 'mt-2')}>
                    {t(`settings.families.${run.id}`, { defaultValue: run.id })}
                  </p>
                )}
                <SettingSchemaList
                  fields={run.fields}
                  source={run.source}
                  scope={scope}
                  section={section}
                  words={fieldWords(run.scope)}
                />
              </div>
            ))}

            {found
              .filter(
                hit => hit.section === section && hit.kind !== 'setting' && hit.kind !== 'fields',
              )
              .map(hit => (
                <SettingsWindowResultRow key={hitId(hit)} hit={hit} onGo={() => onGo(section)} />
              ))}
          </section>
        )
      })}
    </div>
  )
}
