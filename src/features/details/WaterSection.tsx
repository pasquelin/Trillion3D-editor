import { useCallback, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useShallow } from 'zustand/react/shallow'
import { DescriptorSection } from '@/components/DescriptorSection'
import { PropertySection } from '@/components/PropertySection'
import { SelectField } from '@/components/SelectField'
import { VectorField } from '@/components/VectorField'
import { act } from '@/core/actions/registry'
import { EDIT_GESTURE } from '@/core/gesture'
import { familyOf, type FieldSchema } from '@/engine/engineSchema'
import { useModuleOn } from '@/engine/openProjectModules'
import { fieldWords } from '@/features/settings/fieldWords'
import { useSettingWaits } from '@/features/settings/gates/useSettingInForce'
import { SchemaForm } from '@/features/settings/SchemaForm'
import { HINT_LEFT } from '@/helpers/tooltip'
import { useEngineSchema } from '@/hooks/useEngineSchema'
import { actorsById, showsWithParents } from '@/model/hierarchy'
import type { Level } from '@/model/level'
import { fieldsOf, isOn, partsOf } from '@/model/skyParts'
import {
  presetOf,
  WATER_DEFAULTS,
  WATER_PRESET_NAMES,
  waterSettings,
  watersIn,
  waterWait,
  type WaterActor,
  type WaterDrawing,
  type WaterSettings,
  type WaterWait,
} from '@/model/water'
import { WATER_RANGES } from '@/model/waterRanges'
import { useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import type { PropertyField, PropertySpec } from '@shared/domain/propertySpec'
import { useCommonFields, useDiffer, useKindPeers, usePatch } from './detailsTargets'

type WaterField = keyof WaterSettings
type Specs = Partial<Record<WaterField, PropertySpec | null>>

type Ranged = keyof typeof WATER_RANGES

const number = (name: Ranged, step: number): PropertySpec => ({
  control: 'number',
  ...WATER_RANGES[name],
  step,
})
/** For a number both ends of which mean something. */
const slider = (name: Ranged, step = 0.01): PropertySpec => ({
  control: 'slider',
  ...WATER_RANGES[name],
  step,
})

/** The fields of each section, in the order they are read; null for a switch. */
const MAIN: Specs = {
  tint: { control: 'color' },
  visibility: number('visibility', 0.5),
  waveHeight: number('waveHeight', 0.01),
}
const WAVES: Specs = {
  waveLength: number('waveLength', 0.5),
  waveDirection: { control: 'number', step: 5 },
  waveSteepness: slider('waveSteepness'),
  waveSpread: slider('waveSpread'),
  wavePhase: { control: 'number', step: 5 },
}
/** Beside the waves: it chooses the water that carries them. */
const PRIORITY: Specs = {
  overlapPriority: number('overlapPriority', 1),
}
const FLOATING: Specs = {
  density: number('density', 25),
  linearDrag: number('linearDrag', 0.05),
  angularDrag: number('angularDrag', 0.01),
  current: { control: 'vector3', step: 0.1 },
}
const CAMERA: Specs = {
  underwater: null,
  depth: number('depth', 0.5),
}
const ADVANCED: Specs = {
  cloudiness: slider('cloudiness'),
  roughness: slider('roughness'),
  reflectivity: slider('reflectivity'),
  refractionIndex: slider('refractionIndex'),
  forwardScattering: slider('forwardScattering', 0.05),
  behindColor: { control: 'color' },
  cover: slider('cover'),
  coverColor: { control: 'color' },
}
/** What a mud does to a body, no water does. */
const MUD: Specs = {
  yield: number('yield', 100),
  suction: number('suction', 100),
}

/** Where a scrub of a depth never set starts, in metres. */
const FIRST_DEPTH = 2

/** The fields `specs` lists as descriptors; `waits`, what each waits on in the water it is of. */
function waterFields(
  actor: WaterActor,
  specs: Specs,
  waits: (name: WaterField, water: WaterSettings) => string | undefined = () => undefined,
): PropertyField[] {
  const water = waterSettings(actor)
  // `specs`' own keys.
  return (Object.keys(specs) as WaterField[]).map(name => {
    const spec = specs[name]
    const blocked = waits(name, water)
    return {
      name,
      value: water[name] ?? FIRST_DEPTH,
      ...(spec ? { spec } : {}),
      ...(name === 'depth'
        ? { optional: true, unset: water.depth === undefined }
        : { fallback: WATER_DEFAULTS[name] }),
      ...(blocked ? { blocked } : {}),
    }
  })
}

/** What a water that carries neither waves nor bodies says of it. */
const CARRY_WORDS: Record<WaterWait, string> = {
  hidden: 'details.water.needs.shown',
  other: 'details.water.needs.first',
  large: 'details.water.needs.longer',
}
const carryWord = (wait: WaterWait | null) => (wait ? CARRY_WORDS[wait] : undefined)
/** The bodies float in a water too large for its waves. */
const floatWord = (wait: WaterWait | null) => carryWord(wait === 'large' ? null : wait)

/** Only the height of the waves waits on something: the water that carries them. */
export const waterMainFields = (actor: WaterActor, wait: WaterWait | null) =>
  waterFields(actor, MAIN, name => (name === 'waveHeight' ? carryWord(wait) : undefined))

/** With no height there is no wave to shape. `several`: whether the scene holds other waters. */
export const waterWaveFields = (actor: WaterActor, wait: WaterWait | null, several: boolean) => [
  ...waterFields(
    actor,
    WAVES,
    // Longer waves are what a water too large for its own needs.
    (name, water) =>
      (name === 'waveLength' ? floatWord(wait) : carryWord(wait)) ??
      (water.waveHeight === 0 ? 'details.water.needs.height' : undefined),
  ),
  ...(several ? waterFields(actor, PRIORITY) : []),
]

export const waterFloatingFields = (actor: WaterActor, wait: WaterWait | null) =>
  waterFields(actor, FLOATING, () => floatWord(wait))

export const waterCameraFields = (actor: WaterActor) =>
  waterFields(actor, CAMERA, (name, water) =>
    name === 'depth' && !water.underwater ? 'details.water.needs.underwater' : undefined,
  )

/** `physics`: whether the project has any body for a mud to hold. */
const waterAdvancedFields = (actor: WaterActor, wait: WaterWait | null, physics: boolean) => [
  ...waterFields(actor, ADVANCED, (name, water) =>
    name === 'coverColor' && water.cover === 0 ? 'details.water.needs.cover' : undefined,
  ),
  ...(physics ? waterFields(actor, MUD, () => floatWord(wait)) : []),
]

/**
 * The Water in the Details panel: what a first water needs, seven rows at most, then the rest in
 * folds that start closed.
 */
export function WaterSections({ actor }: { actor: WaterActor }) {
  const { t } = useTranslation()
  const patch = usePatch(actor)
  // Nothing floats without the physics.
  const physics = useModuleOn('physics')
  const several = useLevelStore(state => state.level !== null && watersIn(state.level) > 1)
  const ids = [actor, ...useKindPeers(actor)].map(one => one.id)
  const waits = useLevelStore(
    useShallow(state => ids.map(id => (state.level ? waterWait(state.level, id) : null))),
  )
  const waitOf = (one: WaterActor) => waits[ids.indexOf(one.id)] ?? null
  const drawing = useWaterDrawing()
  const section = (name: string, fields: PropertyField[]) => ({
    title: t(`details.water.sections.${name}.title`),
    description: t(`details.water.sections.${name}.description`),
    scId: `water.${name}`,
    fields,
    labelPrefix: 'details.water.fields.',
    hintPrefix: 'details.water.fieldHints.',
    onChange: (field: string, value: unknown) => patch({ [field]: value }),
    onPatch: patch,
  })
  const main = useCommonFields(actor, one => waterMainFields(one, waitOf(one)))
  const waves = useCommonFields(actor, one => waterWaveFields(one, waitOf(one), several))
  const floats = useCommonFields(actor, one => waterFloatingFields(one, waitOf(one)))
  const camera = useCommonFields(actor, waterCameraFields)
  const advanced = useCommonFields(actor, one => waterAdvancedFields(one, waitOf(one), physics))
  return (
    <>
      <DescriptorSection
        {...section('main', main)}
        before={
          <>
            <PresetField actor={actor} ids={ids} />
            <SizeField actor={actor} />
          </>
        }
      />
      <DrawingSection name="drawing" shown={SWITCHES} drawing={drawing} />
      <DescriptorSection {...section('waves', waves)} defaultOpen={false} />
      {physics && <DescriptorSection {...section('floating', floats)} defaultOpen={false} />}
      <DescriptorSection
        {...section('camera', camera)}
        defaultOpen={false}
        onClear={field => patch({ [field]: undefined })}
      />
      <DescriptorSection {...section('advanced', advanced)} defaultOpen={false}>
        <DrawingSection name="drawingDetails" shown={DETAILS} drawing={drawing} />
        <DrawingSection
          name="quality"
          shown={drawing.others}
          drawing={drawing}
          defaultOpen={false}
        />
      </DescriptorSection>
    </>
  )
}

/** The ready looks: the one the water has is read off its fields, never stored. */
function PresetField({ actor, ids }: { actor: WaterActor; ids: string[] }) {
  const { t } = useTranslation()
  const differ = useDiffer(actor)(presetOf)
  return (
    <SelectField
      label={t('details.water.preset')}
      value={differ ? null : presetOf(actor)}
      unnamedLabel={t('details.water.presetOwn')}
      options={WATER_PRESET_NAMES.map(name => ({
        value: name,
        label: t(`details.water.presets.${name}`),
      }))}
      hint={HINT_LEFT(t('details.water.presetHint'))}
      scId="water.preset"
      onChange={preset => act('water.applyPreset', { ids, preset }, 'ui')}
    />
  )
}

/** The two sides of the surface on one line, along the actor's own X and Z. */
function SizeField({ actor }: { actor: WaterActor }) {
  const { t } = useTranslation()
  const patch = usePatch(actor)
  const differ = useDiffer(actor)
  const { width, length } = waterSettings(actor)
  const mixedAxes: ('x' | 'z')[] = []
  if (differ(one => waterSettings(one).width)) mixedAxes.push('x')
  if (differ(one => waterSettings(one).length)) mixedAxes.push('z')
  return (
    <VectorField<{ x: number; z: number }>
      {...EDIT_GESTURE}
      label={t('details.water.size')}
      value={{ x: width, z: length }}
      // Both sides have one range.
      {...WATER_RANGES.width}
      step={1}
      mixedAxes={mixedAxes}
      defaults={{ x: WATER_DEFAULTS.width, z: WATER_DEFAULTS.length }}
      hint={HINT_LEFT(t('details.water.sizeHint'))}
      scId="water.main.size"
      onChange={(next, axis) =>
        patch({
          ...(axis !== 'z' && { width: next.x }),
          ...(axis !== 'x' && { length: next.z }),
        })
      }
    />
  )
}

/** The engine's settings every water of the scene shares: their switches, then what they set. */
const SWITCHES = ['thinWaterCaustics', 'thinWaterRipples'] satisfies (keyof WaterDrawing)[]
const DETAILS = [
  'thinWaterCausticsDepth',
  'thinWaterRipplesStrength',
  'thinWaterRipplesScale',
  'thinWaterRipplesSpeed',
] satisfies (keyof WaterDrawing)[]
/** The rows drawn apart from the rest of the engine's family, which `quality` lists whole. */
const SORTED: ReadonlySet<string> = new Set([...SWITCHES, ...DETAILS])
const NOTHING: Readonly<Record<string, unknown>> = {}

/** Whether the scene shows a sun whose shadows the engine draws the light patterns with: the sky's,
 *  `skyOn` where the project has the sky at all, or a directional light. */
function hasCastingSun(level: Level, skyOn: boolean): boolean {
  const { sun } = partsOf(level.settings.sky)
  // Unset, the sky's sun casts them (`SKY_SCHEMA`).
  if (skyOn && isOn(sun) && fieldsOf(sun).castShadow !== false) return true
  const byId = actorsById(level)
  return level.actors.some(
    one =>
      one.kind === 'light' &&
      one.light === 'directional' &&
      one.castShadow &&
      showsWithParents(one, byId),
  )
}

type Drawing = {
  fields: Record<string, FieldSchema>
  values: Readonly<Record<string, unknown>>
  blocked: Readonly<Record<string, string>>
  /** Every other setting the engine has of the water: a new one lands here on its own. */
  others: readonly string[]
}

/** The scene's light patterns and small ripples: their rows, what it holds, what each waits on. */
function useWaterDrawing(): Drawing {
  const { t } = useTranslation()
  const schema = useEngineSchema()
  const family = schema ? familyOf(schema, 'thinWaterCaustics')?.fields : undefined
  const names = useMemo(() => Object.keys(family ?? {}), [family])
  const others = useMemo(() => names.filter(name => !SORTED.has(name)), [names])
  const waits = useSettingWaits(names)
  const own = useLevelStore(state => state.level?.settings.engine?.values) ?? NOTHING
  const project = useProjectStore(state => state.project?.engine?.values) ?? NOTHING
  const skyOn = useModuleOn('sky')
  const sun = useLevelStore(state => state.level !== null && hasCastingSun(state.level, skyOn))
  const fields = useMemo(() => {
    const shown: Record<string, FieldSchema> = {}
    // What a row goes back to is the project's value, where it has one.
    for (const [name, field] of Object.entries(family ?? {}))
      shown[name] = name in project ? { ...field, default: project[name] } : field
    return shown
  }, [family, project])
  const blocked = useMemo(() => {
    const said = Object.fromEntries(Object.entries(waits).map(([name, key]) => [name, t(key)]))
    // The settings window cannot say it: no table of it reads the scene's lights.
    const needsSun = sun ? undefined : t('details.water.needs.sun')
    // What a setting says first stays first: a sun would not help while another pass lights them.
    return needsSun === undefined
      ? said
      : { thinWaterCaustics: needsSun, thinWaterCausticsDepth: needsSun, ...said }
  }, [waits, sun, t])
  return { fields, values: own, blocked, others }
}

type DrawingSectionProps = {
  name: 'drawing' | 'drawingDetails' | 'quality'
  shown: readonly string[]
  drawing: Drawing
  defaultOpen?: boolean
}

/** Some of the scene's settings of its waters, under a title saying they are every water's. */
function DrawingSection({ name, shown, drawing, defaultOpen }: DrawingSectionProps) {
  const { t } = useTranslation()
  const { fields: all, values, blocked } = drawing
  const fields = useMemo(
    () => Object.fromEntries(shown.flatMap(one => (all[one] ? [[one, all[one]]] : []))),
    [all, shown],
  )
  const write = useCallback(
    (field: string, value: unknown) =>
      act('engine.setSettings', { scope: 'level', values: { [field]: value } }, 'ui'),
    [],
  )
  return (
    <PropertySection
      title={t(`details.water.sections.${name}.title`)}
      description={t(`details.water.sections.${name}.description`)}
      scId={`water.${name}`}
      defaultOpen={defaultOpen}
    >
      <SchemaForm
        fields={fields}
        values={values}
        scId={`water.${name}`}
        words={fieldWords('families.thinWater')}
        blocked={blocked}
        onChange={write}
      />
    </PropertySection>
  )
}
