import { useTranslation } from 'react-i18next'
import {
  ADJUSTMENT_FIELDS,
  NEUTRAL_ADJUSTMENTS,
  type AdjustmentStack,
} from '@shared/domain/adjustments'
import { SliderField } from '@/components/SliderField'
import { act } from '@/core/actions/registry'
import { EDIT_GESTURE } from '@/core/gesture'
import { resetTo } from '@/helpers/resetTo'
import { HINT_LEFT } from '@/helpers/tooltip'

/**
 * Every adjustment, rendered from `ADJUSTMENT_FIELDS` rather than written out: a grading step added
 * to the stack has a slider here without anyone remembering to draw one.
 */
export function SkyboxDetailsAdjustments({
  path,
  adjustments,
}: {
  path: string
  adjustments: AdjustmentStack
}) {
  const { t } = useTranslation()
  const onChange = (key: keyof AdjustmentStack, value: number): void =>
    act('skybox.setAdjustment', { path, key, value }, 'ui')

  return (
    <>
      {ADJUSTMENT_FIELDS.map(field => (
        <SliderField
          key={field.key}
          label={t(field.labelKey)}
          hint={HINT_LEFT(t(field.hintKey))}
          // The dial's own key, not its label: the six read differently in each language.
          scId={`skybox.${field.key}`}
          value={adjustments[field.key]}
          min={field.min}
          max={field.max}
          step={field.step}
          onChange={value => onChange(field.key, value)}
          // Neutral is what a grading step does nothing at: the one value a reset can mean here.
          onReset={resetTo(adjustments[field.key], NEUTRAL_ADJUSTMENTS[field.key], value =>
            onChange(field.key, value),
          )}
          {...EDIT_GESTURE}
        />
      ))}
    </>
  )
}
