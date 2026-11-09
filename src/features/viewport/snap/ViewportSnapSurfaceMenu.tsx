import { useTranslation } from 'react-i18next'
import { DEFAULT_SETTINGS, SURFACE_OFFSET } from '@shared/domain/settings'
import { SliderField } from '@/components/SliderField'
import { FLYOUT_FORM } from '@/components/styles'
import { ToggleField } from '@/components/ToggleField'
import { act } from '@/core/actions/registry'
import { cn } from '@/helpers/cn'
import { resetTo } from '@/helpers/resetTo'
import { HINT_LEFT } from '@/helpers/tooltip'
import { useSettings } from '@/stores/appearance'

type ViewportSnapSurfaceMenuProps = {
  /** The snap is on: `viewport.ts` reads how it lands only while it lays something down. */
  armed: boolean
}

const setSurface = (patch: { align?: boolean; offset?: number }) =>
  act('viewport.setSurfaceSnap', patch, 'ui')

/**
 * AI Desktop Studio's `SceneSnapSurfaceMenu`: the one snap whose menu is a form — laying something
 * down has no list of amounts, it has how it lands. Both are preferences, kept for the person like
 * the studio's; only the switch is for the visit.
 */
export function ViewportSnapSurfaceMenu({ armed }: ViewportSnapSurfaceMenuProps) {
  const { t } = useTranslation()
  // The menu does not arm it, unlike a step's: reaching for how it lands is not asking for the snap.
  const waits = armed ? undefined : HINT_LEFT(t('snapBar.needs.surfaceSnap'))
  const align = useSettings(state => state.settings.three.snapSurfaceAlign)
  const offset = useSettings(state => state.settings.three.snapSurfaceOffset)

  return (
    <div className={cn(FLYOUT_FORM, 'w-80')}>
      <ToggleField
        label={t('snapBar.surfaceAlign')}
        scId="snapBar.surfaceAlign"
        hint={waits}
        disabled={!armed}
        value={align}
        onChange={value => setSurface({ align: value })}
      />

      <SliderField
        label={t('snapBar.surfaceOffset')}
        scId="snapBar.surfaceOffset"
        hint={waits}
        disabled={!armed}
        value={offset}
        min={SURFACE_OFFSET.min}
        max={SURFACE_OFFSET.max}
        step={SURFACE_OFFSET.step}
        onChange={value => setSurface({ offset: value })}
        onReset={resetTo(offset, DEFAULT_SETTINGS.three.snapSurfaceOffset, value =>
          setSurface({ offset: value }),
        )}
      />
    </div>
  )
}
