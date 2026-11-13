import { mdiRun } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { ToggleMenu } from '@/components/ToggleMenu/ToggleMenu'
import { currentNavigation } from '@/engine/viewportRegistry'
import { tipFor } from '@/helpers/tooltip'
import { FLY_SPEED, useBindings } from '@/stores/bindings'
import { useEditorStore } from '@/stores/editor'
import { useSpeedReading } from './snapControls'
import { ViewportSpeedMenu } from './ViewportSpeedMenu'

/**
 * How fast the camera travels (AI Desktop Studio's `SceneSpeedControl`): the session speed the
 * wheel writes in flight, else the one the navigation settings keep.
 */
export function ViewportSpeedControl() {
  const { t } = useTranslation()
  const session = useEditorStore(state => state.flySpeed)
  const kept = useBindings(state => state.flySpeed)
  const speedReading = useSpeedReading()
  const flying = session ?? kept

  return (
    <ToggleMenu
      icon={mdiRun}
      scId="snapBar.speed"
      label={t('snapBar.speed')}
      description={t('snapBar.speedHint')}
      tooltip={tipFor('horizontal')}
      value={speedReading(flying)}
      widest={speedReading(FLY_SPEED.max)}
      valueName={t('snapBar.speed')}
      rowCount={2}
      rows={close => (
        <ViewportSpeedMenu
          speed={flying}
          onChoose={speed => currentNavigation()?.setFlySpeed(speed)}
          onClose={close}
        />
      )}
    />
  )
}
