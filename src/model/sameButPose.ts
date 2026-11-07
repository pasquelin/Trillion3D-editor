import type { Actor } from './level'

/**
 * Whether `other` is `one` with at most its pose changed, and the fields `aside`: what a view that
 * draws none of them keeps its answer on, a gizmo drag being one edit a frame (the Outliner's
 * rows, the Details sections under Transform).
 */
export function sameButPose(
  one: Actor,
  other: Actor | undefined,
  aside: readonly string[] = [],
): boolean {
  if (one === other) return true
  if (!other) return false
  // Read key by key, nothing allocated: the Details panel asks it of every selected actor at each
  // gizmo step.
  const ours: Record<string, unknown> = one
  const theirs: Record<string, unknown> = other
  let size = 0
  for (const key in theirs) if (Object.hasOwn(theirs, key)) size++
  let count = 0
  for (const key in ours) {
    if (!Object.hasOwn(ours, key)) continue
    count++
    if (key === 'transform' || aside.includes(key)) continue
    if ((Object.hasOwn(theirs, key) ? theirs[key] : undefined) !== ours[key]) return false
  }
  return count === size
}

/** `sameButPose` of two lists, item by item: what a view that keeps a list of actors asks. */
export function samePosesAside(
  kept: readonly Actor[],
  next: readonly Actor[],
  aside: readonly string[] = [],
): boolean {
  if (kept === next) return true
  return kept.length === next.length && kept.every((one, at) => sameButPose(one, next[at], aside))
}
