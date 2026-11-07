import { useTranslation } from 'react-i18next'
import { PropertyLine } from '@/components/PropertyLine'
import { PropertySection } from '@/components/PropertySection'
import { HINT_LEFT } from '@/helpers/tooltip'
import type { ReliefLayer, ReliefMask, TerrainEditLayer } from '@/model/world'
import { act } from '@/core/actions/registry'
import { WorldToolsMaskMenu } from './WorldToolsMaskMenu'
import { WorldToolsMaskRange } from './WorldToolsMaskRange'

/**
 * Where the armed edit layer changes the relief (AI Desktop Studio's `WorldToolsMask`): the
 * settings of the column's Mask tool, which paints a painted mask. Its paint button is the column's.
 */
export function WorldToolsMask({
  terrain,
  edit,
}: {
  terrain: ReliefLayer
  edit: TerrainEditLayer
}) {
  const { t } = useTranslation()
  const heightMask = edit.mask?.kind === 'height' ? edit.mask : undefined
  const slopeMask = edit.mask?.kind === 'slope' ? edit.mask : undefined
  const setMask = (mask: ReliefMask | undefined): void => {
    act('terrain.setMask', {
      id: terrain.id,
      editId: edit.id,
      mask: mask ?? { kind: 'none' },
    })
  }

  return (
    <PropertySection title={t('world.mask')} scId="world.mask">
      <PropertyLine label={t('world.maskKind')} root="div" hint={HINT_LEFT(t('world.maskHint'))}>
        <WorldToolsMaskMenu terrain={terrain} edit={edit} setMask={setMask} />
      </PropertyLine>
      {heightMask ? (
        <WorldToolsMaskRange
          minScId="world.maskHeightMin"
          maxScId="world.maskHeightMax"
          value={heightMask}
          min={terrain.elevation.min}
          max={terrain.elevation.max}
          step={0.01}
          onChange={mask => setMask({ kind: 'height', ...mask })}
          onReset={edge =>
            setMask({
              kind: 'height',
              min: edge === 'min' ? terrain.elevation.min : heightMask.min,
              max: edge === 'max' ? terrain.elevation.max : heightMask.max,
            })
          }
        />
      ) : null}
      {slopeMask ? (
        <WorldToolsMaskRange
          minScId="world.maskSlopeMin"
          maxScId="world.maskSlopeMax"
          value={slopeMask}
          min={0}
          max={90}
          step={1}
          onChange={mask => setMask({ kind: 'slope', ...mask })}
          onReset={edge =>
            setMask({
              kind: 'slope',
              min: edge === 'min' ? 0 : slopeMask.min,
              max: edge === 'max' ? 90 : slopeMask.max,
            })
          }
        />
      ) : null}
    </PropertySection>
  )
}
