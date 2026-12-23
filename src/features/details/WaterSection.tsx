import { useCallback, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { DescriptorSection } from '@/components/DescriptorSection'
import { PropertySection } from '@/components/PropertySection'
import { SelectField } from '@/components/SelectField'
import { act } from '@/core/actions/registry'
import { familyOf, type FieldSchema } from '@/engine/engineSchema'
import { useModuleOn } from '@/engine/openProjectModules'
import { fieldWords } from '@/features/settings/fieldWords'
import { useSettingInForce } from '@/features/settings/gates/useSettingInForce'
import { SchemaForm } from '@/features/settings/SchemaForm'
import { HINT_LEFT } from '@/helpers/tooltip'
import { useEngineSchema } from '@/hooks/useEngineSchema'
import type { Actor } from '@/model/level'
import {
  floatingWater,
  presetOf,
  WATER_DEFAULTS,
  WATER_PRESET_NAMES,
  waterSettings,
  type WaterActor,
  type WaterDrawing,
  type WaterSettings,
} from '@/model/water'
import { useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import type { PropertyField, PropertySpec } from '@shared/domain/propertySpec'
import { useCommonFields, useDiffer, useKindPeers, usePatch } from './detailsTargets'

type WaterField = keyof WaterSettings
type Specs = Partial<Record<WaterField, PropertySpec | null>>

const share: PropertySpec = { control: 'slider', min: 0, max: 1, step: 0.01 }
const metres = (min: number, step: number): PropertySpec => ({ control: 'number', min, step })

/** The fields of each section, in the order they are read; null for a switch. */
const LOOK: Specs = {
  width: metres(0.1, 1),
  length: metres(0.1, 1),
  tint: { control: 'color' },
  visibility: metres(0.05, 0.5),
  cloudiness: share,
  roughness: share,
}
const WAVES: Specs = {
  waveHeight: metres(0, 0.01),
  waveLength: metres(0.2, 0.5),
  waveDirection: { control: 'number', step: 5 },
  waveSteepness: share,
}
const FLOATING: Specs = {
  density: metres(1, 25),
  linearDrag: metres(0, 0.05),
  angularDrag: metres(0, 0.01),
  current: { control: 'vector3', step: 0.1 },
  yield: metres(0, 100),
  suction: metres(0, 100),
}
const CAMERA: Specs = {
  underwater: null,
  depth: metres(0.1, 0.5),
  overlapPriority: { control: 'number', min: -1000, max: 1000, step: 1 },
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

const waterLookFields = (actor: WaterActor) => waterFields(actor, LOOK)

/** `floats`: whether the scene's bodies float in this one, whose waves are the only ones drawn. With
 *  no height there is no wave to shape. */
export const waterWaveFields = (actor: WaterActor, floats: boolean) =>
  waterFields(actor, WAVES, (name, water) => {
    if (!floats) return 'details.water.needs.first'
    return name !== 'waveHeight' && water.waveHeight === 0
      ? 'details.water.needs.height'
      : undefined
  })

/** `floats`, as for the waves. */
export const waterFloatingFields = (actor: WaterActor, floats: boolean) =>
  waterFields(actor, FLOATING, () => (floats ? undefined : 'details.water.needs.first'))

export const waterCameraFields = (actor: WaterActor) =>
  waterFields(actor, CAMERA, (name, water) =>
    name === 'depth' && !water.underwater ? 'details.water.needs.underwater' : undefined,
  )

/** The Water in the Details panel: its look, its waves, what light does under it, what floats. */
export function WaterSections({ actor }: { actor: WaterActor }) {
  const { t } = useTranslation()
  const patch = usePatch(actor)
  // Nothing floats, nor does the water move, without the physics.
  const physics = useModuleOn('physics')
  const floating = useLevelStore(state => (state.level ? floatingWater(state.level)?.id : null))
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
  const look = useCommonFields(actor, waterLookFields)
  const waves = useCommonFields(actor, one => waterWaveFields(one, one.id === floating))
  const floats = useCommonFields(actor, one => waterFloatingFields(one, one.id === floating))
  const camera = useCommonFields(actor, waterCameraFields)
  return (
    <>
      <PresetSection actor={actor} />
      <DescriptorSection {...section('look', look)} />
      <DescriptorSection {...section('waves', waves)} />
      <DrawingSection />
      {physics && <DescriptorSection {...section('floating', floats)} />}
      <DescriptorSection
        {...section('camera', camera)}
        onClear={field => patch({ [field]: undefined })}
      />
    </>
  )
}

/** The ready looks: the one the water has is read off its fields, never stored. */
function PresetSection({ actor }: { actor: WaterActor }) {
  const { t } = useTranslation()
  const ids = [actor, ...useKindPeers(actor)].map(one => one.id)
  const differ = useDiffer(actor)(presetOf)
  return (
    <PropertySection
      title={t('details.water.sections.preset.title')}
      description={t('details.water.sections.preset.description')}
      scId="water.preset"
    >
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
    </PropertySection>
  )
}

/** The engine's settings shown here, each with the switch it waits on. */
const DRAWING: Record<keyof WaterDrawing, 'thinWaterCaustics' | 'thinWaterRipples' | null> = {
  thinWaterCaustics: null,
  thinWaterCausticsDepth: 'thinWaterCaustics',
  thinWaterRipples: null,
  thinWaterRipplesStrength: 'thinWaterRipples',
  thinWaterRipplesScale: 'thinWaterRipples',
  thinWaterRipplesSpeed: 'thinWaterRipples',
}
const SWITCH_NEEDS = {
  thinWaterCaustics: 'details.water.needs.caustics',
  thinWaterRipples: 'details.water.needs.ripples',
}
const NOTHING: Readonly<Record<string, unknown>> = {}

/** A sun whose shadows the engine draws the light patterns with. */
const isCastingSun = (one: Actor) =>
  one.kind === 'light' && one.light === 'directional' && one.visible && one.castShadow

/** The light patterns on the floor and the small ripples: the scene's, so every water's of it. */
function DrawingSection() {
  const { t } = useTranslation()
  const schema = useEngineSchema()
  const inForce = useSettingInForce()
  const own = useLevelStore(state => state.level?.settings.engine?.values) ?? NOTHING
  const project = useProjectStore(state => state.project?.engine?.values) ?? NOTHING
  const sun = useLevelStore(state => state.level?.actors.some(isCastingSun) ?? false)
  const fields = useMemo(() => {
    const family = schema && familyOf(schema, 'thinWaterCaustics')
    const shown: Record<string, FieldSchema> = {}
    for (const name of Object.keys(DRAWING)) {
      const field = family?.fields[name]
      // What a row goes back to is the project's value, where it has one.
      if (field) shown[name] = name in project ? { ...field, default: project[name] } : field
    }
    return shown
  }, [schema, project])
  const blocked = useMemo(() => {
    const waits: Record<string, string> = {}
    for (const [name, needs] of Object.entries(DRAWING))
      if (needs && inForce?.(needs) !== true) waits[name] = t(SWITCH_NEEDS[needs])
    if (!sun) waits.thinWaterCaustics = waits.thinWaterCausticsDepth = t('details.water.needs.sun')
    return waits
  }, [inForce, sun, t])
  const write = useCallback(
    (name: string, value: unknown) =>
      act('engine.setSettings', { scope: 'level', values: { [name]: value } }, 'ui'),
    [],
  )
  return (
    <PropertySection
      title={t('details.water.sections.drawing.title')}
      description={t('details.water.sections.drawing.description')}
      scId="water.drawing"
    >
      <SchemaForm
        fields={fields}
        values={own}
        scId="water.drawing"
        words={fieldWords('families.thinWater')}
        blocked={blocked}
        onChange={write}
      />
    </PropertySection>
  )
}
