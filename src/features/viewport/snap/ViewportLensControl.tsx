import { mdiCameraIris } from '@mdi/js'
import { useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { SliderField } from '@/components/SliderField'
import { FLYOUT_FORM } from '@/components/styles'
import { ToggleMenu } from '@/components/ToggleMenu/ToggleMenu'
import { act } from '@/core/actions/registry'
import { cn } from '@/helpers/cn'
import { currentViewport, watchViewport } from '@/engine/viewportRegistry'
import { formatDecimal } from '@/helpers/format'
import { resetTo } from '@/helpers/resetTo'
import { HINT_LEFT, tipFor } from '@/helpers/tooltip'
import { useEditorStore } from '@/stores/editor'
import { LENS_FOV, LENS_NEAR } from '../viewLens'

/** What the engine draws with before anything is asked: read off the mounted view. */
const ENGINE_LENS = { fov: 50, near: 0.1 }

const setLens = (patch: { fov?: number | null; near?: number | null }) =>
  act('viewport.setLens', patch, 'ui')

/**
 * The editor camera's lens — its field of view and near plane — beside the camera's speed, the
 * other setting of the eye one changes while working. Kept for the visit, never in the level; a
 * reset gives a field back to the engine.
 */
export function ViewportLensControl() {
  const { t, i18n } = useTranslation()
  const lens = useEditorStore(state => state.lens)
  const rest = useSyncExternalStore(
    watchViewport,
    () => currentViewport()?.lensDefaults() ?? ENGINE_LENS,
  )
  const fov = lens.fov ?? rest.fov
  const near = lens.near ?? rest.near
  const degrees = (value: number) =>
    t('snapBar.angleValue', { value: formatDecimal(value, i18n.language, { digits: 0 }) })

  return (
    <ToggleMenu
      icon={mdiCameraIris}
      scId="snapBar.lens"
      label={t('snapBar.lens')}
      description={t('snapBar.lensHint')}
      tooltip={tipFor('horizontal')}
      value={degrees(fov)}
      widest={degrees(LENS_FOV.max)}
      valueName={t('snapBar.lensSettings')}
      rowCount={2}
      rows={() => (
        <div className={cn(FLYOUT_FORM, 'w-96')}>
          <SliderField
            label={t('snapBar.lensFov')}
            scId="snapBar.lensFov"
            hint={HINT_LEFT(t('snapBar.lensFovHint'))}
            value={fov}
            min={LENS_FOV.min}
            max={LENS_FOV.max}
            step={LENS_FOV.step}
            onChange={value => setLens({ fov: value })}
            onReset={resetTo(lens.fov, null, () => setLens({ fov: null }))}
          />
          <SliderField
            label={t('snapBar.lensNear')}
            scId="snapBar.lensNear"
            hint={HINT_LEFT(t('snapBar.lensNearHint'))}
            value={near}
            min={LENS_NEAR.min}
            max={LENS_NEAR.max}
            step={LENS_NEAR.step}
            onChange={value => setLens({ near: value })}
            onReset={resetTo(lens.near, null, () => setLens({ near: null }))}
          />
        </div>
      )}
    />
  )
}
