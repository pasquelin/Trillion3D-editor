import { mdiClose } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { ColorField } from '@/components/ColorField'
import { NumberField } from '@/components/NumberField'
import { PropertySection } from '@/components/PropertySection'
import { SelectField } from '@/components/SelectField'
import { SliderField } from '@/components/SliderField'
import { ToggleField } from '@/components/ToggleField'
import { ToolButton } from '@/components/ToolButton'
import { rowState } from '@/components/fieldDisabled'
import { needSentence } from '@/features/details/fieldNeeds'
import { resetTo } from '@/helpers/resetTo'
import { TIP_LEFT } from '@/helpers/tooltip'
import { BLADES_DENSITY_MAX, type GrassBlades, type GrassBladesVariety } from '@/model/foliage'
import type { GrassType } from '@/model/foliage'
import { GROUND_MATERIAL_CHANNELS, type GroundMaterialChannel } from '@/model/world'
import { GRASS_TRAMPLE_MOST_SECONDS } from '#engine/packages/sdk-browser/src/modules/terrain/grass/varietyDefaults.ts'
import { hexToLinear } from '@shared/color'
import { colourFromLinearRgb } from '@shared/domain/color'
import { bladesVariety } from './foliageDefaults'
import type { BladesField, BladesRange } from './foliageFields'
import { bladesRowWaitsOn, type FoliageWait } from './foliageWaits'
import { IntervalField } from './IntervalField'

/** What a variety of blades holds when every field is the engine's default. */
const DEFAULTS = bladesVariety()

/** The fields of the blades from 0 to 1, one slider each, in the order they are drawn. */
type UnitField =
  | 'tipTaper'
  | 'bend'
  | 'lean'
  | 'twist'
  | 'stiffness'
  | 'trampleDepth'
  | 'clumping'
  | 'dryness'
  | 'drynessVariation'
  | 'colorVariation'
  | 'groundTint'
  | 'roughness'
  | 'transmission'
  | 'opacity'
const SHAPE: readonly UnitField[] = ['tipTaper', 'bend', 'lean', 'twist', 'stiffness', 'clumping']
/** The seconds of a wake under a step, one number each, from 0 to the engine's most. */
type SecondsField = 'trampleHold' | 'trampleDuration'
const COLOUR_SHARES: readonly UnitField[] = [
  'dryness',
  'drynessVariation',
  'colorVariation',
  'groundTint',
]
const LIGHT: readonly UnitField[] = ['roughness', 'transmission', 'opacity']
const TRAMPLE_SECONDS: readonly SecondsField[] = ['trampleHold', 'trampleDuration']
const COLOURS = ['rootColor', 'tipColor', 'dryColor'] satisfies readonly (BladesField &
  keyof GrassBlades)[]
/** The variety's own switches, one box each, reset to the engine's default. */
type SwitchField = 'castShadow' | 'clearUnderObjects' | 'tuftCards'
/** The variety's own shares from 0 to 1, one slider each, reset to the engine's default. */
type CoverField = 'groundCover' | 'nearCover'
const COVER: readonly CoverField[] = ['groundCover', 'nearCover']

/** The height layer's choice: none, or one of the paint layers. */
type HeightLayerChoice = GroundMaterialChannel | 'none'

/**
 * A variety of blades in a grass type's Details: the engine's own fields (`GrassBladesVariety`),
 * each row drawn from its key and kind — its density and distances, its shape, its colours, how it
 * takes the light and its shadow. Each change sends the whole variety back (`onChange`).
 */
export function BladesDetails({
  grass,
  variety,
  index,
  painted,
  onChange,
  onRemove,
}: {
  grass: GrassType
  variety: GrassBladesVariety
  index: number
  painted: boolean
  onChange: (variety: GrassBladesVariety) => void
  onRemove: () => void
}) {
  const { t } = useTranslation()
  const scId = `foliage.variety.${index}`
  const set = (patch: Partial<GrassBladesVariety>) => onChange({ ...variety, ...patch })
  const setBlades = (patch: Partial<GrassBlades>) =>
    set({ blades: { ...variety.blades, ...patch } })
  const said = (wait: FoliageWait | undefined) => wait && needSentence(t, wait, null)
  const waits = (row: Parameters<typeof bladesRowWaitsOn>[3]) =>
    said(bladesRowWaitsOn(grass, painted, variety, row))
  const label = (field: BladesField) => t(`foliage.blades.${field}`)
  const state = (field: BladesField, row: Parameters<typeof bladesRowWaitsOn>[3] = 'other') =>
    rowState(t(`foliage.blades.${field}Hint`), waits(row))
  const range = (key: BladesRange) => ({
    min: t(`foliage.blades.${key}Min`),
    max: t(`foliage.blades.${key}Max`),
    hint: t(`foliage.blades.${key}Hint`),
  })

  /** A number of the blades from 0 up, its row's label, hint, reset and shortcut. */
  const numeric = (field: UnitField | SecondsField) => ({
    label: label(field),
    ...state(field),
    value: variety.blades[field],
    min: 0,
    onChange: (value: number) => setBlades({ [field]: value }),
    onReset: resetTo(variety.blades[field], DEFAULTS.blades[field], value =>
      setBlades({ [field]: value }),
    ),
    scId: `${scId}.${field}`,
  })
  const unit = (field: UnitField) => (
    <SliderField key={field} {...numeric(field)} max={1} step={0.01} />
  )
  const seconds = (field: SecondsField) => (
    <NumberField key={field} {...numeric(field)} max={GRASS_TRAMPLE_MOST_SECONDS} step={0.1} />
  )

  const toggle = (field: SwitchField) => (
    <ToggleField
      label={label(field)}
      {...state(field)}
      value={variety[field]}
      onChange={value => set({ [field]: value })}
      onReset={resetTo(variety[field], DEFAULTS[field], value => set({ [field]: value }))}
      scId={`${scId}.${field}`}
    />
  )

  const cover = (field: CoverField) => (
    <SliderField
      key={field}
      label={label(field)}
      {...state(field)}
      value={variety[field]}
      min={0}
      max={1}
      step={0.01}
      onChange={value => set({ [field]: value })}
      onReset={resetTo(variety[field], DEFAULTS[field], value => set({ [field]: value }))}
      scId={`${scId}.${field}`}
    />
  )

  const heightLayer: HeightLayerChoice = variety.blades.heightLayer ?? 'none'
  return (
    <PropertySection
      title={t('foliage.bladesVariety')}
      scId={scId}
      actions={
        <ToolButton
          icon={mdiClose}
          label={t('foliage.removeVariety')}
          description={t('foliage.removeBladesHint')}
          tooltip={TIP_LEFT}
          onClick={onRemove}
        />
      }
    >
      <NumberField
        label={label('density')}
        {...state('density', 'density')}
        value={variety.density}
        min={0}
        max={BLADES_DENSITY_MAX}
        step={1}
        onChange={density => set({ density })}
        onReset={resetTo(variety.density, DEFAULTS.density, density => set({ density }))}
        scId={`${scId}.density`}
      />
      <IntervalField
        name={range('cullDistance')}
        value={{ min: variety.startCullDistance, max: variety.endCullDistance }}
        min={0}
        max={100_000}
        step={1}
        defaults={{ min: DEFAULTS.startCullDistance, max: DEFAULTS.endCullDistance }}
        scId={`${scId}.cullDistance`}
        blocked={waits('cullDistance')}
        onChange={({ min, max }) => set({ startCullDistance: min, endCullDistance: max })}
      />
      <IntervalField
        name={range('allowedDensityRange')}
        value={spanOf(variety.allowedDensityRange)}
        min={0}
        max={1}
        step={0.01}
        defaults={spanOf(DEFAULTS.allowedDensityRange)}
        scId={`${scId}.allowedDensityRange`}
        blocked={waits('other')}
        onChange={span => set({ allowedDensityRange: [span.min, span.max] })}
      />
      <IntervalField
        name={range('height')}
        value={spanOf(variety.blades.height)}
        min={0}
        max={10}
        step={0.01}
        defaults={spanOf(DEFAULTS.blades.height)}
        scId={`${scId}.height`}
        blocked={waits('other')}
        onChange={span => setBlades({ height: [span.min, span.max] })}
      />
      <IntervalField
        name={range('width')}
        value={spanOf(variety.blades.width)}
        min={0}
        max={1}
        step={0.001}
        defaults={spanOf(DEFAULTS.blades.width)}
        scId={`${scId}.width`}
        blocked={waits('other')}
        onChange={span => setBlades({ width: [span.min, span.max] })}
      />
      {SHAPE.map(unit)}
      {TRAMPLE_SECONDS.map(seconds)}
      {unit('trampleDepth')}
      <NumberField
        label={label('heightVariationScale')}
        {...state('heightVariationScale')}
        value={variety.blades.heightVariation.scale}
        min={0}
        max={10_000}
        step={1}
        onChange={scale =>
          setBlades({ heightVariation: { ...variety.blades.heightVariation, scale } })
        }
        onReset={resetTo(
          variety.blades.heightVariation.scale,
          DEFAULTS.blades.heightVariation.scale,
          scale => setBlades({ heightVariation: { ...variety.blades.heightVariation, scale } }),
        )}
        scId={`${scId}.heightVariationScale`}
      />
      <SliderField
        label={label('heightVariationAmount')}
        {...state('heightVariationAmount')}
        value={variety.blades.heightVariation.amount}
        min={0}
        max={1}
        step={0.01}
        onChange={amount =>
          setBlades({ heightVariation: { ...variety.blades.heightVariation, amount } })
        }
        onReset={resetTo(
          variety.blades.heightVariation.amount,
          DEFAULTS.blades.heightVariation.amount,
          amount => setBlades({ heightVariation: { ...variety.blades.heightVariation, amount } }),
        )}
        scId={`${scId}.heightVariationAmount`}
      />
      <SelectField<HeightLayerChoice>
        label={label('heightLayer')}
        {...state('heightLayer')}
        value={heightLayer}
        options={[
          { value: 'none', label: t('foliage.blades.noHeightLayer') },
          ...GROUND_MATERIAL_CHANNELS.map(channel => ({
            value: channel,
            label: t(`world.groundChannel_${channel}`),
          })),
        ]}
        onChange={choice => setBlades({ heightLayer: choice === 'none' ? undefined : choice })}
        resettable
        onReset={heightLayer === 'none' ? undefined : () => setBlades({ heightLayer: undefined })}
        scId={`${scId}.heightLayer`}
      />
      {COLOURS.map(field => (
        <ColorField
          key={field}
          label={label(field)}
          {...state(field)}
          value={colourFromLinearRgb(variety.blades[field])}
          onChange={hex => setBlades({ [field]: hexToLinear(hex) })}
          onReset={
            sameList(variety.blades[field], DEFAULTS.blades[field])
              ? undefined
              : () => setBlades({ [field]: DEFAULTS.blades[field] })
          }
          scId={`${scId}.${field}`}
        />
      ))}
      {COLOUR_SHARES.map(unit)}
      {LIGHT.map(unit)}
      {toggle('castShadow')}
      <NumberField
        label={label('shadowDistance')}
        {...state('shadowDistance', 'shadowDistance')}
        value={variety.blades.shadowDistance}
        min={0}
        max={100_000}
        step={1}
        onChange={shadowDistance => setBlades({ shadowDistance })}
        onReset={resetTo(
          variety.blades.shadowDistance,
          DEFAULTS.blades.shadowDistance,
          shadowDistance => setBlades({ shadowDistance }),
        )}
        scId={`${scId}.shadowDistance`}
      />
      {toggle('clearUnderObjects')}
      {COVER.map(cover)}
      {toggle('tuftCards')}
      <ToggleField
        label={label('enableDensityScaling')}
        {...state('enableDensityScaling')}
        // Left out, the type's: shown as what it follows, put back to following it by the reset.
        value={variety.enableDensityScaling ?? grass.enableDensityScaling}
        onChange={enableDensityScaling => set({ enableDensityScaling })}
        onReset={
          variety.enableDensityScaling === undefined
            ? undefined
            : () => set({ enableDensityScaling: undefined })
        }
        scId={`${scId}.enableDensityScaling`}
      />
    </PropertySection>
  )
}

/** A range of the engine's, as the range rows edit one. */
const spanOf = ([min, max]: readonly [number, number]) => ({ min, max })

const sameList = (one: readonly number[], other: readonly number[]) =>
  one.length === other.length && one.every((value, at) => value === other[at])
