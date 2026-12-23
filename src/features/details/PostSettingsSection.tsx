import { useTranslation } from 'react-i18next'
import { PropertySection } from '@/components/PropertySection'
import { SliderField } from '@/components/SliderField'
import { act } from '@/core/actions/registry'
import { EDIT_GESTURE } from '@/core/gesture'
import { HINT_LEFT } from '@/helpers/tooltip'
import { useSettingInForce } from '@/features/settings/gates/useSettingInForce'
import { useEngineSchema } from '@/hooks/useEngineSchema'
import { useModuleOn } from '@/engine/openProjectModules'
import { moduleOfPost } from '@/model/kindModules'
import { ToneMapping, type JsonValue, type PostSettings } from '@/model/level'
import { useLevelStore } from '@/stores/level'
import { ChoiceRow, NumberRow, ToggleRow } from '@/components/rows'
import { BloomRows } from './BloomRows'
import { LensRows } from './LensRows'
import { MotionBlurRows } from './MotionBlurRows'

const DEFAULT_CURVE: NonNullable<PostSettings['toneMapping']> = 'filmic'

/** What each field is where the level sets nothing: the engine's own (`environment.ts`),
 *  also the values a row's reset puts back. */
const DEFAULTS = {
  exposure: 1,
  vignette: 0.4,
  sharpness: 0,
  focusDistance: 10,
  aperture: 4,
} as const

/** No bloom, motion blur or depth of field: one object, their rows being memoised over it. */
const NO_OPTIONS: Record<string, JsonValue> = {}

const numberOf = (
  options: Record<string, JsonValue> | undefined,
  key: string,
  fallback: number,
) => {
  const value = options?.[key]
  return typeof value === 'number' ? value : fallback
}

/**
 * The scene's picture, in the scene's Details: the level's `settings.post` as AI Desktop Studio's
 * post-processing section lays it out, one section per effect with its parameters. Each change is
 * `level.updateSettings`, one undo step per gesture. The post-process materials are the next
 * section (`PostMaterialsSection`). The bloom, the motion blur and the depth of field are the effects module's
 * (`moduleOfPost`): not shown while the project switches it off, what the scene holds of them kept.
 */
export function PostSettingsSection() {
  const { t } = useTranslation()
  const post = useLevelStore(state => state.level?.settings.post)
  const current: PostSettings = post ?? {}
  const write = (patch: Partial<PostSettings>) =>
    act('level.updateSettings', { post: { ...current, ...patch } }, 'ui')
  // A number of the depth of field's options: read with its default, written beside the others.
  const num = (key: string, fallback: number) => ({
    value: numberOf(current.depthOfField, key, fallback),
    fallback,
    onChange: (value: number) => write({ depthOfField: { ...current.depthOfField, [key]: value } }),
  })

  const auto = current.exposure === undefined || current.exposure === 'auto'
  const lensOn = current.depthOfField !== undefined
  const lens = current.depthOfField ?? NO_OPTIONS
  const writeLens = (values: Record<string, unknown>) =>
    // `as`: the scene's own JSON, one value of it changed by a row of the engine's schema.
    write({ depthOfField: values as Record<string, JsonValue> })
  const sharpness = current.sharpness ?? DEFAULTS.sharpness
  // One reader of the quality drawn for every effect's rows.
  const inForce = useSettingInForce(useEngineSchema())
  const blooms = useModuleOn(moduleOfPost('bloom'))
  const blurs = useModuleOn(moduleOfPost('motionBlur'))
  const focuses = useModuleOn(moduleOfPost('depthOfField'))

  return (
    <>
      <PropertySection title={t('details.post.grading')} scId="world.post.grading">
        <ToggleRow
          label={t('details.post.exposureAuto')}
          value={auto}
          hint={t('details.post.exposureAutoHint')}
          scId="world.post.exposureAuto"
          onChange={on => write({ exposure: on ? 'auto' : DEFAULTS.exposure })}
        />
        <NumberRow
          label={t('details.post.exposure')}
          value={typeof current.exposure === 'number' ? current.exposure : DEFAULTS.exposure}
          min={0.01}
          step={0.05}
          fallback={DEFAULTS.exposure}
          hint={t('details.post.exposureHint')}
          blocked={auto ? t('details.post.needs.exposureFixed') : undefined}
          scId="world.post.exposure"
          onChange={exposure => write({ exposure })}
        />
        <ChoiceRow
          label={t('details.post.toneMapping')}
          value={current.toneMapping ?? DEFAULT_CURVE}
          options={ToneMapping.options}
          prefix="details.post.toneMappings."
          hint={t('details.post.toneMappingHint')}
          scId="world.post.toneMapping"
          onChange={toneMapping => write({ toneMapping })}
        />
      </PropertySection>
      <PropertySection
        title={t('details.post.vignette')}
        description={t('details.post.vignetteHint')}
        scId="world.post.vignetteSection"
      >
        <NumberRow
          label={t('details.post.vignette')}
          value={current.vignette ?? DEFAULTS.vignette}
          min={0}
          step={0.05}
          fallback={DEFAULTS.vignette}
          hint={t('details.post.vignetteRowHint')}
          scId="world.post.vignette"
          onChange={vignette => write({ vignette })}
        />
      </PropertySection>
      <PropertySection
        title={t('details.post.sharpen')}
        description={t('details.post.sharpenHint')}
        scId="world.post.sharpenSection"
      >
        <SliderField
          {...EDIT_GESTURE}
          label={t('details.post.amount')}
          value={sharpness}
          min={0}
          max={10}
          step={0.1}
          hint={HINT_LEFT(t('details.post.amountHint'))}
          scId="world.post.sharpness"
          onReset={
            sharpness === DEFAULTS.sharpness
              ? undefined
              : () => write({ sharpness: DEFAULTS.sharpness })
          }
          onChange={value => write({ sharpness: value })}
        />
      </PropertySection>
      {blooms && (
        <PropertySection
          title={t('details.post.bloom')}
          description={t('details.post.bloomHint')}
          scId="world.post.bloomSection"
        >
          <BloomRows
            inForce={inForce}
            values={current.bloom ?? NO_OPTIONS}
            // `as`: the scene's own JSON, one value of it changed by a row of the engine's schema.
            onChange={values => write({ bloom: values as Record<string, JsonValue> })}
            kernel={current.bloomKernel}
            onKernel={path => write({ bloomKernel: path ?? undefined })}
          />
        </PropertySection>
      )}
      {blurs && (
        <PropertySection
          title={t('details.post.motionBlur')}
          description={t('details.post.motionBlurHint')}
          scId="world.post.motionBlurSection"
        >
          <MotionBlurRows
            inForce={inForce}
            values={current.motionBlur ?? NO_OPTIONS}
            // `as`: the scene's own JSON, one value of it changed by a row of the engine's schema.
            onChange={values => write({ motionBlur: values as Record<string, JsonValue> })}
          />
        </PropertySection>
      )}
      {focuses && (
        <PropertySection
          title={t('details.post.depthOfField')}
          description={t('details.post.depthOfFieldHint')}
          scId="world.post.depthOfFieldSection"
        >
          <ToggleRow
            label={t('details.post.enabled')}
            value={lensOn}
            hint={t('details.post.enabledHint')}
            scId="world.post.depthOfField"
            onChange={on =>
              write({
                depthOfField: on
                  ? { focusDistance: DEFAULTS.focusDistance, aperture: DEFAULTS.aperture }
                  : undefined,
              })
            }
          />
          {lensOn && (
            <>
              <NumberRow
                label={t('details.post.focusDistance')}
                {...num('focusDistance', DEFAULTS.focusDistance)}
                min={0.01}
                step={0.5}
                hint={t('details.post.focusDistanceHint')}
                scId="world.post.dofFocus"
              />
              <NumberRow
                label={t('details.post.aperture')}
                {...num('aperture', DEFAULTS.aperture)}
                min={1}
                max={32}
                step={0.1}
                hint={t('details.post.apertureHint')}
                scId="world.post.dofAperture"
              />
              <LensRows values={lens} onChange={writeLens} />
            </>
          )}
        </PropertySection>
      )}
    </>
  )
}
