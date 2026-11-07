import { z } from 'zod'
import { cachedOn } from '@/engines/core/cachedOn'

/**
 * A key of a float curve over 0..1, linear to the next: a particle rate over its loop, a foliage
 * scale over its age or its density falloff. A leaf, so both models read it without an import
 * cycle through the level.
 */
export const CurvePoint = z.object({ t: z.number().min(0).max(1), value: z.number().min(0) })
export type CurvePoint = z.infer<typeof CurvePoint>

/** The keys by `t`: the array itself when in order, as an editor keeps them, else a copy, once. */
const ordered = new WeakMap<readonly CurvePoint[], readonly CurvePoint[]>()

function inOrder(points: readonly CurvePoint[]): readonly CurvePoint[] {
  let sorted = true
  for (let at = 1; at < points.length && sorted; at++)
    sorted = (points[at - 1]?.t ?? 0) <= (points[at]?.t ?? 0)
  if (sorted) return points
  return cachedOn(ordered, points, () => [...points].sort((a, b) => a.t - b.t))
}

/** The curve's value at `t` (0 to 1), linear between its points, held past its ends; 1 with none. */
export function curveAt(points: readonly CurvePoint[], t: number): number {
  const sorted = inOrder(points)
  const first = sorted[0]
  const last = sorted[sorted.length - 1]
  if (!first || !last) return 1
  if (t <= first.t) return first.value
  if (t >= last.t) return last.value
  for (let at = 1; at < sorted.length; at++) {
    const right = sorted[at]
    const left = sorted[at - 1]
    if (!right || !left || t > right.t) continue
    const span = right.t - left.t
    return span <= 0 ? right.value : left.value + ((t - left.t) / span) * (right.value - left.value)
  }
  return last.value
}
