import { mdiEyedropperVariant } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { NumberField } from '@/components/NumberField'
import { ToggleField } from '@/components/ToggleField'
import { ToolButton } from '@/components/ToolButton'
import { HINT_LEFT, TIP_LEFT } from '@/helpers/tooltip'
import { FALLOFF_SHAPES } from './brushFalloff'
import type { BrushTool } from './landscapeStore'
import {
  DETAIL_SLIDERS,
  SCULPT_SLIDERS,
  setToolSettings,
  TERRACE_SLIDERS,
  WEIGHT_TARGET_SLIDERS,
  type SculptSlider,
} from './sculptFields'
import { SculptSelect, SculptSliders, SculptToggle } from './SculptRows'
import {
  DEFAULT_SCULPT_SETTINGS,
  EROSION_NOISE,
  ErosionNoiseMode,
  FlattenMode,
  GroundMode,
  NoiseMode,
  RainMode,
  useSculptSettings,
} from './sculptSettings'
import { WorldToolsBrushKind } from './WorldToolsBrushKind'
import { useArmed } from './worldLayers'
import { RegionFields } from './WorldToolsRegion'

/**
 * The settings of the lit sculpt tool that AI Desktop Studio's three sliders do not hold: what the
 * tool does (« Réglages de l'outil ») apart from the brush's shape (« Pinceau »). Every change is
 * `terrain.setToolSettings`.
 */

/** The lit tool's own settings, under the Intensity slider. */
export function SculptToolFields({ tool }: { tool: BrushTool }) {
  const sliders = SCULPT_SLIDERS[tool] ?? []
  if (tool === 'flatten') return <FlattenFields />
  if (tool === 'region') return <RegionFields />
  if (tool === 'smooth') return <SmoothFields />
  return (
    <>
      {tool === 'noise' ? (
        <SculptSelect
          setting="noiseMode"
          options={NoiseMode.options}
          wordOf={mode => `world.raiseMode_${mode}`}
        />
      ) : null}
      {tool === 'erosion' ? (
        <SculptSelect
          setting="erosionNoiseMode"
          options={ErosionNoiseMode.options}
          wordOf={mode => `world.raiseMode_${EROSION_NOISE[mode]}`}
        />
      ) : null}
      {tool === 'hydro' ? (
        <SculptSelect
          setting="hydroRainMode"
          options={RainMode.options}
          wordOf={mode => `world.rainMode_${mode}`}
        />
      ) : null}
      <SculptSliders sliders={sliders} />
      {tool === 'erosion' ? <ErosionHardness /> : null}
      {tool === 'hydro' ? <DetailFields on="hydroDetail" scale={DETAIL_SLIDERS.hydro} /> : null}
    </>
  )
}

/** `terrainOps.ts`, `softnessOf`: the hardness is a layer's, read only where paint says which. */
function ErosionHardness() {
  const { t } = useTranslation()
  const { terrain } = useArmed()
  return (
    <SculptToggle
      setting="erosionUseLayerHardness"
      waits={terrain?.groundWeights ? undefined : t('world.needGroundPaint')}
    />
  )
}

/** Detail smooth: its switch, and how much detail it takes out while on. */
function DetailFields({
  on,
  scale,
}: {
  on: 'smoothDetail' | 'hydroDetail'
  scale: readonly SculptSlider[]
}) {
  const { t } = useTranslation()
  const value = useSculptSettings(state => state[on])
  return (
    <>
      <ToggleField
        label={t('world.detailSmooth')}
        hint={HINT_LEFT(t('world.detailSmoothHint'))}
        value={value}
        onChange={next => setToolSettings({ [on]: next })}
        onReset={() => setToolSettings({ [on]: DEFAULT_SCULPT_SETTINGS[on] })}
        scId="world.detailSmooth"
      />
      {value ? <SculptSliders sliders={scale} /> : null}
    </>
  )
}

/** Smooth's filter: the studio's mean over a kernel, or a detail-preserving low-pass. */
function SmoothFields() {
  const detail = useSculptSettings(state => state.smoothDetail)
  return (
    <>
      <DetailFields on="smoothDetail" scale={DETAIL_SLIDERS.smooth} />
      {detail ? null : <SculptSliders sliders={SCULPT_SLIDERS.smooth ?? []} />}
    </>
  )
}

/** Flatten's mode, its target, and the steps of its two terrace modes. */
function FlattenFields() {
  const { t } = useTranslation()
  const settings = useSculptSettings()
  const eyedropper = settings.eyedropper
  const stepped = settings.flattenMode === 'interval' || settings.flattenMode === 'terrace'
  return (
    <>
      <SculptSelect
        setting="flattenMode"
        options={FlattenMode.options}
        wordOf={mode => `world.flattenMode_${mode}`}
      />
      <SculptToggle setting="flattenUseTarget" />
      {settings.flattenUseTarget ? (
        <>
          <NumberField
            label={t('world.flattenTarget')}
            hint={HINT_LEFT(t('world.flattenTargetHint'))}
            value={settings.flattenTarget}
            step={0.1}
            onChange={flattenTarget => setToolSettings({ flattenTarget })}
            onReset={() =>
              setToolSettings({ flattenTarget: DEFAULT_SCULPT_SETTINGS.flattenTarget })
            }
            scId="world.flattenTarget"
            actions={
              <ToolButton
                icon={mdiEyedropperVariant}
                label={t('world.flattenEyedropper')}
                description={t('world.flattenEyedropperHint')}
                tooltip={TIP_LEFT}
                variant="header"
                active={eyedropper}
                onClick={() => useSculptSettings.setState({ eyedropper: !eyedropper })}
              />
            }
          />
          <SculptToggle setting="flattenShowPreview" />
        </>
      ) : (
        <>
          <SculptToggle setting="flattenPickPerDab" />
          {stepped ? null : <SculptToggle setting="flattenSlope" />}
        </>
      )}
      {stepped ? (
        <SculptSliders
          sliders={
            settings.flattenMode === 'terrace' ? TERRACE_SLIDERS : TERRACE_SLIDERS.slice(0, 1)
          }
        />
      ) : null}
    </>
  )
}

/** The brush's type and falloff profile, and Sculpt's clay brush. */
export function BrushShapeFields({ tool }: { tool: BrushTool }) {
  const kind = useSculptSettings(state => state.brushKind)
  return (
    <>
      <WorldToolsBrushKind />
      <SculptToggle setting="applyWithoutMoving" />
      {/* The alpha and component brushes have no falloff, so no profile either. */}
      {kind === 'circle' || kind === 'pattern' ? (
        <SculptSelect
          setting="falloffShape"
          options={FALLOFF_SHAPES}
          wordOf={value => `world.falloffShape_${value}`}
        />
      ) : null}
      {tool === 'raise' && kind !== 'component' ? <SculptToggle setting="clay" /> : null}
    </>
  )
}

/**
 * Peindre le sol's own settings: what it does to the active paint layer (paint, smooth, flatten or
 * noise, with that layer for target), and the target value for painting.
 */
export function GroundPaintFields() {
  const mode = useSculptSettings(state => state.groundMode)
  const targeted = useSculptSettings(state => state.weightTargetUse)
  return (
    <>
      <SculptSelect
        setting="groundMode"
        options={GroundMode.options}
        wordOf={value => `world.groundMode_${value}`}
      />
      {mode === 'paint' ? (
        <>
          <SculptToggle setting="weightTargetUse" />
          {targeted ? <SculptSliders sliders={WEIGHT_TARGET_SLIDERS} /> : null}
        </>
      ) : null}
      {mode === 'smooth' ? <SculptSliders sliders={SCULPT_SLIDERS.smooth ?? []} /> : null}
      {mode === 'noise' ? <SculptToolFields tool="noise" /> : null}
    </>
  )
}
