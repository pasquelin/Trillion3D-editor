import { needSentence } from '@/features/details/fieldNeeds'
import { useTranslation } from 'react-i18next'
import { PANEL_SCROLL } from '@/components/panelStyles'
import { PropertySection } from '@/components/PropertySection'
import { SliderField } from '@/components/SliderField'
import { tipOf } from '@/components/fieldDisabled'
import { cn } from '@/helpers/cn'
import type { ReliefLayer, TerrainEditLayer } from '@/model/world'
import { act } from '@/core/actions/registry'
import { editWait, type LayerWait } from './layerWaits'
import { useArmed } from './worldLayers'
import { WorldToolsScatterAssets } from './WorldToolsScatterAssets'
import { WorldToolsScatterRules } from './WorldToolsScatterRules'
import { WorldToolsTerrain } from './WorldToolsTerrain'

/** An edit layer's own weight: AI Desktop Studio's alpha slider (`WorldToolsBrushes.tsx`). */
function EditSection({ terrain, edit }: { terrain: ReliefLayer; edit: TerrainEditLayer }) {
  const { t } = useTranslation()
  const said = (wait: LayerWait | null) => (wait ? needSentence(t, wait, null) : undefined)
  const alpha = (value: number) =>
    act('terrain.updateEdit', { id: terrain.id, editId: edit.id, alpha: value })
  const blocked = said(editWait(terrain, edit))
  return (
    <PropertySection title={t('world.editLayer')} scId="world.editLayer">
      <SliderField
        label={t('world.alpha')}
        hint={tipOf(t('world.alphaHint'), blocked)}
        disabled={blocked !== undefined}
        scId="world.alpha"
        value={edit.alpha}
        min={-1}
        max={1}
        step={0.05}
        onChange={alpha}
        onReset={edit.alpha === 1 ? undefined : () => alpha(1)}
      />
    </PropertySection>
  )
}

/** Whether Landscape mode has a layer the Details panel should show instead of an actor. */
export function useLandscapeDetails(): boolean {
  const { terrain, scatter } = useArmed()
  return Boolean(terrain ?? scatter)
}

/**
 * The armed world layer in the Details panel, as any selected object shows there: a
 * terrain's placement and heights, an edit layer's weight, a scatter's rules and props. What the
 * tools work WITH stays in the Landscape panel; what the layer IS reads here. A row waiting on
 * something stays greyed, saying what (`layerWaits.ts`).
 */
export function LandscapeDetails() {
  const { t } = useTranslation()
  const { terrain, edit, scatter } = useArmed()
  return (
    <div className={cn(PANEL_SCROLL, 'overflow-x-hidden')}>
      {scatter ? (
        <>
          <PropertySection title={t('world.models')} scId="world.models">
            <WorldToolsScatterAssets scatter={scatter} />
          </PropertySection>
          <WorldToolsScatterRules scatter={scatter} />
        </>
      ) : null}
      {terrain ? (
        <>
          {edit ? <EditSection terrain={terrain} edit={edit} /> : null}
          <WorldToolsTerrain terrain={terrain} />
        </>
      ) : null}
    </div>
  )
}
