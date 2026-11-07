import { useTranslation } from 'react-i18next'
import {
  DEFAULT_FIELD_OF_VIEW,
  MAX_FIELD_OF_VIEW,
  MIN_FIELD_OF_VIEW,
  SKYBOX_VIEWS,
} from '@shared/domain/skybox'
import { PropertySection } from '@/components/PropertySection'
import { SelectField } from '@/components/SelectField'
import { SliderField } from '@/components/SliderField'
import { ToggleField } from '@/components/ToggleField'
import { act } from '@/core/actions/registry'
import { resetTo } from '@/helpers/resetTo'
import { HINT_LEFT } from '@/helpers/tooltip'
import { skyboxViewOf, useSkyboxViews } from '@/stores/skyboxViews'
import { SKYBOX_VIEW_LABELS } from '../skyboxTools'

/**
 * How the document in the centre is being LOOKED AT — never what it is. Sections of Details rather
 * than a menu over the viewport, which would cover the one thing the space exists to show.
 */
export function SkyboxDetailsView({ path }: { path: string }) {
  const { t } = useTranslation()
  const settings = useSkyboxViews(state => skyboxViewOf(state, path))
  const set = (patch: Record<string, unknown>): void =>
    act('skybox.setView', { path, ...patch }, 'ui')

  return (
    <>
      <PropertySection title={t('view.projection')} scId="view">
        <SelectField
          label={t('view.mode')}
          scId="view.mode"
          value={settings.view}
          options={SKYBOX_VIEWS.map(candidate => ({
            value: candidate,
            label: t(SKYBOX_VIEW_LABELS[candidate]),
          }))}
          onChange={view => set({ view })}
          hint={HINT_LEFT(t('view.modeHint'))}
        />

        <SliderField
          label={t('skybox.fieldOfView')}
          hint={HINT_LEFT(t('skybox.fieldOfViewHint'))}
          value={settings.fieldOfView}
          min={MIN_FIELD_OF_VIEW}
          max={MAX_FIELD_OF_VIEW}
          step={1}
          scId="view.fieldOfView"
          onChange={fieldOfView => set({ fieldOfView })}
          onReset={resetTo(settings.fieldOfView, DEFAULT_FIELD_OF_VIEW, fieldOfView =>
            set({ fieldOfView }),
          )}
        />
      </PropertySection>

      <PropertySection title={t('view.helpers')} scId="view.helpers">
        <ToggleField
          label={t('skybox.testObjects')}
          hint={HINT_LEFT(t('skybox.testObjectsHint'))}
          value={settings.probes}
          onChange={probes => set({ probes })}
          scId="view.probes"
        />
      </PropertySection>
    </>
  )
}
