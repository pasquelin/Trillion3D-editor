/**
 * What a field of a descriptor IS, so a panel is derived from the descriptor rather than written
 * per shape — the studio's `propertySpec`, with the editor's vectors as `[x, y, z]` tuples.
 */

export type PropertySpec =
  | { control: 'number'; min?: number; max?: number; step: number }
  /** A value with both ends: how far along its range it sits is what the user is judging. */
  | { control: 'slider'; min: number; max: number; step: number }
  | { control: 'color' }
  | { control: 'vector3'; step: number }
  /** One of a closed list; `labelPrefix` completed by the value names each row. */
  | { control: 'choice'; options: readonly string[]; labelPrefix: string }

type Vector3Value = [number, number, number]

export type FieldValue = number | string | boolean | Vector3Value

export type PropertyField = {
  name: string
  value: FieldValue
  /** Absent for a field no table describes — it still renders, bare. */
  spec?: PropertySpec
  /** What a fresh descriptor holds: what the reset puts the field back to. */
  fallback?: FieldValue
  /**
   * The field may hold nothing (a mass left to the engine): `unset` says it holds nothing now, its
   * `value` then only where a scrub starts, and its reset takes the value away instead of writing one.
   */
  optional?: boolean
  unset?: boolean
  /** Several descriptors edited together, which disagree here: « Multiple Values ». */
  mixed?: boolean
  /** The key its label and hint are read under, where its state changes them: its name otherwise. */
  words?: string
  /**
   * The key of the sentence saying what to turn on first, where the field waits on another option:
   * greyed and taking no change, its tooltip opening on that sentence.
   */
  blocked?: string
  /**
   * A number dragged is written once, as the drag ends, never at each step (`useWriteOnRelease`):
   * one whose write costs — a project file rewritten —, one undo step per drag wherever it lands.
   */
  onRelease?: boolean
}

export function isVector3(value: unknown): value is Vector3Value {
  return Array.isArray(value) && value.length === 3 && value.every(n => typeof n === 'number')
}
