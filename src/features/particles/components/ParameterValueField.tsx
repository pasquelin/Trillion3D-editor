import { ColorField } from '@/components/ColorField'
import { NumberField } from '@/components/NumberField'
import { VectorField } from '@/components/VectorField'
import { EDIT_GESTURE } from '@/core/gesture'
import type { ParticleParameter } from '@/model/particleSystem'

/** What a parameter's value is, by its type. */
export type ParameterValue = number | [number, number, number] | string

/**
 * One user parameter's value as a float, vector or color field. `value` is what is held (the
 * system's default, or an actor's override — anything else of the wrong type shows the
 * parameter's own value); `onReset` is given only where a reset exists.
 */
export function ParameterValueField({
  parameter,
  value,
  label,
  hint,
  disabled,
  scId,
  onChange,
  onReset,
}: {
  parameter: ParticleParameter
  value: unknown
  label: string
  hint: Record<string, string> | undefined
  disabled: boolean
  scId: string
  onChange: (value: ParameterValue) => void
  onReset?: () => void
}) {
  if (parameter.type === 'float')
    return (
      <NumberField
        {...EDIT_GESTURE}
        label={label}
        hint={hint}
        disabled={disabled}
        value={typeof value === 'number' ? value : parameter.value}
        step={0.01}
        scId={scId}
        onChange={onChange}
        onReset={onReset}
      />
    )
  if (parameter.type === 'vector') {
    const held =
      Array.isArray(value) && value.length === 3 && value.every(n => typeof n === 'number')
        ? value
        : parameter.value
    const [x, y, z] = [Number(held[0]), Number(held[1]), Number(held[2])]
    return (
      <VectorField
        {...EDIT_GESTURE}
        label={label}
        hint={hint}
        disabled={disabled}
        value={{ x, y, z }}
        step={0.01}
        scId={scId}
        defaults={
          onReset && { x: parameter.value[0], y: parameter.value[1], z: parameter.value[2] }
        }
        onChange={next => onChange([next.x, next.y, next.z ?? z])}
      />
    )
  }
  return (
    <ColorField
      {...EDIT_GESTURE}
      label={label}
      hint={hint}
      disabled={disabled}
      value={typeof value === 'string' ? value : parameter.value}
      scId={scId}
      onChange={onChange}
      onReset={onReset}
    />
  )
}
