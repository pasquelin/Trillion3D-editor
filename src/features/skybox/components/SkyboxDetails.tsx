import { mdiTuneVariant } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import {
  DEFAULT_ENVIRONMENT,
  DEFAULT_SUN,
  type SkyboxEnvironment,
  type SunSettings,
} from '@shared/domain/skybox'
import { ColorField } from '@/components/ColorField'
import { EmptyState } from '@/components/EmptyState'
import { PANEL_SCROLL } from '@/components/panelStyles'
import { PropertyRow } from '@/components/PropertyRow'
import { PropertySection } from '@/components/PropertySection'
import { SliderField } from '@/components/SliderField'
import { ToggleField } from '@/components/ToggleField'
import { act } from '@/core/actions/registry'
import { EDIT_GESTURE } from '@/core/gesture'
import { cn } from '@/helpers/cn'
import { resetTo } from '@/helpers/resetTo'
import { HINT_LEFT } from '@/helpers/tooltip'
import { ENVIRONMENT_INTENSITY, SUN_AZIMUTH, SUN_ELEVATION, SUN_INTENSITY } from '@/model/skybox'
import { skyboxDocuments } from '../skyboxDocuments'
import { SkyboxDetailsAdjustments } from './SkyboxDetailsAdjustments'
import { SkyboxDetailsSource } from './SkyboxDetailsSource'
import { SkyboxDetailsView } from './SkyboxDetailsView'

/**
 * The sky in front — AI Desktop Studio's `SkyboxInspector`: how it is looked at, what it hangs, its
 * sun, its grading, what it lights, and what produced it. Every control is a uniform: nothing here
 * rewrites a pixel. Every one calls the action an agent would.
 */
export function SkyboxDetails({ path }: { path: string }) {
  const { t } = useTranslation()
  const content = skyboxDocuments.useEntries(state => state.entries[path]?.value)
  if (!content) return <EmptyState icon={mdiTuneVariant} message={t('skybox.document.loading')} />

  const onSun = <K extends keyof SunSettings>(key: K, value: SunSettings[K]): void =>
    act('skybox.setSun', { path, [key]: value }, 'ui')
  const onEnvironment = <K extends keyof SkyboxEnvironment>(
    key: K,
    value: SkyboxEnvironment[K],
  ): void => act('skybox.setEnvironment', { path, [key]: value }, 'ui')

  // Through the same actions, so ⌘Z takes a reset back the way it takes a drag back.
  const resetSun = <K extends keyof SunSettings>(key: K) =>
    resetTo(content.sun[key], DEFAULT_SUN[key], value => onSun(key, value))
  const resetEnvironment = <K extends keyof SkyboxEnvironment>(key: K) =>
    resetTo(content.environment[key], DEFAULT_ENVIRONMENT[key], value => onEnvironment(key, value))

  return (
    <div className={cn(PANEL_SCROLL, 'overflow-x-hidden')}>
      <SkyboxDetailsView path={path} />

      <SkyboxDetailsSource path={path} source={content.source?.path ?? null} />

      <PropertySection title={t('skybox.sun')} scId="skybox.sun">
        <SliderField
          label={t('skybox.elevation')}
          hint={HINT_LEFT(t('skybox.elevationHint'))}
          scId="skybox.elevation"
          value={content.sun.elevation}
          min={SUN_ELEVATION.min}
          max={SUN_ELEVATION.max}
          step={SUN_ELEVATION.step}
          onChange={value => onSun('elevation', value)}
          onReset={resetSun('elevation')}
          {...EDIT_GESTURE}
        />
        <SliderField
          label={t('skybox.azimuth')}
          hint={HINT_LEFT(t('skybox.azimuthHint'))}
          scId="skybox.azimuth"
          value={content.sun.azimuth}
          min={SUN_AZIMUTH.min}
          max={SUN_AZIMUTH.max}
          step={SUN_AZIMUTH.step}
          onChange={value => onSun('azimuth', value)}
          onReset={resetSun('azimuth')}
          {...EDIT_GESTURE}
        />
        <SliderField
          label={t('skybox.intensity')}
          hint={HINT_LEFT(t('skybox.intensityHint'))}
          scId="skybox.intensity"
          value={content.sun.intensity}
          min={SUN_INTENSITY.min}
          max={SUN_INTENSITY.max}
          step={SUN_INTENSITY.step}
          onChange={value => onSun('intensity', value)}
          onReset={resetSun('intensity')}
          {...EDIT_GESTURE}
        />
        <ColorField
          label={t('skybox.color')}
          hint={HINT_LEFT(t('skybox.colorHint'))}
          scId="skybox.color"
          value={content.sun.color}
          onChange={value => onSun('color', value)}
          onReset={resetSun('color')}
          {...EDIT_GESTURE}
        />
      </PropertySection>

      <PropertySection title={t('skybox.adjustments')} scId="skybox.adjustments">
        <SkyboxDetailsAdjustments path={path} adjustments={content.adjustments} />
      </PropertySection>

      <PropertySection title={t('skybox.environment')} scId="skybox.environment">
        <SliderField
          label={t('skybox.envIntensity')}
          hint={HINT_LEFT(t('skybox.envIntensityHint'))}
          scId="skybox.envIntensity"
          value={content.environment.intensity}
          min={ENVIRONMENT_INTENSITY.min}
          max={ENVIRONMENT_INTENSITY.max}
          step={ENVIRONMENT_INTENSITY.step}
          onChange={value => onEnvironment('intensity', value)}
          onReset={resetEnvironment('intensity')}
          {...EDIT_GESTURE}
        />
        <ToggleField
          label={t('skybox.showBackground')}
          hint={HINT_LEFT(t('skybox.showBackgroundHint'))}
          scId="skybox.showBackground"
          value={content.environment.showBackground}
          onChange={value => onEnvironment('showBackground', value)}
        />
      </PropertySection>

      {/* Read out, not typed into: three boxes that took a caret and dropped every keystroke. */}
      <PropertySection title={t('skybox.generation')} defaultOpen={false} scId="skybox.generation">
        <PropertyRow label={t('skybox.model')}>{content.generation?.modelLabel ?? ''}</PropertyRow>
        <PropertyRow label={t('skybox.prompt')} shape="wrap">
          {content.generation?.prompt ?? ''}
        </PropertyRow>
        <PropertyRow label={t('skybox.seed')}>{content.generation?.seed ?? ''}</PropertyRow>
      </PropertySection>
    </div>
  )
}
