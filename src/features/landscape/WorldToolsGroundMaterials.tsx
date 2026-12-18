import { useTranslation } from 'react-i18next'
import { PropertySection } from '@/components/PropertySection'
import { SelectField } from '@/components/SelectField'
import { SliderField } from '@/components/SliderField'
import { TextField } from '@/components/TextField'
import { ToggleField } from '@/components/ToggleField'
import { rowState } from '@/components/fieldDisabled'
import { act } from '@/core/actions/registry'
import { useModuleOn } from '@/engine/openProjectModules'
import { EDIT_GESTURE } from '@/core/gesture'
import { HINT_LEFT } from '@/helpers/tooltip'
import { DEFAULT_LAYER_INFO, LAYER_BLENDS } from '@/model/landscape'
import {
  GROUND_MATERIAL_CHANNELS,
  type GroundMaterialChannel,
  type GroundMaterialLayer,
  type ReliefLayer,
} from '@/model/world'
import { useLevelStore } from '@/stores/level'
import { activeGround, armGround, writeGround } from './groundMaterials'
import { useLandscapeStore } from './landscapeStore'
import { ChoiceRow } from '@/components/rows'
import { PictureField } from '@/features/details/PictureField'
import { useSculptSettings } from './sculptSettings'

/** The sliders of a layer's physical material, read once it is named: how bodies slide and bounce
 *  on it, the physics' alone, and what a tyre leaves on it, the tyre marks' too. */
const PHYSICAL_SLIDERS: readonly {
  field: 'friction' | 'restitution' | 'rubber' | 'print'
  labelKey: string
  hintKey: string
  max: number
  step: number
  /** The module besides the physics that reads it. */
  module?: string
}[] = [
  {
    field: 'friction',
    labelKey: 'world.layerFriction',
    hintKey: 'world.layerFrictionHint',
    max: 2,
    step: 0.05,
  },
  {
    field: 'restitution',
    labelKey: 'world.layerRestitution',
    hintKey: 'world.layerRestitutionHint',
    max: 1,
    step: 0.01,
  },
  {
    field: 'rubber',
    labelKey: 'world.layerRubber',
    hintKey: 'world.layerRubberHint',
    max: 1,
    step: 0.01,
    module: 'marks',
  },
  {
    field: 'print',
    labelKey: 'world.layerPrint',
    hintKey: 'world.layerPrintHint',
    max: 1,
    step: 0.01,
    module: 'marks',
  },
]

/**
 * The paint layers of the armed terrain: which one the ground brush paints, and its pictures. AI
 * Desktop Studio's `WorldToolsGroundMaterials`, its add, remove and paint buttons gone to the
 * viewport column (paint) and its Add and Remove menus.
 */
export function WorldToolsGroundMaterials({ terrain }: { terrain: ReliefLayer }) {
  const { t } = useTranslation()
  const channel = useLandscapeStore(state => state.armedWorld?.materialChannel)
  const active = activeGround(terrain, channel)
  const options = terrain.groundMaterials.map(material => ({
    value: material.channel,
    label: t(`world.groundChannel_${material.channel}`),
  }))
  const patchActive = (patch: Partial<GroundMaterialLayer>): void => {
    if (!active) return
    writeGround(
      terrain,
      terrain.groundMaterials.map(material =>
        material.channel === active.channel ? { ...material, ...patch } : material,
      ),
    )
  }
  // The first picture of a terrain with none makes its first paint layer.
  const setAlbedo = (path: string | null): void => {
    if (!path) return
    if (active) {
      patchActive({ albedo: { assetId: path } })
      return
    }
    const first = GROUND_MATERIAL_CHANNELS[0]
    if (!first) return
    writeGround(terrain, [{ albedo: { assetId: path }, normal: null, channel: first }])
    armGround(terrain, first)
  }

  return (
    <PropertySection title={t('world.paintLayers')} scId="world.paintLayers">
      <SelectField
        label={t('world.groundMaterial')}
        hint={HINT_LEFT(t('world.groundMaterialHint'))}
        value={active?.channel ?? null}
        options={options}
        unnamedLabel={t('world.noGroundMaterial')}
        onChange={next => armGround(terrain, next)}
        scId="world.groundMaterial"
      />
      <PictureField
        label={t('world.groundAlbedo')}
        value={active?.albedo.assetId ?? null}
        hint={t('world.groundAlbedoHint')}
        onChange={setAlbedo}
        scId="world.groundAlbedo"
      />
      <PictureField
        label={t('world.groundNormal')}
        value={active?.normal?.assetId ?? null}
        hint={t('world.groundNormalHint')}
        // Unlike the albedo, it makes no layer: `patchActive` has nothing to write it on.
        blocked={active ? undefined : t('world.needAlbedo')}
        onChange={path => patchActive({ normal: path ? { assetId: path } : null })}
        scId="world.groundNormal"
      />
      {active ? <LayerInfoFields terrain={terrain} channel={active.channel} /> : null}
    </PropertySection>
  )
}

/**
 * The active paint layer's Layer Info: whether it is a mask, painted only for the grass that names
 * it; else the physical material a game reads underfoot, its hardness for the Erosion tool, the
 * least weight it needs to count as the ground, how it blends, and what its material is to the
 * bodies and the tyres — none of which a mask has, so its rows go. Each change is
 * `terrain.setLayerInfo`, one undo step.
 */
function LayerInfoFields({
  terrain,
  channel,
}: {
  terrain: ReliefLayer
  channel: GroundMaterialChannel
}) {
  const { t } = useTranslation()
  const info = useLevelStore(state =>
    state.level?.landscape?.layerInfos.find(
      one => one.terrainId === terrain.id && one.channel === channel,
    ),
  )
  const held = info ?? DEFAULT_LAYER_INFO
  // `terrainOps.ts`, `softnessOf`: read by Erosion alone, under its switch, over painted ground.
  const followed = useSculptSettings(state => state.erosionUseLayerHardness)
  const hardnessWaits = !terrain.groundWeights
    ? t('world.needGroundPaint')
    : followed
      ? undefined
      : t('world.needErosionHardness')
  // Read by the physics once the layer names a physical material: none to set without it.
  const physics = useModuleOn('physics')
  const marks = useModuleOn('marks')
  const physicalWaits = held.physicalMaterial ? undefined : t('world.needPhysicalMaterial')
  const set = (patch: Record<string, unknown>) =>
    act('terrain.setLayerInfo', { id: terrain.id, channel, ...patch })
  const mask = (
    <ToggleField
      label={t('world.layerMask')}
      hint={HINT_LEFT(t('world.layerMaskHint'))}
      value={held.mask}
      onChange={value => set({ mask: value })}
      onReset={held.mask ? () => set({ mask: DEFAULT_LAYER_INFO.mask }) : undefined}
      scId="world.layerMask"
    />
  )
  if (held.mask) return mask
  return (
    <>
      {mask}
      <TextField
        label={t('world.layerPhysicalMaterial')}
        hint={HINT_LEFT(t('world.layerPhysicalMaterialHint'))}
        value={held.physicalMaterial}
        onChange={physicalMaterial => set({ physicalMaterial })}
        onReset={held.physicalMaterial ? () => set({ physicalMaterial: '' }) : undefined}
        scId="world.layerPhysicalMaterial"
      />
      <SliderField
        label={t('world.layerHardness')}
        {...rowState(t('world.layerHardnessHint'), hardnessWaits)}
        value={held.hardness}
        min={0}
        max={1}
        step={0.01}
        onChange={hardness => set({ hardness })}
        onReset={() => set({ hardness: DEFAULT_LAYER_INFO.hardness })}
        scId="world.layerHardness"
        {...EDIT_GESTURE}
      />
      <SliderField
        label={t('world.layerMinimumWeight')}
        hint={HINT_LEFT(t('world.layerMinimumWeightHint'))}
        value={held.minimumWeight}
        min={0}
        max={1}
        step={0.01}
        onChange={minimumWeight => set({ minimumWeight })}
        onReset={() => set({ minimumWeight: DEFAULT_LAYER_INFO.minimumWeight })}
        scId="world.layerMinimumWeight"
        {...EDIT_GESTURE}
      />
      <ChoiceRow
        label={t('world.layerBlend')}
        hint={t('world.layerBlendHint')}
        value={held.blend}
        options={LAYER_BLENDS}
        prefix="world.layerBlend_"
        onChange={blend => set({ blend })}
        scId="world.layerBlend"
      />
      {physics &&
        PHYSICAL_SLIDERS.filter(({ module }) => module !== 'marks' || marks).map(
          ({ field, labelKey, hintKey, max, step }) => (
            <SliderField
              key={field}
              label={t(labelKey)}
              {...rowState(t(hintKey), physicalWaits)}
              value={held[field]}
              min={0}
              max={max}
              step={step}
              onChange={value => set({ [field]: value })}
              onReset={() => set({ [field]: DEFAULT_LAYER_INFO[field] })}
              scId={labelKey}
              {...EDIT_GESTURE}
            />
          ),
        )}
    </>
  )
}
