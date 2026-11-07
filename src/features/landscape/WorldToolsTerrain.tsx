import { needSentence } from '@/features/details/fieldNeeds'
import { useTranslation } from 'react-i18next'
import { NumberField } from '@/components/NumberField'
import { PropertySection } from '@/components/PropertySection'
import { tipOf } from '@/components/fieldDisabled'
import type { ReliefLayer } from '@/model/world'
import { act } from '@/core/actions/registry'
import { terrainWaits, type LayerWait } from './layerWaits'

/**
 * The heights the armed terrain's samples span and where it stands: its properties, which AI
 * Desktop Studio sets in the scene's inspector and the Details panel shows here once it is armed.
 * No reset: a terrain's extent and heights are its own, and no default holds for them.
 */
export function WorldToolsTerrain({ terrain }: { terrain: ReliefLayer }) {
  const { t } = useTranslation()
  const said = (wait: LayerWait | null) => (wait ? needSentence(t, wait, null) : undefined)
  const update = (patch: Record<string, unknown>) =>
    act('terrain.update', { id: terrain.id, ...patch })
  const waits = terrainWaits(terrain)
  const heights = said(waits.heights)
  const place = said(waits.place)
  const { origin, size, elevation } = terrain

  return (
    <PropertySection title={t('world.terrain')} scId="world.terrain">
      <NumberField
        label={t('world.elevationMin')}
        hint={tipOf(t('world.elevationMinHint'), heights)}
        value={elevation.min}
        step={0.5}
        disabled={heights !== undefined}
        onChange={min => update({ elevation: { ...elevation, min } })}
        scId="world.elevationMin"
      />
      <NumberField
        label={t('world.elevationMax')}
        hint={tipOf(t('world.elevationMaxHint'), heights)}
        value={elevation.max}
        step={0.5}
        disabled={heights !== undefined}
        onChange={max => update({ elevation: { ...elevation, max } })}
        scId="world.elevationMax"
      />
      <NumberField
        label={t('world.sizeX')}
        hint={tipOf(t('world.sizeXHint'), place)}
        value={size.x}
        min={0.1}
        step={1}
        disabled={place !== undefined}
        onChange={x => update({ size: { ...size, x } })}
        scId="world.sizeX"
      />
      <NumberField
        label={t('world.sizeZ')}
        hint={tipOf(t('world.sizeZHint'), place)}
        value={size.z}
        min={0.1}
        step={1}
        disabled={place !== undefined}
        onChange={z => update({ size: { ...size, z } })}
        scId="world.sizeZ"
      />
      <NumberField
        label={t('world.originX')}
        hint={tipOf(t('world.originXHint'), place)}
        value={origin.x}
        step={0.5}
        disabled={place !== undefined}
        onChange={x => update({ origin: { ...origin, x } })}
        scId="world.originX"
      />
      <NumberField
        label={t('world.originZ')}
        hint={tipOf(t('world.originZHint'), place)}
        value={origin.z}
        step={0.5}
        disabled={place !== undefined}
        onChange={z => update({ origin: { ...origin, z } })}
        scId="world.originZ"
      />
    </PropertySection>
  )
}
