import { NumberField } from '@/components/NumberField'
import { JsonField } from '@/components/JsonField'
import { TextField } from '@/components/TextField'
import { ToggleField } from '@/components/ToggleField'
import { VectorField } from '@/components/VectorField'
import type { JsonValue } from '@/model/level'
import { isVector3 } from '@shared/domain/propertySpec'
import type { NumericBounds } from '@shared/numeric'
import { EDIT_GESTURE } from '@/core/gesture'
import { rowState } from '@/components/fieldDisabled'
import { sameValues } from '@/helpers/objects'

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
  // What every control takes alike: its words, its grey and its place; all but the vector, which
  // writes its three axes as one and resets them one by one, take the change and the reset given.
  const row = { label, ...rowState(hint, blocked), scId }
  const edited = { ...row, onReset, onChange }
  if (typeof value === 'boolean') return <ToggleField {...edited} value={value} />
  if (typeof value === 'number')
    return <NumberField {...EDIT_GESTURE} {...bounds} {...edited} value={value} />
  if (isVector3(value)) {
    const [x, y, z] = value
    return (
      <VectorField
        {...EDIT_GESTURE}
        {...row}
        value={{ x, y, z }}
        defaults={
          isVector3(fallback) ? { x: fallback[0], y: fallback[1], z: fallback[2] } : undefined
        }
        onChange={next => onChange([next.x, next.y, next.z ?? z])}
      />
    )
  }
  if (typeof value === 'string') return <TextField {...EDIT_GESTURE} {...edited} value={value} />
  return <JsonField {...edited} value={value} />
}

/**
 * The reset of a component value: back to what its type or its script declares, inert while it
 * stands there. Compared by value, a vector being a new array on every read.
 */
export function propReset(
  value: JsonValue,
  fallback: JsonValue | undefined,
  apply: (value: JsonValue) => void,
): (() => void) | undefined {
  if (fallback === undefined || sameValues(value, fallback)) return undefined
  return () => apply(fallback)
}
