import { mdiTerrain } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { EmptyState } from '@/components/EmptyState'
import { PANEL_SCROLL } from '@/components/panelStyles'
import { PropertySection } from '@/components/PropertySection'
import { cn } from '@/helpers/cn'
import { useLevelStore } from '@/stores/level'
import { litTool, useLandscapeStore } from './landscapeStore'
import { WorldList } from './WorldList'
import { WorldTools } from './WorldTools'
import { setBrush } from './worldLayers'

/**
 * The Landscape mode's panel: AI Desktop Studio's World panel (`WorldPanel.tsx`), the level's
 * terrains, edit layers and scatters over the settings of the tool lit in the viewport's column,
 * laid out one section per question, nothing but settings: the
 * tools themselves are the column's. The armed layer's own properties are the Details panel's.
 */
export function LandscapePanel() {
  const { t } = useTranslation()
  const open = useLevelStore(state => state.level !== null)
  const any = useLevelStore(state => (state.level?.world?.layers.length ?? 0) > 0)
  const tool = useLandscapeStore(litTool)

  if (!open) return <EmptyState icon={mdiTerrain} message={t('world.noDocument')} />
  // An empty level offers its way in, column or no column: the two Manage tools that make one.
  if (!any && tool !== 'create' && tool !== 'import')
    return (
      <EmptyState
        icon={mdiTerrain}
        message={t('world.emptyLevel')}
        action={{
          label: t('world.newLandscape'),
          hint: t('world.newLandscapeHint'),
          onClick: () => setBrush({ tool: 'create' }),
        }}
        secondary={{
          label: t('world.importHeightmap'),
          hint: t('world.importHeightmapHint'),
          onClick: () => setBrush({ tool: 'import' }),
        }}
      />
    )
  return (
    <div className={cn(PANEL_SCROLL, 'overflow-x-hidden')}>
      {any && (
        <PropertySection title={t('world.layers')} scId="world.layers">
          <WorldList />
        </PropertySection>
      )}
      <WorldTools />
    </div>
  )
}
