import { useTranslation } from 'react-i18next'
import { PropertyLine } from '@/components/PropertyLine'
import { PropertySection } from '@/components/PropertySection'
import { act } from '@/core/actions/registry'
import { formatDecimal } from '@/helpers/format'
import { HINT_LEFT } from '@/helpers/tooltip'
import type { ReliefLayer, TerrainEditLayer } from '@/model/world'
import { QuietButton } from './QuietButton'
import { RAMP_SLIDERS, setToolSettings } from './sculptFields'
import { SculptSliders } from './SculptRows'
import { useSculptSettings } from './sculptSettings'
import { sculptTargetOf } from './worldLayers'

/**
 * The Ramp tool: two presses on the terrain lay its ends, its width and side falloff are set
 * here, and « Ajouter la rampe » cuts or fills the slope into the edit layer, one undo step
 * (`terrain.ramp`).
 */
export function WorldToolsRamp({
  terrain,
  edit,
}: {
  terrain: ReliefLayer
  edit: TerrainEditLayer | undefined
}) {
  const { t, i18n } = useTranslation()
  const metres = (value: number) => formatDecimal(value, i18n.language, { digits: 1 })
  const ends = useSculptSettings(state => state.rampEnds)
  const width = useSculptSettings(state => state.rampWidth)
  const sideFalloff = useSculptSettings(state => state.rampSideFalloff)
  const [from, to] = ends
  const target = sculptTargetOf(terrain, edit)
  const why = !target ? t('world.needSculptEdit') : !to ? t('world.rampApplyNeed') : null
  const status = !from
    ? t('world.rampEndsNone')
    : !to
      ? t('world.rampEndsOne')
      : t('world.rampEndsTwo', {
          length: metres(Math.hypot(to.x - from.x, to.z - from.z)),
          from: metres(from.y),
          to: metres(to.y),
        })
  const apply = () => {
    if (!from || !to) return
    act('terrain.ramp', {
      id: terrain.id,
      ...(target ? { editId: target.id } : {}),
      from,
      to,
      width,
      sideFalloff,
    })
  }

  return (
    <PropertySection title={t('world.toolSettings')} scId="world.toolSettings">
      <SculptSliders sliders={RAMP_SLIDERS} />
      <PropertyLine
        label={t('world.rampEnds')}
        root="div"
        hint={HINT_LEFT(t('world.rampEndsHint'))}
      >
        <div className="text-text min-w-0 flex-1 truncate">{status}</div>
      </PropertyLine>
      <div className="flex justify-end gap-2">
        <QuietButton
          hint={t('world.rampResetHint')}
          idle={ends.length === 0}
          onClick={() => setToolSettings({ rampEnds: [] })}
        >
          {t('world.rampReset')}
        </QuietButton>
        <QuietButton variant="primary" hint={t('world.rampApplyHint')} why={why} onClick={apply}>
          {t('world.rampApply')}
        </QuietButton>
      </div>
    </PropertySection>
  )
}
