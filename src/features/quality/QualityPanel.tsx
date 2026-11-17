import { mdiSpeedometer } from '@mdi/js'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EmptyState } from '@/components/EmptyState'
import { PANEL_SCROLL } from '@/components/panelStyles'
import { runAction } from '@/core/actions/registry'
import { mergedSettings } from '@/engine/engineSettings'
import type { QualityChange } from '@/features/engine/quality'
import type { Scope } from '@/features/settings/sections'
import { useSceneRefusal } from '@/features/sequenceEditor/workingScene'
import { cn } from '@/helpers/cn'
import { useEngineSchema } from '@/hooks/useEngineSchema'
import { useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import type { QualitySection } from './qualitySection'
import { QualityDebugSection } from './QualityDebugSection'
import { QualityGroupsSection } from './QualityGroupsSection'
import { QualityPresetSection } from './QualityPresetSection'
import { QualityResolutionSection } from './QualityResolutionSection'
import { useLiveQuality } from './useLiveQuality'

/**
 * The engine's quality settings as a dock panel: the preset and the GPU measure, the
 * resolution, the seven groups, and the engine's statistics. Every row writes through an action
 * (`engine.setQuality`, `engine.benchmark`, `engine.debug`) and reads what the viewport draws
 * through `engine.quality`, as an agent does.
 */
export function QualityPanel() {
  const { t, i18n } = useTranslation()
  const schema = useEngineSchema()
  const project = useProjectStore(state => state.project)
  // The settings alone: an actor dragged in the viewport does not redraw the panel.
  const levelSettings = useLevelStore(state => state.level?.settings)
  const [asked, setScope] = useState<Scope>('project')
  const levelRefused = useSceneRefusal(t('quality.needs.scene'))
  const { state: live, levels } = useLiveQuality()
  if (!project) return <EmptyState icon={mdiSpeedometer} message={t('common.noProject')} />
  if (!schema) return null
  const scope = levelRefused === null ? asked : 'project'
  // The level's page shows what the level gets: its own settings over the project's.
  const settings =
    scope === 'level' && levelSettings
      ? mergedSettings(project, { settings: levelSettings })
      : project.engine
  const section: QualitySection = {
    schema,
    quality: settings?.quality ?? {},
    live,
    levels,
    words: { t, language: i18n.language },
    // The result answered: a scale the engine refuses lets the dragged value go.
    set: (change: QualityChange) => runAction('engine.setQuality', { scope, ...change }, 'ui'),
  }

  return (
    <div className={cn(PANEL_SCROLL, 'overflow-x-hidden')}>
      <QualityPresetSection
        section={section}
        scope={scope}
        onScope={setScope}
        levelRefused={levelRefused}
      />
      <QualityResolutionSection section={section} />
      <QualityGroupsSection section={section} />
      <QualityDebugSection />
    </div>
  )
}
