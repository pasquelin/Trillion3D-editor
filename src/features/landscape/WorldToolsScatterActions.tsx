import { useTranslation } from 'react-i18next'
import { SelectField } from '@/components/SelectField'
import { HINT_LEFT } from '@/helpers/tooltip'
import {
  GROUND_MATERIAL_CHANNELS,
  type GroundMaterialChannel,
  type ScatterLayer,
} from '@/model/world'
import { paintedTerrainUnder } from './groundMaterials'
import { useLandscapeStore } from './landscapeStore'
import { QuietButton } from './QuietButton'
import { act } from '@/core/actions/registry'
import { setBrush, useWorldLayers } from './worldLayers'

/**
 * What the scatter brush works with besides its shape: the paint layer its mask can be derived
 * from, and the two commands on that mask. AI Desktop Studio's `WorldToolsScatterActions`; its
 * brush buttons are the viewport column's, its reroll the Details panel's.
 */
export function WorldToolsScatterActions({ scatter }: { scatter: ScatterLayer }) {
  const { t } = useTranslation()
  const channel = useLandscapeStore(state => state.armedWorld?.materialChannel) ?? 'r'
  const locked = scatter.locked ? t('world.scatterMaskLocked') : null
  const layers = useWorldLayers()
  // `terrainOps.ts`, `deriveScatterMask`: it reads the paint of the terrain under the scatter.
  const groundWaits =
    locked ?? (paintedTerrainUnder(layers, scatter) ? null : t('world.needGroundUnder'))

  return (
    <>
      <SelectField
        label={t('world.groundMaterial')}
        hint={HINT_LEFT(groundWaits ?? t('world.scatterGroundMaterialHint'))}
        disabled={groundWaits !== null}
        value={channel}
        options={GROUND_MATERIAL_CHANNELS.map(value => ({
          value,
          label: t(`world.groundChannel_${value}`),
        }))}
        onChange={(materialChannel: GroundMaterialChannel) =>
          setBrush({ layer: { kind: 'scatter', id: scatter.id, materialChannel } })
        }
        scId="world.scatterGroundMaterial"
      />
      <div className="flex flex-wrap justify-end gap-2">
        <QuietButton
          hint={t('world.clearMaskHint')}
          why={locked ?? (scatter.mask ? null : t('world.clearMaskNone'))}
          onClick={() => act('terrain.setScatterMask', { id: scatter.id, mask: { kind: 'none' } })}
        >
          {t('world.clearMask')}
        </QuietButton>
        <QuietButton
          variant="primary"
          hint={t('world.generateAutomaticallyHint')}
          why={groundWaits}
          onClick={() => act('terrain.deriveScatterMask', { id: scatter.id, channel })}
        >
          {t('world.generateAutomatically')}
        </QuietButton>
      </div>
    </>
  )
}
