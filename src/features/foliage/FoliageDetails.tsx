import { mdiDiceMultipleOutline } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { AssetField } from '@/components/AssetField/AssetField'
import { Button } from '@/components/Button'
import { Checkbox } from '@/components/Checkbox'
import { greyed, rowState, tipOf } from '@/components/fieldDisabled'
import { NumberField } from '@/components/NumberField'
import { PANEL_SCROLL } from '@/components/panelStyles'
import { PropertyLine } from '@/components/PropertyLine'
import { PropertySection } from '@/components/PropertySection'
import { RangeField } from '@/components/RangeField'
import { SelectField } from '@/components/SelectField'
import { SliderField } from '@/components/SliderField'
import { TextField } from '@/components/TextField'
import { ToggleField } from '@/components/ToggleField'
import { ToolButton } from '@/components/ToolButton'
import { VectorField } from '@/components/VectorField'
import { act } from '@/core/actions/registry'
import { useProjectModules } from '@/engine/openProjectModules'
import { COMPILED_MODELS } from '@/hooks/useProjectAssets'
import { MODELS, type AssetType } from '@shared/domain/asset'
import { cn } from '@/helpers/cn'
import { HINT_LEFT, HINT_TOP, TIP_LEFT } from '@/helpers/tooltip'
import type { CurvePoint } from '@/model/curve'
import {
  FALLING_CURVE,
  type DensityFalloff,
  type FoliageBlockingVolume,
  type FoliageInstanceSettings,
  type FoliagePainting,
  type FoliagePlacement,
  type FoliageProcedural,
  type FoliageType,
  type FoliageVolume,
} from '@/model/foliage'
import { needOn, needSentence } from '@/features/details/fieldNeeds'
import { CurveField } from '@/components/CurveField'
import { GROUND_MATERIAL_CHANNELS, type GroundMaterialChannel } from '@/model/world'
import { QuietButton } from '@/features/landscape/QuietButton'
import {
  DEFAULT_INSTANCE,
  DEFAULT_PAINTING,
  DEFAULT_PLACEMENT,
  DEFAULT_PROCEDURAL,
  DEFAULT_SURFACES,
  DENSITY_RANGE,
  foliageBlockingVolume,
  foliageVolume,
} from './foliageDefaults'
import type { FoliageField } from './foliageFields'
import { useFoliage, useGrass } from './FoliagePanel'
import { GrassDetails } from './GrassDetails'
import { fieldsOff, FOLIAGE_MODULES, useFoliageStore } from './foliageStore'
import {
  blockingRowWaitsOn,
  holdsTerrainPaint,
  typeRowWaitsOn,
  volumeRowWaitsOn,
  type FoliageWait,
  type TypeRow,
} from './foliageWaits'
import { IntervalField } from './IntervalField'
import { SCALE, ScaleFields } from './ScaleFields'
import { onCompiledModel } from './compiledDrop'
import { resetTo } from '@/helpers/resetTo'
import { useLevelStore } from '@/stores/level'
import { clamp } from '@shared/numeric'

/**
 * What the palette's current row is, in the Details panel: a foliage type's settings, Painting,
 * Placement, Instance Settings and Procedural; or a procedural volume's box, seed, types and its
 * Resimulate button.
 */

/** Whether the Foliage mode has something for Details to show instead of an actor. */
export function useFoliageDetails(): boolean {
  const foliage = useFoliage()
  const grown = useGrass()
  const current = useFoliageStore(state => state.current)
  return Boolean(
    current &&
    (foliage.types.some(type => type.id === current) ||
      foliage.volumes.some(volume => volume.id === current) ||
      (foliage.blockingVolumes ?? []).some(volume => volume.id === current) ||
      grown.some(grass => grass.id === current)),
  )
}

export function FoliageDetails() {
  const foliage = useFoliage()
  const current = useFoliageStore(state => state.current)
  const type = foliage.types.find(one => one.id === current)
  const volume = foliage.volumes.find(one => one.id === current)
  const blocking = (foliage.blockingVolumes ?? []).find(one => one.id === current)
  const grass = useGrass().find(one => one.id === current)
  return (
    <div className={cn(PANEL_SCROLL, 'overflow-x-hidden')}>
      {type ? (
        <TypeDetails type={type} grown={foliage.volumes.some(one => one.types.includes(type.id))} />
      ) : null}
      {volume ? <VolumeDetails volume={volume} types={foliage.types} /> : null}
      {blocking ? <BlockingDetails blocking={blocking} volumes={foliage.volumes} /> : null}
      {grass ? <GrassDetails grass={grass} /> : null}
    </div>
  )
}

const FOLIAGE_TYPES: readonly AssetType[] = ['foliageType']

const DISTANCE = { min: -10_000, max: 10_000, step: 0.01 }
/** What the schema takes for a random tilt, drawn from 0 up to it. */
const ANGLE = { min: 0, max: 359, step: 1 }
/** A ground's tilt is 0° flat to 180° under a ceiling (`tiltOf`): past that, an angle does nothing. */
const SLOPE = { min: 0, max: 180, step: 1 }
const COUNT = { min: 0, max: 100, step: 1 }

const VOLUME_DEFAULTS = foliageVolume({ id: 'defaults', tag: 1 })
const BLOCKING_DEFAULTS = foliageBlockingVolume({ id: 'defaults' })

/**
 * The rows of the Layers section: the type's placement on the terrains' paint. Each row asks its
 * own field's module (`FOLIAGE_MODULES.placement` names one per field, which need not stay the
 * same for all three), the section shown while one of them is.
 */
const LAYER_ROWS: readonly (keyof FoliagePlacement)[] = [
  'landscapeLayers',
  'minimumLayerWeight',
  'exclusionLandscapeLayers',
]

/** A row of the type drawn by name alone: both its label's key and what it waits on. */
type NamedRow = Extract<TypeRow, FoliageField>

/**
 * `grown`: a volume of this level simulates the type. What greys a row is `foliageWaits.ts`; a
 * curve has no greyed look, so one that waits is left out.
 */
function TypeDetails({ type, grown }: { type: FoliageType; grown: boolean }) {
  const { t } = useTranslation()
  const update = (patch: Record<string, unknown>) =>
    act('foliage.updateType', { id: type.id, ...patch })
  const painting = (patch: Partial<FoliagePainting>) => update({ painting: patch })
  const placement = (patch: Partial<FoliagePlacement>) => update({ placement: patch })
  const instance = (patch: Partial<FoliageInstanceSettings>) => update({ instance: patch })
  const procedural = (patch: Partial<FoliageProcedural>) => update({ procedural: patch })
  const densityReapplied = useFoliageStore(
    state => state.tool === 'reapply' && state.reapply.includes('density'),
  )
  const painted = useLevelStore(state => state.level !== null && holdsTerrainPaint(state.level))
  // The terrains' paint layers it grows on: the terrain's, gone while the project switches it off.
  const placementOff = fieldsOff(FOLIAGE_MODULES.placement, useProjectModules())
  const shown = (field: keyof FoliagePlacement) => !placementOff.has(field)
  const p = type.painting
  const l = type.placement
  const g = type.procedural
  /** What to do first for this row to act, said; undefined while it acts. */
  const waits = (row: TypeRow) => {
    const wait = typeRowWaitsOn({ type, grown, densityReapplied, painted }, row)
    return wait && needSentence(t, wait, null)
  }
  const hint = (key: FoliageField) => tipOf(t(`foliage.${key}Hint`))
  /** The tooltip and the grey of a row named by its key. */
  const state = (key: NamedRow) => rowState(t(`foliage.${key}Hint`), waits(key))
  /** A number row named by its key, reset to `fallback`. */
  const numberRow = (
    key: NamedRow,
    value: number,
    fallback: number,
    set: (value: number) => void,
    bounds: { min: number; max: number; step: number },
  ) => (
    <NumberField
      key={key}
      label={t(`foliage.${key}`)}
      {...state(key)}
      value={value}
      {...bounds}
      onChange={set}
      onReset={resetTo(value, fallback, set)}
      scId={`foliage.${key}`}
    />
  )
  const number = (
    key: Extract<keyof FoliageProcedural, NamedRow>,
    bounds: { min: number; max: number; step: number },
  ) =>
    numberRow(
      key,
      Number(g[key]),
      Number(DEFAULT_PROCEDURAL[key]),
      value => procedural({ [key]: value }),
      bounds,
    )
  /** A whole count the schema holds to 0..100: bounded, so a slider. */
  const count = (key: 'numSteps' | 'seedsPerStep') => (
    <SliderField
      label={t(`foliage.${key}`)}
      {...state(key)}
      value={g[key]}
      {...COUNT}
      onChange={value => procedural({ [key]: value })}
      onReset={resetTo(g[key], DEFAULT_PROCEDURAL[key], value => procedural({ [key]: value }))}
      scId={`foliage.${key}`}
    />
  )
  const slope = DEFAULT_PLACEMENT.groundSlopeAngle

  return (
    <>
      <PropertySection title={t('foliage.foliageType')} scId="foliage.foliageType">
        <TextField
          label={t('foliage.name')}
          hint={hint('name')}
          value={type.name}
          onChange={name => update({ name })}
          scId="foliage.name"
        />
        {/* The Model field: the compiled model the type draws, picked or dropped here. */}
        <AssetField
          label={t('foliage.mesh')}
          hint={hint('mesh')}
          value={type.mesh || null}
          accepts={MODELS}
          only={COMPILED_MODELS}
          clearable={false}
          emptyLabel={t('foliage.noMesh')}
          onChange={mesh => mesh !== null && update({ mesh })}
          onDropAsset={onCompiledModel(t('foliage.dropRefused'), mesh => update({ mesh }))}
          scId="foliage.mesh"
        />
        {type.asset ? (
          // Shown, never swapped here: the type follows the file it was saved as.
          <AssetField
            label={t('foliage.sharedAsset')}
            hint={hint('sharedAsset')}
            value={type.asset}
            accepts={FOLIAGE_TYPES}
            scId="foliage.sharedAsset"
          />
        ) : (
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              {...HINT_TOP(t('foliage.saveAssetHint'))}
              onClick={() => act('foliage.saveTypeAsset', { id: type.id })}
            >
              {t('foliage.saveAsset')}
            </Button>
          </div>
        )}
      </PropertySection>
      <PropertySection
        title={t('foliage.painting')}
        description={t('foliage.paintingHint')}
        scId="foliage.painting"
      >
        {numberRow(
          'density',
          p.density,
          DEFAULT_PAINTING.density,
          density => painting({ density }),
          DENSITY_RANGE,
        )}
        {numberRow(
          'densityAdjustmentFactor',
          p.densityAdjustmentFactor,
          DEFAULT_PAINTING.densityAdjustmentFactor,
          densityAdjustmentFactor => painting({ densityAdjustmentFactor }),
          { min: 0, max: 1000, step: 0.01 },
        )}
        {numberRow('radius', p.radius, DEFAULT_PAINTING.radius, radius => painting({ radius }), {
          min: 0,
          max: 1000,
          step: 0.1,
        })}
        <ScaleFields
          value={p}
          defaults={DEFAULT_PAINTING}
          scId="foliage"
          blocked={waits('scaling')}
          onChange={painting}
        />
      </PropertySection>
      <PropertySection
        title={t('foliage.placement')}
        description={t('foliage.placementHint')}
        scId="foliage.placement"
      >
        <RangeField
          label={t('foliage.groundSlopeAngle')}
          {...state('groundSlopeAngle')}
          value={l.groundSlopeAngle}
          {...SLOPE}
          fromLabel={t('foliage.groundSlopeMin')}
          toLabel={t('foliage.groundSlopeMax')}
          onChange={groundSlopeAngle => placement({ groundSlopeAngle })}
          onReset={
            l.groundSlopeAngle.min === slope.min && l.groundSlopeAngle.max === slope.max
              ? undefined
              : () => placement({ groundSlopeAngle: slope })
          }
          scId="foliage.groundSlopeAngle"
        />
        <IntervalField
          name="height"
          value={l.height}
          {...DISTANCE}
          defaults={DEFAULT_PLACEMENT.height}
          scId="foliage.height"
          blocked={waits('height')}
          onChange={height => placement({ height })}
        />
        <IntervalField
          name="zOffset"
          value={l.zOffset}
          {...DISTANCE}
          defaults={DEFAULT_PLACEMENT.zOffset}
          scId="foliage.zOffset"
          blocked={waits('zOffset')}
          onChange={zOffset => placement({ zOffset })}
        />
        <ToggleField
          label={t('foliage.alignToNormal')}
          {...state('alignToNormal')}
          value={l.alignToNormal}
          onChange={alignToNormal => placement({ alignToNormal })}
          onReset={resetTo(l.alignToNormal, DEFAULT_PLACEMENT.alignToNormal, alignToNormal =>
            placement({ alignToNormal }),
          )}
          scId="foliage.alignToNormal"
        />
        <SliderField
          label={t('foliage.alignMaxAngle')}
          {...state('alignMaxAngle')}
          value={l.alignMaxAngle}
          {...SLOPE}
          onChange={alignMaxAngle => placement({ alignMaxAngle })}
          onReset={resetTo(l.alignMaxAngle, DEFAULT_PLACEMENT.alignMaxAngle, alignMaxAngle =>
            placement({ alignMaxAngle }),
          )}
          scId="foliage.alignMaxAngle"
        />
        <ToggleField
          label={t('foliage.randomYaw')}
          {...state('randomYaw')}
          value={l.randomYaw}
          onChange={randomYaw => placement({ randomYaw })}
          onReset={resetTo(l.randomYaw, DEFAULT_PLACEMENT.randomYaw, randomYaw =>
            placement({ randomYaw }),
          )}
          scId="foliage.randomYaw"
        />
        <SliderField
          label={t('foliage.randomPitchAngle')}
          {...state('randomPitchAngle')}
          value={l.randomPitchAngle}
          {...ANGLE}
          onChange={randomPitchAngle => placement({ randomPitchAngle })}
          onReset={resetTo(
            l.randomPitchAngle,
            DEFAULT_PLACEMENT.randomPitchAngle,
            randomPitchAngle => placement({ randomPitchAngle }),
          )}
          scId="foliage.randomPitchAngle"
        />
      </PropertySection>
      {LAYER_ROWS.some(shown) && (
        <PropertySection
          title={t('foliage.layers')}
          description={t('foliage.layersHint')}
          scId="foliage.layers"
          defaultOpen={false}
        >
          {shown('landscapeLayers') && (
            <ChannelsField
              label={t('foliage.landscapeLayers')}
              {...state('landscapeLayers')}
              value={l.landscapeLayers}
              onChange={landscapeLayers => placement({ landscapeLayers })}
            />
          )}
          {shown('minimumLayerWeight') && (
            <SliderField
              label={t('foliage.minimumLayerWeight')}
              {...state('minimumLayerWeight')}
              value={l.minimumLayerWeight}
              min={0}
              max={1}
              step={0.01}
              onChange={minimumLayerWeight => placement({ minimumLayerWeight })}
              onReset={resetTo(
                l.minimumLayerWeight,
                DEFAULT_PLACEMENT.minimumLayerWeight,
                minimumLayerWeight => placement({ minimumLayerWeight }),
              )}
              scId="foliage.minimumLayerWeight"
            />
          )}
          {shown('exclusionLandscapeLayers') && (
            <ChannelsField
              label={t('foliage.exclusionLandscapeLayers')}
              {...state('exclusionLandscapeLayers')}
              value={l.exclusionLandscapeLayers}
              onChange={exclusionLandscapeLayers => placement({ exclusionLandscapeLayers })}
            />
          )}
        </PropertySection>
      )}
      <PropertySection
        title={t('foliage.brushTests')}
        description={t('foliage.brushTestsHint')}
        scId="foliage.brushTests"
        defaultOpen={false}
      >
        <ToggleField
          label={t('foliage.averageNormal')}
          {...state('averageNormal')}
          value={l.averageNormal}
          onChange={averageNormal => placement({ averageNormal })}
          onReset={resetTo(l.averageNormal, DEFAULT_PLACEMENT.averageNormal, averageNormal =>
            placement({ averageNormal }),
          )}
          scId="foliage.averageNormal"
        />
        {numberRow(
          'averageNormalSampleCount',
          l.averageNormalSampleCount,
          DEFAULT_PLACEMENT.averageNormalSampleCount,
          samples => placement({ averageNormalSampleCount: Math.round(samples) }),
          { min: 0, max: 1000, step: 1 },
        )}
        <ToggleField
          label={t('foliage.averageNormalSingleComponent')}
          {...state('averageNormalSingleComponent')}
          value={l.averageNormalSingleComponent}
          onChange={averageNormalSingleComponent => placement({ averageNormalSingleComponent })}
          onReset={resetTo(
            l.averageNormalSingleComponent,
            DEFAULT_PLACEMENT.averageNormalSingleComponent,
            averageNormalSingleComponent => placement({ averageNormalSingleComponent }),
          )}
          scId="foliage.averageNormalSingleComponent"
        />
        <ToggleField
          label={t('foliage.collisionWithWorld')}
          {...state('collisionWithWorld')}
          value={l.collisionWithWorld}
          onChange={collisionWithWorld => placement({ collisionWithWorld })}
          onReset={resetTo(
            l.collisionWithWorld,
            DEFAULT_PLACEMENT.collisionWithWorld,
            collisionWithWorld => placement({ collisionWithWorld }),
          )}
          scId="foliage.collisionWithWorld"
        />
        <VectorField
          label={t('foliage.collisionScale')}
          {...state('collisionScale')}
          value={l.collisionScale}
          min={0}
          max={100}
          step={0.01}
          defaults={DEFAULT_PLACEMENT.collisionScale}
          onChange={({ x, y, z = l.collisionScale.z }) =>
            placement({ collisionScale: { x, y, z } })
          }
          scId="foliage.collisionScale"
        />
      </PropertySection>
      <PropertySection
        title={t('foliage.instanceSettings')}
        description={t('foliage.instanceSettingsHint')}
        scId="foliage.instanceSettings"
      >
        <IntervalField
          name="cullDistance"
          value={type.instance.cullDistance}
          min={0}
          max={100_000}
          step={1}
          defaults={DEFAULT_INSTANCE.cullDistance}
          scId="foliage.cullDistance"
          blocked={waits('cullDistance')}
          minBlocked={waits('cullDistanceMin')}
          onChange={cullDistance => instance({ cullDistance })}
        />
        <ToggleField
          label={t('foliage.enableDensityScaling')}
          {...state('enableDensityScaling')}
          value={type.instance.enableDensityScaling}
          onChange={enableDensityScaling => instance({ enableDensityScaling })}
          onReset={resetTo(
            type.instance.enableDensityScaling,
            DEFAULT_INSTANCE.enableDensityScaling,
            enableDensityScaling => instance({ enableDensityScaling }),
          )}
          scId="foliage.enableDensityScaling"
        />
      </PropertySection>
      <PropertySection
        title={t('foliage.procedural')}
        description={t('foliage.proceduralHint')}
        scId="foliage.procedural"
        defaultOpen={false}
      >
        {number('initialSeedDensity', { min: 0, max: 100, step: 0.1 })}
        {count('numSteps')}
        {count('seedsPerStep')}
        {number('averageSpreadDistance', { min: 0, max: 1000, step: 0.1 })}
        {number('spreadVariance', { min: 0, max: 1000, step: 0.1 })}
        {number('collisionRadius', { min: 0, max: 1000, step: 0.1 })}
        {number('shadeRadius', { min: 0, max: 1000, step: 0.1 })}
        <ToggleField
          label={t('foliage.canGrowInShade')}
          {...state('canGrowInShade')}
          value={g.canGrowInShade}
          onChange={canGrowInShade => procedural({ canGrowInShade })}
          onReset={resetTo(g.canGrowInShade, DEFAULT_PROCEDURAL.canGrowInShade, canGrowInShade =>
            procedural({ canGrowInShade }),
          )}
          scId="foliage.canGrowInShade"
        />
        <ToggleField
          label={t('foliage.spawnsInShade')}
          {...state('spawnsInShade')}
          value={g.spawnsInShade}
          onChange={spawnsInShade => procedural({ spawnsInShade })}
          onReset={resetTo(g.spawnsInShade, DEFAULT_PROCEDURAL.spawnsInShade, spawnsInShade =>
            procedural({ spawnsInShade }),
          )}
          scId="foliage.spawnsInShade"
        />
        {number('overlapPriority', { min: -1000, max: 1000, step: 0.1 })}
        {number('maxAge', { min: 0, max: 100, step: 0.1 })}
        {number('maxInitialAge', { min: 0, max: 100, step: 0.1 })}
        <IntervalField
          name="proceduralScale"
          value={g.proceduralScale}
          {...SCALE}
          defaults={DEFAULT_PROCEDURAL.proceduralScale}
          scId="foliage.proceduralScale"
          blocked={waits('proceduralScale')}
          onChange={proceduralScale => procedural({ proceduralScale })}
        />
        <UnitCurveField
          label={t('foliage.scaleCurve')}
          {...state('scaleCurve')}
          keys={g.scaleCurve}
          onChange={scaleCurve => procedural({ scaleCurve })}
          onReset={() => procedural({ scaleCurve: DEFAULT_PROCEDURAL.scaleCurve })}
          scId="foliage.scaleCurve"
        />
        <FalloffFields
          falloff={g.densityFalloff}
          hint={t('foliage.useFalloffCurveHint')}
          blocked={waits('useFalloffCurve')}
          onChange={densityFalloff => procedural({ densityFalloff })}
        />
        {number('distributionSeed', { min: 0, max: 2_147_483_647, step: 1 })}
        {number('maxInitialSeedOffset', { min: 0, max: 1000, step: 0.1 })}
      </PropertySection>
    </>
  )
}

/**
 * A float curve over 0..1 both ways (a scale curve, a density falloff): the curve editor of the
 * particle modules, its top held at 1.
 */
function UnitCurveField({
  label,
  hint,
  keys,
  onChange,
  onReset,
  scId,
  disabled,
}: {
  label: string
  hint: Record<string, string> | undefined
  keys: readonly CurvePoint[]
  onChange: (next: CurvePoint[]) => void
  onReset: () => void
  scId: string
  disabled?: boolean
}) {
  return (
    <CurveField
      label={label}
      hint={hint}
      disabled={disabled}
      points={keys}
      top={1}
      onChange={next => onChange(next.map(key => ({ t: key.t, value: clamp(key.value, 0, 1) })))}
      onReset={onReset}
      scId={scId}
    />
  )
}

/**
 * The density falloff: the switch, then its curve, which waits on it. `hint` says what the switch
 * does where it stands: off, a volume grows everywhere but a blocking box lets nothing through.
 * `blocked` greys them both.
 */
function FalloffFields({
  falloff,
  hint,
  blocked,
  onChange,
}: {
  falloff: DensityFalloff
  hint: string
  blocked?: string
  onChange: (next: DensityFalloff) => void
}) {
  const { t } = useTranslation()
  const curveWaits =
    blocked ??
    (falloff.useCurve ? undefined : needSentence(t, needOn('foliage.useFalloffCurve'), null))
  return (
    <>
      <ToggleField
        label={t('foliage.useFalloffCurve')}
        {...rowState(hint, blocked)}
        value={falloff.useCurve}
        onChange={useCurve => onChange({ ...falloff, useCurve })}
        onReset={() => onChange({ ...falloff, useCurve: false })}
        scId="foliage.useFalloffCurve"
      />
      <UnitCurveField
        label={t('foliage.falloffCurve')}
        {...rowState(t('foliage.falloffCurveHint'), curveWaits)}
        keys={falloff.curve}
        onChange={curve => onChange({ ...falloff, curve })}
        onReset={() => onChange({ ...falloff, curve: FALLING_CURVE })}
        scId="foliage.falloffCurve"
      />
    </>
  )
}

/**
 * A list of landscape layers, as the terrain's four paint channels to tick. Greyed as `ToggleField`
 * greys its box, with the same shared attributes: `aria-disabled`, so the tooltip still opens.
 */
function ChannelsField({
  label,
  hint,
  disabled = false,
  value,
  onChange,
}: {
  label: string
  hint?: Record<string, string>
  disabled?: boolean
  value: readonly GroundMaterialChannel[]
  onChange: (next: GroundMaterialChannel[]) => void
}) {
  const { t } = useTranslation()
  return (
    <PropertyLine label={label} root="div" hint={hint}>
      <div className="flex min-w-0 flex-1 flex-wrap gap-x-3 gap-y-1">
        {GROUND_MATERIAL_CHANNELS.map(channel => (
          <label key={channel} className="text-tiny flex items-center gap-1">
            <Checkbox
              checked={value.includes(channel)}
              {...greyed(!!disabled, hint)}
              onChange={event => {
                if (disabled) return
                onChange(
                  event.target.checked ? [...value, channel] : value.filter(one => one !== channel),
                )
              }}
            />
            {t(`world.groundChannel_${channel}`)}
          </label>
        ))}
      </div>
    </PropertyLine>
  )
}

function VolumeDetails({
  volume,
  types,
}: {
  volume: FoliageVolume
  types: readonly FoliageType[]
}) {
  const { t } = useTranslation()
  const update = (patch: Record<string, unknown>) =>
    act('foliage.updateVolume', { id: volume.id, ...patch })
  const hint = (key: FoliageField) => HINT_LEFT(t(`foliage.${key}Hint`))
  const said = (wait: FoliageWait | undefined) => wait && needSentence(t, wait, null)
  const seedBlocked = said(volumeRowWaitsOn(volume, types, 'seed'))
  const blocked = said(volumeRowWaitsOn(volume, types, 'surface'))
  return (
    <PropertySection title={t('foliage.volume')} scId="foliage.volume">
      <TextField
        label={t('foliage.volumeName')}
        hint={hint('volumeName')}
        value={volume.name}
        onChange={name => update({ name })}
        scId="foliage.volumeName"
      />
      <BoxFields box={volume} defaults={VOLUME_DEFAULTS} onChange={update} />
      <NumberField
        label={t('foliage.seed')}
        {...rowState(t('foliage.seedHint'), seedBlocked)}
        value={volume.seed}
        min={0}
        max={2_147_483_647}
        step={1}
        onChange={seed => update({ seed })}
        onReset={resetTo(volume.seed, VOLUME_DEFAULTS.seed, seed => update({ seed }))}
        scId="foliage.seed"
        actions={
          <ToolButton
            icon={mdiDiceMultipleOutline}
            label={t('foliage.newSeed')}
            description={seedBlocked ?? t('foliage.newSeedHint')}
            tooltip={TIP_LEFT}
            disabled={seedBlocked !== undefined}
            onClick={() => update({ seed: volume.seed + 1 })}
          />
        }
      />
      <PropertyLine
        label={t('foliage.volumeTypesLabel')}
        root="div"
        hint={hint('volumeTypesLabel')}
      >
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          {types.map(type => (
            <label key={type.id} className="text-tiny flex items-center gap-1">
              <Checkbox
                checked={volume.types.includes(type.id)}
                onChange={event =>
                  update({
                    types: event.target.checked
                      ? [...volume.types, type.id]
                      : volume.types.filter(one => one !== type.id),
                  })
                }
              />
              {type.name}
            </label>
          ))}
        </div>
      </PropertyLine>
      <ToggleField
        label={t('foliage.allowLandscape')}
        {...rowState(t('foliage.allowLandscapeHint'), blocked)}
        value={volume.surfaces.landscape}
        onChange={landscape => update({ surfaces: { landscape } })}
        onReset={resetTo(volume.surfaces.landscape, DEFAULT_SURFACES.landscape, landscape =>
          update({ surfaces: { landscape } }),
        )}
        scId="foliage.allowLandscape"
      />
      <ToggleField
        label={t('foliage.allowStaticMesh')}
        {...rowState(t('foliage.allowStaticMeshHint'), blocked)}
        value={volume.surfaces.staticMesh}
        onChange={staticMesh => update({ surfaces: { staticMesh } })}
        onReset={resetTo(volume.surfaces.staticMesh, DEFAULT_SURFACES.staticMesh, staticMesh =>
          update({ surfaces: { staticMesh } }),
        )}
        scId="foliage.allowStaticMesh"
      />
      <div className="flex flex-wrap justify-end gap-2">
        <Button
          {...HINT_TOP(t('foliage.removeVolumeHint'))}
          onClick={() => act('foliage.removeVolume', { id: volume.id })}
        >
          {t('foliage.removeVolume')}
        </Button>
        <QuietButton
          variant="primary"
          hint={t('foliage.resimulateHint')}
          why={volume.types.length ? (blocked ?? null) : t('foliage.resimulateNeedsTypes')}
          onClick={() => act('foliage.resimulate', { id: volume.id })}
        >
          {t('foliage.resimulate')}
        </QuietButton>
      </div>
    </PropertySection>
  )
}

/**
 * A blocking volume in Details: its box, the volume it blocks, and its density falloff.
 */
function BlockingDetails({
  blocking,
  volumes,
}: {
  blocking: FoliageBlockingVolume
  volumes: readonly FoliageVolume[]
}) {
  const { t } = useTranslation()
  const update = (patch: Record<string, unknown>) =>
    act('foliage.updateBlockingVolume', { id: blocking.id, ...patch })
  const hint = (key: FoliageField) => HINT_LEFT(t(`foliage.${key}Hint`))
  const wait = blockingRowWaitsOn(volumes)
  const blocked = wait && needSentence(t, wait, null)
  return (
    <PropertySection title={t('foliage.blockingVolume')} scId="foliage.blockingVolume">
      <TextField
        label={t('foliage.volumeName')}
        hint={hint('volumeName')}
        value={blocking.name}
        onChange={name => update({ name })}
        scId="foliage.blockingName"
      />
      <BoxFields box={blocking} defaults={BLOCKING_DEFAULTS} onChange={update} />
      <SelectField<string>
        label={t('foliage.blockedVolume')}
        {...rowState(t('foliage.blockedVolumeHint'), blocked)}
        value={blocking.volume ?? EVERY_VOLUME}
        options={[
          { value: EVERY_VOLUME, label: t('foliage.everyVolume') },
          ...volumes.map(volume => ({ value: volume.id, label: volume.name })),
        ]}
        onChange={value => update({ volume: value === EVERY_VOLUME ? null : value })}
        scId="foliage.blockedVolume"
      />
      <FalloffFields
        falloff={blocking.densityFalloff}
        hint={t('foliage.blockingFalloffHint')}
        blocked={blocked}
        onChange={densityFalloff => update({ densityFalloff })}
      />
      <div className="flex flex-wrap justify-end gap-2">
        <Button
          {...HINT_TOP(t('foliage.removeBlockingHint'))}
          onClick={() => act('foliage.removeBlockingVolume', { id: blocking.id })}
        >
          {t('foliage.removeVolume')}
        </Button>
      </div>
    </PropertySection>
  )
}

/** The blocking volume's choice that names no one volume: it blocks them all. */
const EVERY_VOLUME = '*'

/** A box's corner and extent on the ground, as four numbers. */
function BoxFields({
  box,
  defaults,
  onChange,
}: {
  box: Pick<FoliageVolume, 'origin' | 'size'>
  defaults: Pick<FoliageVolume, 'origin' | 'size'>
  onChange: (patch: Record<string, unknown>) => void
}) {
  const { t } = useTranslation()
  return (
    <>
      {BOX_FIELDS.map(({ field, part, axis }) => (
        <NumberField
          key={field}
          label={t(`foliage.${field}`)}
          hint={HINT_LEFT(t(`foliage.${field}Hint`))}
          value={box[part][axis]}
          min={part === 'size' ? 1 : -100_000}
          max={100_000}
          step={0.5}
          onChange={value => onChange({ [part]: { ...box[part], [axis]: value } })}
          onReset={resetTo(box[part][axis], defaults[part][axis], value =>
            onChange({ [part]: { ...box[part], [axis]: value } }),
          )}
          scId={`foliage.${field}`}
        />
      ))}
    </>
  )
}

/** The four numbers of a box, each the axis of its corner or its extent it writes. */
const BOX_FIELDS: readonly { field: FoliageField; part: 'origin' | 'size'; axis: 'x' | 'z' }[] = [
  { field: 'originX', part: 'origin', axis: 'x' },
  { field: 'originZ', part: 'origin', axis: 'z' },
  { field: 'sizeX', part: 'size', axis: 'x' },
  { field: 'sizeZ', part: 'size', axis: 'z' },
]
