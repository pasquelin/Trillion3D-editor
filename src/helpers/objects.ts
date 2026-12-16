/**
 * Whether two values hold the same thing, nested objects included, in any order of their fields —
 * AI Desktop Studio's `helpers/objects.ts` `sameValues`. A field set to `undefined` is no field,
 * and `-0` is `0`.
 *
 * An edit compares by identity, which is not what a comparison against something read back from
 * disk needs: a value reloaded from a file never matches the one in memory field by field.
 */
export function sameValues(left: unknown, right: unknown): boolean {
  if (left === right || Object.is(left, right)) return true
  if (typeof left !== 'object' || typeof right !== 'object' || !left || !right) return false

  if (Array.isArray(left) !== Array.isArray(right)) return false
  // Walked in place rather than read as entries: this runs on every pointer move and every
  // multi-selection render, and the entries, their map and their closures were all garbage.
  if (Array.isArray(left)) {
    const other = right as unknown[]
    if (left.length !== other.length) return false
    for (let at = 0; at < left.length; at += 1)
      if (at in left !== at in other || !sameValues(left[at], other[at])) return false
    return true
  }
  const ours = left as Record<string, unknown>
  const theirs = right as Record<string, unknown>
  let held = 0
  for (const name of Object.keys(ours)) {
    if (ours[name] === undefined) continue
    held += 1
    if (!Object.hasOwn(theirs, name) || !sameValues(ours[name], theirs[name])) return false
  }
  for (const name of Object.keys(theirs)) if (theirs[name] !== undefined) held -= 1
  return held === 0
}

/** The fields of `given` set to something that `reads` does not name: a call's stray settings. */
export const strayFields = (given: object, reads: readonly string[]): string[] =>
  Object.entries(given)
    .filter(([key, value]) => value !== undefined && !reads.includes(key))
    .map(([key]) => key)
