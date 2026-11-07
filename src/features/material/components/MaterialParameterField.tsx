import { useTranslation } from 'react-i18next'
import { ColorField } from '@/components/ColorField'
import { NumberField } from '@/components/NumberField'
import { ToggleField } from '@/components/ToggleField'
import { EDIT_GESTURE } from '@/core/gesture'
import { PictureField } from '@/features/details/PictureField'
import { HINT_LEFT } from '@/helpers/tooltip'
import type { ParameterValue } from '@/model/materialAsset'
import type { MaterialParameter } from '@/model/materialParameters'
import { colourFromLinearRgb, linearRgbOf } from '@shared/domain/color'

type MaterialParameterFieldProps = {
  parameter: MaterialParameter
  label: string
  hint: string
  onChange: (value: ParameterValue) => void
  /** An instance's override given back to the parent; absent where there is nothing to give back. */
  onReset?: () => void
}

/**
 * One parameter, drawn by its kind — a parameter's row in Details: a number, a colour, an
 * image or a switch. A vector is shown as the colour it most often is, its fourth component beside.
 */
export function MaterialParameterField({
  parameter,
  label,
  hint,
  onChange,
  onReset,
}: MaterialParameterFieldProps) {
  const { t } = useTranslation()
  const { value, type, name } = parameter
  const scId = `material.parameter.${name}`
  if (type === 'switch')
    return (
      <ToggleField
        label={label}
        value={value === true}
        hint={HINT_LEFT(hint)}
        scId={scId}
        onChange={onChange}
        onReset={onReset}
      />
    )
  if (type === 'texture')
    return (
      <PictureField
        label={label}
        hint={hint}
        value={typeof value === 'string' && value ? value : null}
        scId={scId}
        onChange={path => onChange(path ?? '')}
      />
    )
  if (type === 'color')
    return (
      <ColorField
        label={label}
        value={typeof value === 'string' ? value : '#000000'}
        hint={HINT_LEFT(hint)}
        scId={scId}
        onChange={onChange}
        onReset={onReset}
        {...EDIT_GESTURE}
      />
    )
  if (type === 'vector') {
    const vector = Array.isArray(value) ? value : [0, 0, 0, 1]
    const alpha = vector[3] ?? 1
    return (
      <>
        <ColorField
          label={label}
          value={colourFromLinearRgb(vector)}
          hint={HINT_LEFT(hint)}
          scId={scId}
          onChange={colour => onChange([...linearRgbOf(colour), alpha])}
          onReset={onReset}
          {...EDIT_GESTURE}
        />
        <NumberField
          label={t('material.vectorAlpha', { name })}
          value={alpha}
          step={0.01}
          hint={HINT_LEFT(t('material.vectorAlphaHint'))}
          scId={`${scId}.a`}
          onChange={next => onChange([vector[0] ?? 0, vector[1] ?? 0, vector[2] ?? 0, next])}
          {...EDIT_GESTURE}
        />
      </>
    )
  }
  return (
    <NumberField
      label={label}
      value={typeof value === 'number' ? value : 0}
      step={0.01}
      hint={HINT_LEFT(hint)}
      scId={scId}
      onChange={onChange}
      onReset={onReset}
      {...EDIT_GESTURE}
    />
  )
}
