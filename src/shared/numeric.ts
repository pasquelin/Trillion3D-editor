/** Bounds and step, shared by every numeric control of the studio. */
export function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value))
}

/** The point `by` of the way from `from` to `to`: `from` at 0, `to` at 1. */
export function lerp(from: number, to: number, by: number): number {
  return from + (to - from) * by
}

/**
 * A `width` × `height` grid read bilinearly at (x, y), in cells, through `read(column, row)`. Only
 * the four cells are clamped to the grid: past its last column and row the edge holds.
 */
export function bilinearAt(
  read: (column: number, row: number) => number,
  width: number,
  height: number,
  x: number,
  y: number,
): number {
  const lastX = width - 1
  const lastY = height - 1
  const x0 = clamp(Math.floor(x), 0, lastX)
  const y0 = clamp(Math.floor(y), 0, lastY)
  const x1 = Math.min(x0 + 1, lastX)
  const y1 = Math.min(y0 + 1, lastY)
  return lerp(
    lerp(read(x0, y0), read(x1, y0), x - x0),
    lerp(read(x0, y1), read(x1, y1), x - x0),
    y - y0,
  )
}

/**
 * `clamp` where the floor wins: bounds that cross answer `low`, never a `high` below it. A span
 * narrower than its content produces exactly that — a surface wider than its window, a fade longer
 * than its clip — and `clamp` would answer the negative bound, putting the thing out of reach.
 */
export function clampAtLeast(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(high, value))
}

/**
 * Rounds to the nearest step. `toPrecision` on the way out because binary floats leave a tail:
 * without it a roughness dragged past 0.3 reads 0.30000000000000004 in the field.
 */
export function snap(value: number, step: number): number {
  if (!(step > 0)) return value
  return Number((Math.round(value / step) * step).toPrecision(12))
}

/**
 * Where a value stands in its span, as a percentage. A span of nothing answers 0 rather than
 * `NaN`, which a rail would take as `width: NaN%` — an invalid declaration, dropped in silence.
 */
export function percentIn(value: number, min: number, max: number): number {
  return max > min ? ((value - min) / (max - min)) * 100 : 0
}

export type NumericBounds = {
  min?: number
  max?: number
  step?: number
}

/** A value made acceptable: snapped to the step first, then held inside the bounds. */
export function bound(value: number, { min, max, step }: NumericBounds): number {
  const snapped = step === undefined ? value : snap(value, step)
  return clamp(snapped, min ?? -Infinity, max ?? Infinity)
}

/**
 * Whether a value is already acceptable. The other half of `bound`, for the three doors that
 * REFUSE rather than clamp — a generation's parameters, an action's input, a field of a panel.
 *
 * The step is deliberately not checked: a slider offers one, and every value between two notches
 * is still a value the same control accepts once typed.
 */
export function withinBounds(value: number, { min, max }: NumericBounds): boolean {
  return (min === undefined || value >= min) && (max === undefined || value <= max)
}
