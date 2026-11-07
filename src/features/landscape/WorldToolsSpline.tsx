import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { NumberField } from '@/components/NumberField'
import { PropertyLine } from '@/components/PropertyLine'
import { PropertySection } from '@/components/PropertySection'
import { SelectField } from '@/components/SelectField'
import { SliderField } from '@/components/SliderField'
import { TextField } from '@/components/TextField'
import { ToggleField } from '@/components/ToggleField'
import { act } from '@/core/actions/registry'
import { EDIT_GESTURE } from '@/core/gesture'
import { formatDecimal } from '@/helpers/format'
import { HINT_LEFT } from '@/helpers/tooltip'
import {
  DEFAULT_SPLINE,
  DEFAULT_SPLINE_POINT,
  type LandscapeSpline,
  type SplinePoint,
} from '@/model/landscape'
import { splineEditOf } from '@/model/landscapeEdits'
import { GROUND_MATERIAL_CHANNELS, type ReliefLayer } from '@/model/world'
import { useLevelStore } from '@/stores/level'
import { QuietButton } from './QuietButton'
import { splineLength } from './sculptSpline'
import { useSplineSelection } from './splineSelection'

const NO_PAINT = 'none'
const NO_SPLINE = ''

/** The slider bounds for a control point's width and side falloff, and a spline's end falloff. */
const BOUNDS = { width: { min: 0.5, max: 200 }, falloff: { min: 0, max: 100 } }

/**
 * The landscape splines saved in the scene: the terrain's splines to pick from, the picked
 * one's settings and those of its picked control point, and « Appliquer au terrain »
 * (`terrain.applySplines`). Points are laid, dragged, inserted and removed in the viewport
 * (`terrainSplineEdit.ts`); every change is an action, one undo step.
 */
export function WorldToolsSpline({ terrain }: { terrain: ReliefLayer }) {
  const { t, i18n } = useTranslation()
  const all = useLevelStore(state => state.level?.landscape?.splines)
  const splines = useMemo(
    () => (all ?? []).filter(spline => spline.terrainId === terrain.id),
    [all, terrain.id],
  )
  const picked = useSplineSelection()
  const spline = splines.find(one => one.id === picked.splineId)
  const point = spline && picked.point !== null ? spline.points[picked.point] : undefined
  const reserved = useLevelStore(state =>
    state.level ? splineEditOf(state.level, terrain.id) : null,
  )
  // A road still in the ground with no spline left to draw it is wiped by applying again.
  const leftover = terrain.edits.some(
    edit => edit.id === reserved && (edit.sculpt?.chunks.length ?? 0) > 0,
  )
  const ready = leftover || splines.some(one => one.points.length >= 2)
  const status = !spline
    ? t('world.splineNoneHint')
    : t('world.splinePointsCount', {
        count: spline.points.length,
        length: formatDecimal(splineLength(spline.points), i18n.language, { digits: 1 }),
      })

  return (
    <>
      <PropertySection title={t('world.toolSettings')} scId="world.toolSettings">
        <SelectField<string>
          label={t('world.splinePicked')}
          hint={HINT_LEFT(t('world.splinePickedHint'))}
          value={spline?.id ?? NO_SPLINE}
          options={[
            { value: NO_SPLINE, label: t('world.splineNew') },
            ...splines.map(one => ({ value: one.id, label: one.name })),
          ]}
          onChange={value =>
            act('terrain.selectSpline', {
              splineId: value === NO_SPLINE ? null : value,
            })
          }
          scId="world.splinePicked"
        />
        <PropertyLine
          label={t('world.splinePoints')}
          root="div"
          hint={HINT_LEFT(t('world.splinePointsHint'))}
        >
          <div className="text-text min-w-0 flex-1 truncate">{status}</div>
        </PropertyLine>
        <div className="flex flex-wrap justify-end gap-2">
          <QuietButton
            hint={t('world.splineRemoveHint')}
            why={spline ? null : t('world.splineNoneHint')}
            onClick={() => spline && act('terrain.removeSpline', { splineId: spline.id })}
          >
            {t('world.splineRemove')}
          </QuietButton>
          <QuietButton
            variant="primary"
            hint={t('world.splineApplyHint')}
            why={ready ? null : t('world.splineApplyNeed')}
            onClick={() => act('terrain.applySplines', { id: terrain.id })}
          >
            {t('world.splineApply')}
          </QuietButton>
        </div>
      </PropertySection>
      {spline ? <SplineFields spline={spline} /> : null}
      {spline && point && picked.point !== null ? (
        <PointFields spline={spline} index={picked.point} point={point} />
      ) : null}
    </>
  )
}

/** What the picked spline does to the ground: whether it raises or lowers, the layer it paints. */
function SplineFields({ spline }: { spline: LandscapeSpline }) {
  const { t } = useTranslation()
  const update = (patch: Record<string, unknown>) =>
    act('terrain.updateSpline', { splineId: spline.id, ...patch })
  return (
    <PropertySection title={t('world.splineSection')} scId="world.splineSection">
      <TextField
        label={t('world.splineName')}
        hint={HINT_LEFT(t('world.splineNameHint'))}
        value={spline.name}
        onChange={name => update({ name })}
        scId="world.splineName"
      />
      <ToggleField
        label={t('world.splineRaise')}
        hint={HINT_LEFT(t('world.splineRaiseHint'))}
        value={spline.raise}
        onChange={raise => update({ raise })}
        onReset={() => update({ raise: DEFAULT_SPLINE.raise })}
        scId="world.splineRaise"
      />
      <ToggleField
        label={t('world.splineLower')}
        hint={HINT_LEFT(t('world.splineLowerHint'))}
        value={spline.lower}
        onChange={lower => update({ lower })}
        onReset={() => update({ lower: DEFAULT_SPLINE.lower })}
        scId="world.splineLower"
      />
      <SelectField<string>
        label={t('world.splinePaint')}
        hint={HINT_LEFT(t('world.splinePaintHint'))}
        value={spline.paint ?? NO_PAINT}
        options={[
          { value: NO_PAINT, label: t('world.splinePaintNone') },
          ...GROUND_MATERIAL_CHANNELS.map(value => ({
            value,
            label: t(`world.groundChannel_${value}`),
          })),
        ]}
        onChange={value =>
          update({ paint: GROUND_MATERIAL_CHANNELS.find(channel => channel === value) ?? null })
        }
        scId="world.splinePaint"
      />
      <SliderField
        label={t('world.splineEndFalloff')}
        hint={HINT_LEFT(t('world.splineEndFalloffHint'))}
        value={spline.endFalloff}
        {...BOUNDS.falloff}
        step={0.5}
        onChange={endFalloff => update({ endFalloff })}
        onReset={() => update({ endFalloff: DEFAULT_SPLINE.endFalloff })}
        scId="world.splineEndFalloff"
        {...EDIT_GESTURE}
      />
    </PropertySection>
  )
}

/** The picked control point: its height, its width and its side falloff, each point its own. */
function PointFields({
  spline,
  index,
  point,
}: {
  spline: LandscapeSpline
  index: number
  point: SplinePoint
}) {
  const { t } = useTranslation()
  const set = (patch: Record<string, unknown>) =>
    act('terrain.setSplinePoint', { splineId: spline.id, index, ...patch })
  return (
    <PropertySection
      title={t('world.splinePointSection', { index: index + 1 })}
      scId="world.splinePointSection"
    >
      <NumberField
        label={t('world.splinePointHeight')}
        hint={HINT_LEFT(t('world.splinePointHeightHint'))}
        value={point.y}
        step={0.1}
        onChange={y => set({ y })}
        scId="world.splinePointHeight"
        {...EDIT_GESTURE}
      />
      <SliderField
        label={t('world.splineWidth')}
        hint={HINT_LEFT(t('world.splineWidthHint'))}
        value={point.width}
        {...BOUNDS.width}
        step={0.5}
        onChange={width => set({ width })}
        onReset={() => set({ width: DEFAULT_SPLINE_POINT.width })}
        scId="world.splineWidth"
        {...EDIT_GESTURE}
      />
      <SliderField
        label={t('world.splineSideFalloff')}
        hint={HINT_LEFT(t('world.splineSideFalloffHint'))}
        value={point.sideFalloff}
        {...BOUNDS.falloff}
        step={0.5}
        onChange={sideFalloff => set({ sideFalloff })}
        onReset={() => set({ sideFalloff: DEFAULT_SPLINE_POINT.sideFalloff })}
        scId="world.splineSideFalloff"
        {...EDIT_GESTURE}
      />
      <div className="flex flex-wrap justify-end gap-2">
        <QuietButton hint={t('world.splineSnapHint')} onClick={() => set({ snapToGround: true })}>
          {t('world.splineSnap')}
        </QuietButton>
        <QuietButton
          hint={t('world.splineRemovePointHint')}
          onClick={() => act('terrain.removeSplinePoint', { splineId: spline.id, index })}
        >
          {t('world.splineRemovePoint')}
        </QuietButton>
      </div>
    </PropertySection>
  )
}
