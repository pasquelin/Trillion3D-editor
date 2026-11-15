import { useTranslation } from 'react-i18next'
import { useModuleOn } from '@/engine/openProjectModules'
import { PropertySection } from '@/components/PropertySection'
import { ToggleField } from '@/components/ToggleField'
import { needOn, needSentence } from '@/features/details/fieldNeeds'
import { rowState } from '@/components/fieldDisabled'
import { HINT_LEFT } from '@/helpers/tooltip'
import { useEditorStore } from '@/stores/editor'
import { act } from '@/core/actions/registry'

/**
 * What the image costs, beside how fine it is drawn — ADS puts its Statistics next to its quality.
 * The editor's, not the project's: no game ships with them. Folded: nobody sets a game's look here.
 * The stats module's overlay: none of it while the project switches the module off.
 */
export function QualityDebugSection() {
  const { t } = useTranslation()
  const on = useModuleOn('stats')
  const stats = useEditorStore(state => state.engineStats)
  const debug = useEditorStore(state => state.engineDebug)
  if (!on) return null
  const waits = !stats && !debug
  const statsFirst = needSentence(t, needOn('environment.stats'), null)

  return (
    <PropertySection
      title={t('environment.debug')}
      description={t('quality.debugHint')}
      defaultOpen={false}
      scId="quality.debug"
    >
      <ToggleField
        label={t('environment.stats')}
        value={stats}
        hint={HINT_LEFT(t('quality.statsHint'))}
        scId="quality.stats"
        onChange={next => act('engine.debug', { stats: next })}
      />
      {/* Only the statistics panel reads the profile (`world.cpuSteps`, the frame report): without
          it, the box would add a cost and show nothing. Left on, it stays free, to be turned off. */}
      <ToggleField
        label={t('quality.profiling')}
        value={debug}
        {...rowState(t('quality.profilingHint'), waits ? statsFirst : undefined)}
        scId="quality.profiling"
        onChange={next => act('engine.debug', { debug: next })}
      />
    </PropertySection>
  )
}
