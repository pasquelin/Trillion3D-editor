import { needSentence } from '@/features/details/fieldNeeds'
import { ChoiceRow } from '@/components/rows'
import { mdiClose } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { AssetDropTarget } from '@/components/AssetDropTarget'
import { Button } from '@/components/Button'
import { NumberField } from '@/components/NumberField'
import { PropertySection } from '@/components/PropertySection'
import { SliderField } from '@/components/SliderField'
import { TextField } from '@/components/TextField'
import { ToggleField } from '@/components/ToggleField'
import { ToolButton } from '@/components/ToolButton'
import { act } from '@/core/actions/registry'
import { rowState } from '@/components/fieldDisabled'
import { HINT_LEFT, HINT_TOP, TIP_LEFT } from '@/helpers/tooltip'
import { modelNameOf } from '@/model/compiledModel'
import type { GrassModelVariety, GrassType, GrassVariety } from '@/model/foliage'
import { GROUND_MATERIAL_CHANNELS } from '@/model/world'
import { resetTo } from '@/helpers/resetTo'
import { useLevelStore } from '@/stores/level'
import { onCompiledModel } from './compiledDrop'
import { BladesDetails } from './BladesDetails'
import {
  bladesVariety,
  COPIES_DENSITY_RANGE,
  grassType,
  grassVariety,
  interval,
} from './foliageDefaults'
import {
  grassRowWaitsOn,
  holdsTerrainPaint,
  varietyRowWaitsOn,
  type FoliageWait,
  type VarietyRow,
} from './foliageWaits'
import { IntervalField } from './IntervalField'
import { ScaleFields } from './ScaleFields'

const DEFAULTS = grassVariety({ mesh: 'defaults' })
const TYPE_DEFAULTS = grassType({ id: 'defaults' })

/**
 * A grass type in the Details panel: the paint layer it grows on, then one section per variety —
 * copies of a model, or blades the engine's GPU draws (`BladesDetails`) —, a place to drop the
 * model of another, and a button adding blades.
 */
export function GrassDetails({ grass }: { grass: GrassType }) {
  const { t } = useTranslation()
  const update = (patch: Record<string, unknown>) =>
    act('foliage.updateGrass', { id: grass.id, ...patch })
  const setVariety = (index: number, patch: Partial<GrassModelVariety>) =>
    update({
      varieties: grass.varieties.map((variety, at) =>
        at === index && variety.kind === 'model' ? { ...variety, ...patch } : variety,
      ),
    })
  const putVariety = (index: number, next: GrassVariety) =>
    update({ varieties: grass.varieties.map((variety, at) => (at === index ? next : variety)) })
  const removeVariety = (index: number) =>
    update({ varieties: grass.varieties.filter((_variety, at) => at !== index) })
  const painted = useLevelStore(state => state.level !== null && holdsTerrainPaint(state.level))
  const said = (wait: FoliageWait | undefined) => wait && needSentence(t, wait, null)
  const typeBlocked = said(grassRowWaitsOn(grass, painted))
  /** What to do first for a variety's row to act, said; undefined while it acts. */
  const waits = (variety: GrassModelVariety, row: VarietyRow) =>
    said(varietyRowWaitsOn(grass, painted, variety, row))
  /** The tooltip and the grey of a variety's row. */
  const state = (variety: GrassModelVariety, row: VarietyRow, explained: string) =>
    rowState(explained, waits(variety, row))

  return (
    <>
      <PropertySection title={t('foliage.grassType')} scId="foliage.grassType">
        <TextField
          label={t('foliage.name')}
          hint={HINT_LEFT(t('foliage.grassNameHint'))}
          value={grass.name}
          onChange={name => update({ name })}
          scId="foliage.grassName"
        />
        <ChoiceRow
          label={t('foliage.grassLayer')}
          hint={t('foliage.grassLayerHint')}
          blocked={typeBlocked}
          value={grass.layer}
          options={GROUND_MATERIAL_CHANNELS}
          prefix="world.groundChannel_"
          onChange={layer => update({ layer })}
          scId="foliage.grassLayer"
        />
        <ToggleField
          label={t('foliage.enableDensityScaling')}
          {...rowState(t('foliage.grassDensityScalingHint'), typeBlocked)}
          value={grass.enableDensityScaling}
          onChange={enableDensityScaling => update({ enableDensityScaling })}
          onReset={resetTo(
            grass.enableDensityScaling,
            TYPE_DEFAULTS.enableDensityScaling,
            enableDensityScaling => update({ enableDensityScaling }),
          )}
          scId="foliage.grassDensityScaling"
        />
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            {...HINT_TOP(t('foliage.removeGrassHint'))}
            onClick={() => act('foliage.removeGrass', { id: grass.id })}
          >
            {t('foliage.removeGrass')}
          </Button>
        </div>
      </PropertySection>
      {grass.varieties.map((variety, index) =>
        variety.kind === 'blades' ? (
          <BladesDetails
            // The list is edited in place; its order is the only identity a variety has.
            key={index}
            grass={grass}
            variety={variety}
            index={index}
            painted={painted}
            onChange={next => putVariety(index, next)}
            onRemove={() => removeVariety(index)}
          />
        ) : (
          <PropertySection
            // The list is edited in place; its order is the only identity a variety has.
            key={index}
            title={t('foliage.variety', { name: modelNameOf(variety.mesh) })}
            scId={`foliage.variety.${index}`}
            actions={
              <ToolButton
                icon={mdiClose}
                label={t('foliage.removeVariety')}
                description={t('foliage.removeVarietyHint')}
                tooltip={TIP_LEFT}
                onClick={() => removeVariety(index)}
              />
            }
          >
            <NumberField
              label={t('foliage.grassDensity')}
              {...state(variety, 'grassDensity', t('foliage.grassDensityHint'))}
              value={variety.density}
              {...COPIES_DENSITY_RANGE}
              onChange={density => setVariety(index, { density })}
              onReset={resetTo(variety.density, DEFAULTS.density, density =>
                setVariety(index, { density }),
              )}
              scId={`foliage.variety.${index}.density`}
            />
            <IntervalField
              name="cullDistance"
              hint={t('foliage.grassCullDistanceHint')}
              value={variety.cullDistance}
              min={0}
              max={100_000}
              step={1}
              defaults={DEFAULTS.cullDistance}
              scId={`foliage.variety.${index}.cullDistance`}
              blocked={waits(variety, 'cullDistance')}
              minBlocked={waits(variety, 'cullDistanceMin')}
              onChange={cullDistance => setVariety(index, { cullDistance })}
            />
            <ScaleFields
              value={variety}
              defaults={DEFAULTS}
              scId={`foliage.variety.${index}`}
              blocked={waits(variety, 'scaling')}
              onChange={patch => setVariety(index, patch)}
            />
            <ToggleField
              label={t('foliage.randomRotation')}
              {...state(variety, 'randomRotation', t('foliage.randomRotationHint'))}
              value={variety.randomRotation}
              onChange={randomRotation => setVariety(index, { randomRotation })}
              onReset={resetTo(variety.randomRotation, DEFAULTS.randomRotation, randomRotation =>
                setVariety(index, { randomRotation }),
              )}
              scId={`foliage.variety.${index}.randomRotation`}
            />
            <ToggleField
              label={t('foliage.alignToSurface')}
              {...state(variety, 'alignToSurface', t('foliage.alignToSurfaceHint'))}
              value={variety.alignToSurface}
              onChange={alignToSurface => setVariety(index, { alignToSurface })}
              onReset={resetTo(variety.alignToSurface, DEFAULTS.alignToSurface, alignToSurface =>
                setVariety(index, { alignToSurface }),
              )}
              scId={`foliage.variety.${index}.alignToSurface`}
            />
            <ToggleField
              label={t('foliage.useGrid')}
              {...state(variety, 'useGrid', t('foliage.useGridHint'))}
              value={variety.useGrid}
              onChange={useGrid => setVariety(index, { useGrid })}
              onReset={resetTo(variety.useGrid, DEFAULTS.useGrid, useGrid =>
                setVariety(index, { useGrid }),
              )}
              scId={`foliage.variety.${index}.useGrid`}
            />
            <SliderField
              label={t('foliage.placementJitter')}
              {...state(variety, 'placementJitter', t('foliage.placementJitterHint'))}
              value={variety.placementJitter}
              min={0}
              max={1}
              step={0.01}
              onChange={placementJitter => setVariety(index, { placementJitter })}
              onReset={resetTo(variety.placementJitter, DEFAULTS.placementJitter, placementJitter =>
                setVariety(index, { placementJitter }),
              )}
              scId={`foliage.variety.${index}.placementJitter`}
            />
            <IntervalField
              name={{
                min: t('foliage.grassAllowedDensityRangeMin'),
                max: t('foliage.grassAllowedDensityRangeMax'),
                hint: t('foliage.grassAllowedDensityRangeHint'),
              }}
              value={interval(variety.allowedDensityRange)}
              min={0}
              max={1}
              step={0.01}
              defaults={interval(DEFAULTS.allowedDensityRange)}
              scId={`foliage.variety.${index}.allowedDensityRange`}
              blocked={waits(variety, 'allowedDensityRange')}
              onChange={span => setVariety(index, { allowedDensityRange: [span.min, span.max] })}
            />
            <ToggleField
              label={t('foliage.grassCastShadow')}
              {...state(variety, 'castShadow', t('foliage.grassCastShadowHint'))}
              value={variety.castShadow}
              onChange={castShadow => setVariety(index, { castShadow })}
              onReset={resetTo(variety.castShadow, DEFAULTS.castShadow, castShadow =>
                setVariety(index, { castShadow }),
              )}
              scId={`foliage.variety.${index}.castShadow`}
            />
          </PropertySection>
        ),
      )}
      <AssetDropTarget
        accepts={['model']}
        filesAreInternal
        exclusive
        onDrop={onCompiledModel(t('foliage.dropRefused'), mesh =>
          update({ varieties: [...grass.varieties, grassVariety({ mesh })] }),
        )}
        className="text-muted text-tiny m-2 min-w-0 rounded p-2"
      >
        {t('foliage.dropVariety')}
      </AssetDropTarget>
      <div className="m-2 flex flex-wrap justify-end gap-2">
        <Button
          {...HINT_TOP(t('foliage.addBladesHint'))}
          onClick={() => update({ varieties: [...grass.varieties, bladesVariety()] })}
        >
          {t('foliage.addBlades')}
        </Button>
      </div>
    </>
  )
}
