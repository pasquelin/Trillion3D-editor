import { needSentence } from '@/features/details/fieldNeeds'
import { mdiDiceMultipleOutline } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { NumberField } from '@/components/NumberField'
import { PropertySection } from '@/components/PropertySection'
import { RangeField } from '@/components/RangeField'
import { SliderField } from '@/components/SliderField'
import { ToggleField } from '@/components/ToggleField'
import { ToolButton } from '@/components/ToolButton'
import { tipOf } from '@/components/fieldDisabled'
import { formatDecimal } from '@/helpers/format'
import { TIP_LEFT } from '@/helpers/tooltip'
import type { ScatterLayer, ScatterRules } from '@/model/world'
import {
  DEFAULT_SCATTER_RULES,
  DEFAULT_SCATTER_SEED,
  SCATTER_ALTITUDE,
  SCATTER_DENSITY,
  SCATTER_SCALE,
  SCATTER_SLOPE,
  SCATTER_SLOPE_ALIGN,
  SCATTER_SPACING,
  SCATTER_TILT,
} from '@/shared/domain/scatter'
import { act } from '@/core/actions/registry'
import { scatterWaits, type LayerWait } from './layerWaits'
import { useWorldLayers } from './worldLayers'

type Props = { scatter: ScatterLayer }

/**
 * The density past which this spacing adds no prop: `scatterPosesOf` draws a cell's one prop at
 * `density × step²`, so 1 / step² is every cell filled. The same floor under the step as there.
 */
function densityCeilingOf(spacing: number): number {
  const step = Math.max(spacing, SCATTER_SPACING.step)
  return 1 / (step * step)
}

/**
 * A scatter layer's own properties, shown in the Details panel when it is armed: AI Desktop
 * Studio's `WorldToolsScatterRules` with its reroll, in three sections — where props go, how they
 * vary, and what limits them.
 *
 * Category and collision are not drawn, though the document keeps them for AI Desktop Studio: no
 * code here reads the category (`setsOf` draws both alike) and no body is built for a prop.
 */
export function WorldToolsScatterRules({ scatter }: Props) {
  const { t, i18n } = useTranslation()
  const said = (wait: LayerWait | null) => (wait ? needSentence(t, wait, null) : undefined)
  const rules = scatter.rules
  const update = (patch: Record<string, unknown>) =>
    act('terrain.updateScatter', { id: scatter.id, ...patch })
  const patch = (next: Partial<ScatterRules>): void => update({ rules: next })
  const resetOf = (key: keyof ScatterRules) =>
    rules[key] === DEFAULT_SCATTER_RULES[key]
      ? undefined
      : () => patch({ [key]: DEFAULT_SCATTER_RULES[key] })
  const waits = scatterWaits(scatter, useWorldLayers())
  const dense = said(waits.density)
  const limit = said(waits.limit)
  const rule = said(waits.rule)
  const relief = said(waits.relief)
  const ceiling = densityCeilingOf(rules.spacing)
  const most = formatDecimal(Number(ceiling.toPrecision(2)), i18n.language, { digits: 20 })

  return (
    <>
      <PropertySection title={t('world.placement')} scId="world.placement">
        <SliderField
          label={t('world.density')}
          hint={tipOf(
            ceiling < SCATTER_DENSITY.max
              ? t('world.densityCappedHint', { most })
              : t('world.densityHint'),
            dense,
          )}
          disabled={dense !== undefined}
          value={rules.density}
          {...SCATTER_DENSITY}
          onChange={density => patch({ density })}
          onReset={resetOf('density')}
          scId="world.density"
        />
        <SliderField
          label={t('world.spacing')}
          hint={tipOf(t('world.spacingHint'), rule)}
          disabled={rule !== undefined}
          value={rules.spacing}
          {...SCATTER_SPACING}
          onChange={spacing => patch({ spacing })}
          onReset={resetOf('spacing')}
          scId="world.spacing"
        />
        <NumberField
          label={t('world.seed')}
          hint={tipOf(t('world.scatterSeedHint'), rule)}
          disabled={rule !== undefined}
          value={scatter.seed}
          min={0}
          max={2_147_483_647}
          step={1}
          onChange={seed => update({ seed })}
          onReset={
            scatter.seed === DEFAULT_SCATTER_SEED
              ? undefined
              : () => update({ seed: DEFAULT_SCATTER_SEED })
          }
          scId="world.seed"
          actions={
            <ToolButton
              icon={mdiDiceMultipleOutline}
              label={t('world.regenerate')}
              description={[rule, t('world.regenerateHint')].filter(Boolean).join(' ')}
              tooltip={TIP_LEFT}
              disabled={rule !== undefined}
              onClick={() => update({ seed: scatter.seed + 1 })}
            />
          }
        />
        {/* One switch for three stored values: `brush` and `layer` place alike (`groundUnder`). */}
        <ToggleField
          label={t('world.followRelief')}
          hint={tipOf(t('world.followReliefHint'), relief)}
          disabled={relief !== undefined}
          value={scatter.followRelief !== 'none'}
          onChange={follows => update({ followRelief: follows ? 'brush' : 'none' })}
          onReset={
            scatter.followRelief === 'none' ? () => update({ followRelief: 'brush' }) : undefined
          }
          scId="world.followRelief"
        />
      </PropertySection>
      <PropertySection title={t('world.variation')} scId="world.variation">
        <SliderField
          label={t('world.minScale')}
          hint={tipOf(t('world.minScaleHint'), rule)}
          disabled={rule !== undefined}
          value={rules.minScale}
          {...SCATTER_SCALE}
          onChange={minScale => patch({ minScale })}
          onReset={resetOf('minScale')}
          scId="world.minScale"
        />
        <SliderField
          label={t('world.maxScale')}
          hint={tipOf(t('world.maxScaleHint'), rule)}
          disabled={rule !== undefined}
          value={rules.maxScale}
          {...SCATTER_SCALE}
          onChange={maxScale => patch({ maxScale })}
          onReset={resetOf('maxScale')}
          scId="world.maxScale"
        />
        <ToggleField
          label={t('world.randomRotation')}
          hint={tipOf(t('world.randomRotationHint'), rule)}
          disabled={rule !== undefined}
          value={rules.randomRotation}
          onChange={randomRotation => patch({ randomRotation })}
          onReset={resetOf('randomRotation')}
          scId="world.randomRotation"
        />
        <SliderField
          label={t('world.slopeAlign')}
          hint={tipOf(t('world.slopeAlignHint'), relief)}
          disabled={relief !== undefined}
          value={rules.slopeAlign}
          {...SCATTER_SLOPE_ALIGN}
          onChange={slopeAlign => patch({ slopeAlign })}
          onReset={resetOf('slopeAlign')}
          scId="world.slopeAlign"
        />
        <SliderField
          label={t('world.tilt')}
          hint={tipOf(t('world.tiltHint'), rule)}
          disabled={rule !== undefined}
          value={rules.randomTilt}
          {...SCATTER_TILT}
          onChange={randomTilt => patch({ randomTilt })}
          onReset={resetOf('randomTilt')}
          scId="world.tilt"
        />
      </PropertySection>
      <PropertySection
        title={t('world.limits')}
        description={t('world.limitsHint')}
        defaultOpen={false}
        scId="world.limits"
      >
        <NumberField
          label={t('world.altitudeMin')}
          hint={tipOf(t('world.altitudeMinHint'), limit)}
          disabled={limit !== undefined}
          value={rules.altitudeMin}
          {...SCATTER_ALTITUDE}
          onChange={altitudeMin => patch({ altitudeMin })}
          onReset={resetOf('altitudeMin')}
          scId="world.altitudeMin"
        />
        <NumberField
          label={t('world.altitudeMax')}
          hint={tipOf(t('world.altitudeMaxHint'), limit)}
          disabled={limit !== undefined}
          value={rules.altitudeMax}
          {...SCATTER_ALTITUDE}
          onChange={altitudeMax => patch({ altitudeMax })}
          onReset={resetOf('altitudeMax')}
          scId="world.altitudeMax"
        />
        <RangeField
          label={t('world.slopeRange')}
          hint={tipOf(t('world.slopeRangeHint'), limit)}
          disabled={limit !== undefined}
          value={{ min: rules.slopeMin, max: rules.slopeMax }}
          {...SCATTER_SLOPE}
          fromLabel={t('world.slopeMin')}
          toLabel={t('world.slopeMax')}
          onChange={({ min, max }) => patch({ slopeMin: min, slopeMax: max })}
          onReset={
            rules.slopeMin === DEFAULT_SCATTER_RULES.slopeMin &&
            rules.slopeMax === DEFAULT_SCATTER_RULES.slopeMax
              ? undefined
              : () =>
                  patch({
                    slopeMin: DEFAULT_SCATTER_RULES.slopeMin,
                    slopeMax: DEFAULT_SCATTER_RULES.slopeMax,
                  })
          }
          scId="world.slope"
        />
      </PropertySection>
    </>
  )
}
