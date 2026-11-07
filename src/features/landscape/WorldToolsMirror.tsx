import { useTranslation } from 'react-i18next'
import { NumberField } from '@/components/NumberField'
import { PropertySection } from '@/components/PropertySection'
import { act } from '@/core/actions/registry'
import { HINT_LEFT } from '@/helpers/tooltip'
import type { ReliefLayer, TerrainEditLayer } from '@/model/world'
import { QuietButton } from './QuietButton'
import { MIRROR_SLIDERS, setToolSettings } from './sculptFields'
import { SculptSelect, SculptSliders } from './SculptRows'
import { mirrorMiddle, MirrorOperation, useSculptSettings } from './sculptSettings'
import { sculptTargetOf } from './worldLayers'

/**
 * The Mirror tool: which half is copied onto the other, where the line runs (the viewport draws
 * it), how wide the seam blends, and « Appliquer le miroir », one undo step (`terrain.mirror`).
 */
export function WorldToolsMirror({
  terrain,
  edit,
}: {
  terrain: ReliefLayer
  edit: TerrainEditLayer | undefined
}) {
  const { t } = useTranslation()
  const operation = useSculptSettings(state => state.mirrorOperation)
  const point = useSculptSettings(state => state.mirrorPoint)
  const smoothing = useSculptSettings(state => state.mirrorSmoothing)
  const target = sculptTargetOf(terrain, edit)
  const middle = mirrorMiddle(terrain, operation)
  const apply = () => {
    if (!target) return
    act('terrain.mirror', {
      id: terrain.id,
      editId: target.id,
      operation,
      point,
      smoothing,
    })
  }

  return (
    <PropertySection title={t('world.toolSettings')} scId="world.toolSettings">
      <SculptSelect
        setting="mirrorOperation"
        options={MirrorOperation.options}
        wordOf={value => `world.mirrorOperation_${value}`}
      />
      <NumberField
        label={t('world.mirrorPoint')}
        hint={HINT_LEFT(t('world.mirrorPointHint'))}
        value={point ?? middle}
        step={0.5}
        onChange={mirrorPoint => setToolSettings({ mirrorPoint })}
        onReset={() => setToolSettings({ mirrorPoint: null })}
        scId="world.mirrorPoint"
      />
      <SculptSliders sliders={MIRROR_SLIDERS} />
      <div className="flex justify-end">
        <QuietButton
          variant="primary"
          hint={t('world.mirrorApplyHint')}
          why={target ? null : t('world.needSculptEdit')}
          onClick={apply}
        >
          {t('world.mirrorApply')}
        </QuietButton>
      </div>
    </PropertySection>
  )
}
