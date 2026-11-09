import { useTranslation } from 'react-i18next'
import { PropertyRow } from '@/components/PropertyRow'
import { PropertySection } from '@/components/PropertySection'
import { SliderField } from '@/components/SliderField'
import { act } from '@/core/actions/registry'
import { EDIT_GESTURE } from '@/core/gesture'
import type { Layer, LayerAdjustment } from '@/engines/canvas/canvasState'
import { resetTo } from '@/helpers/resetTo'
import { HINT_LEFT } from '@/helpers/tooltip'
import { AdjustmentSettings } from './AdjustmentSettings'
import { ADJUSTMENT_WORDS } from './layerWords'

/** An adjustment at full strength, as it is added. */
const FULL = 1

type Props = { path: string; layer: Layer; adjustment: LayerAdjustment }

/**
 * The adjustment picked in the Layers panel: what it is and the layer it grades, its opacity, then
 * its settings — each the `image.setAdjustment` field of the same name, aimed at that adjustment,
 * a slider dragged being one undo step. Its eye is its row's, in the Layers panel.
 */
export function LayerAdjustmentDetails({ path, layer, adjustment }: Props) {
  const { t } = useTranslation()
  const target = { layerId: layer.id, adjustmentId: adjustment.id }
  const set = (fields: Record<string, unknown>) =>
    act('image.setAdjustment', { path, ...target, ...fields }, 'ui')

  return (
    <>
      <PropertySection title={t('imageDetails.adjustment')} scId="image.layerAdjustment">
        <PropertyRow label={t('imageDetails.kind')}>
          {t(ADJUSTMENT_WORDS[adjustment.kind].label)}
        </PropertyRow>
        <PropertyRow label={t('imageDetails.layer')}>{layer.name}</PropertyRow>
        <SliderField
          {...EDIT_GESTURE}
          label={t('imageDetails.opacity')}
          hint={HINT_LEFT(t('imageDetails.adjustmentOpacityHint'))}
          value={adjustment.opacity}
          min={0}
          max={1}
          step={0.01}
          scId="image.adjustmentOpacity"
          onChange={opacity => set({ opacity })}
          onReset={resetTo(adjustment.opacity, FULL, opacity => set({ opacity }))}
        />
      </PropertySection>
      <AdjustmentSettings
        path={path}
        kind={adjustment.kind}
        params={adjustment.params}
        target={target}
      />
    </>
  )
}
