import { useTranslation } from 'react-i18next'
import { STATUS_BUTTON } from '@/components/styles'
import { act } from '@/core/actions/registry'
import { useFrameReadout } from '@/engine/frameReadout'
import { useModuleOn } from '@/engine/openProjectModules'
import { cn } from '@/helpers/cn'
import { HINT_BOTTOM } from '@/helpers/tooltip'
import { useBytes } from '@/hooks/useBytes'
import { useEditorStore } from '@/stores/editor'

/**
 * What the engine draws and holds, always in sight; a click opens its own panel of statistics on
 * the world in front. A dash at rest: a world draws only when something changed.
 */
export function EngineReadout() {
  const { t } = useTranslation()
  const size = useBytes()
  const { fps, gpuBytes, heapBytes } = useFrameReadout()
  const shown = useEditorStore(state => state.engineStats)
  // The panel it opens is the stats module's: with the module off, the figures alone, no switch.
  const stats = useModuleOn('stats')
  const parts = [
    fps === null ? t('status.readoutIdle') : t('status.readoutFps', { fps }),
    ...(gpuBytes === null ? [] : [t('status.readoutGpu', { size: size(gpuBytes) })]),
    ...(heapBytes === null ? [] : [t('status.readoutHeap', { size: size(heapBytes) })]),
  ]
  if (!stats)
    return (
      <span
        {...HINT_BOTTOM(t('status.readoutFiguresHint'))}
        className={cn(STATUS_BUTTON, 'me-3 tabular-nums')}
        data-sc="header.readout"
      >
        {parts.join(' · ')}
      </span>
    )
  return (
    <button
      type="button"
      aria-pressed={shown}
      data-sc="header.readout"
      {...HINT_BOTTOM(t('status.readoutHint'))}
      className={cn(STATUS_BUTTON, 'me-3 cursor-pointer tabular-nums', shown && 'text-text')}
      onClick={() => act('engine.debug', { stats: !shown })}
    >
      {parts.join(' · ')}
    </button>
  )
}
