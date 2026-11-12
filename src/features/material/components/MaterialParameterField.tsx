import { useTranslation } from 'react-i18next'
import { ColorField } from '@/components/ColorField'
import { NumberField } from '@/components/NumberField'
import { ToggleField } from '@/components/ToggleField'
import { EDIT_GESTURE } from '@/core/gesture'
import { PictureField } from '@/features/details/PictureField'
import { HINT_LEFT } from '@/helpers/tooltip'
import type { ParameterValue } from '@/model/materialAsset'
import { colourVector, vectorOf, type MaterialParameter } from '@/model/materialParameters'
import { colourFromLinearRgb } from '@shared/domain/color'

type MaterialParameterFieldProps = {
  parameter: MaterialParameter
  label: string
  hint: string
  onChange: (value: ParameterValue) => void
  /** An instance's override given back to the parent; absent where there is nothing to give back. */
  onReset?: () => void
}

/** The names of a two-number vector's components. */
const AXES = ['x', 'y']

/**
 * One parameter, drawn by its kind — a parameter's row in Details: a number, a colour, an
 * image or a switch. A vector of four numbers is the colour it most often is, its alpha beside; one
 * of three a colour; one of two a pair of number rows.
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
    // Written at the parameter's own length: the program is made on it, and a write of another
    // is refused. Four numbers are a colour and its alpha, three a colour, two a pair of numbers.
    const vector = vectorOf(value)
    /** One number of the vector as a row: the others are kept as they are. */
    const numberRow = (key: string, rowLabel: string, rowHint: string, at: number) => (
      <NumberField
        key={key}
        label={rowLabel}
        value={vector.at(at) ?? 0}
        step={0.01}
        hint={HINT_LEFT(rowHint)}
        scId={`${scId}.${key}`}
        onChange={next => onChange(vector.map((one, i) => (i === at ? next : one)))}
        onReset={onReset}
        {...EDIT_GESTURE}
      />
    )
    if (vector.length < 3)
      return (
        <>
          {AXES.slice(0, vector.length).map((axis, at) =>
            numberRow(axis, t('material.vectorAxis', { name: label, axis }), hint, at),
          )}
        </>
      )
    const alphaLabel = t('material.vectorAlpha', { name: label })
    return (
      <>
        <ColorField
          label={label}
          value={colourFromLinearRgb(vector)}
          hint={HINT_LEFT(hint)}
          scId={scId}
          onChange={colour => onChange(colourVector(colour, vector))}
          onReset={onReset}
          {...EDIT_GESTURE}
        />
        {vector.length === 4 && numberRow('a', alphaLabel, t('material.vectorAlphaHint'), 3)}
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
