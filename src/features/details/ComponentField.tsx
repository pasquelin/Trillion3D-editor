import { NumberField } from '@/components/NumberField'
import { TextField } from '@/components/TextField'
import { ToggleField } from '@/components/ToggleField'
import { VectorField } from '@/components/VectorField'
import type { JsonValue } from '@/model/level'
import { isVector3 } from '@shared/domain/propertySpec'
import type { NumericBounds } from '@shared/numeric'
import { EDIT_GESTURE } from '@/core/gesture'
import { tipOf } from '@/components/fieldDisabled'

type ComponentFieldProps = {
  /** What the row SHOWS: the component's value, else what the type or the script declares. */
  value: JsonValue
  /** Already translated — a script's own setting is named by its author. */
  label: string
  /** What the field does, in one sentence. */
  hint: string
  onChange: (value: JsonValue) => void
  scId: string
  /** Puts the field back to its declared default. Absent while it already stands there. */
  onReset?: () => void
  /** What the type or the script declares: a vector resets through it, axis by axis. */
  fallback?: JsonValue
  /** What the runtime honours, for a number; a script's settings declare none. */
  bounds?: NumericBounds
  /** What to do first, where the field waits on something: greyed, taking no change. */
  blocked?: string
}

/**
 * One field of one component — the studio's `ComponentField`, drawn by the type of the value
 * since the editor's components carry no descriptor: a switch, a number, three numbers, a word.
 * Anything else falls back to raw JSON rather than vanishing.
 */
export function ComponentField({
  value,
  label,
  hint,
  onChange,
  scId,
  onReset,
  fallback,
  bounds,
  blocked,
}: ComponentFieldProps) {
  const tip = tipOf(hint, blocked)
  const disabled = blocked !== undefined
  if (typeof value === 'boolean')
    return (
      <ToggleField
        label={label}
        value={value}
        hint={tip}
        scId={scId}
        disabled={disabled}
        onReset={onReset}
        onChange={onChange}
      />
    )
  if (typeof value === 'number')
    return (
      <NumberField
        {...EDIT_GESTURE}
        {...bounds}
        label={label}
        value={value}
        hint={tip}
        scId={scId}
        disabled={disabled}
        onReset={onReset}
        onChange={onChange}
      />
    )
  if (isVector3(value)) {
    const [x, y, z] = value
    return (
      <VectorField
        {...EDIT_GESTURE}
        label={label}
        value={{ x, y, z }}
        hint={tip}
        scId={scId}
        disabled={disabled}
        defaults={
          isVector3(fallback) ? { x: fallback[0], y: fallback[1], z: fallback[2] } : undefined
        }
        onChange={next => onChange([next.x, next.y, next.z ?? z])}
      />
    )
  }
  if (typeof value === 'string')
    return (
      <TextField
        {...EDIT_GESTURE}
        label={label}
        value={value}
        hint={tip}
        scId={scId}
        disabled={disabled}
        onReset={onReset}
        onChange={onChange}
      />
    )
  return (
    <TextField
      {...EDIT_GESTURE}
      label={label}
      value={JSON.stringify(value)}
      hint={tip}
      scId={scId}
      disabled={disabled}
      onReset={onReset}
      onChange={text => onChange(parsedOr(text, value))}
    />
  )
}

/**
 * The reset of a component value: back to what its type or its script declares, inert while it
 * stands there. Compared as JSON, a vector being a new array on every read.
 */
export function propReset(
  value: JsonValue,
  fallback: JsonValue | undefined,
  apply: (value: JsonValue) => void,
): (() => void) | undefined {
  if (fallback === undefined || JSON.stringify(value) === JSON.stringify(fallback)) return undefined
  return () => apply(fallback)
}

function parsedOr(text: string, fallback: JsonValue): JsonValue {
  try {
    const parsed: JsonValue = JSON.parse(text)
    return parsed
  } catch {
    // Half-typed JSON: the prop keeps its value until the text parses.
    return fallback
  }
}
