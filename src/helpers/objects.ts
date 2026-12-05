/**
 * Whether two values hold the same thing, nested objects included, in any order of their fields —
 * AI Desktop Studio's `helpers/objects.ts` `sameValues`. Read as JSON would write them: a field
 * set to `undefined` is no field, and `-0` is `0`.
 *
 * An edit compares by identity, which is not what a comparison against something read back from
 * disk needs: a value reloaded from a file never matches the one in memory field by field.
 */
export function sameValues(left: unknown, right: unknown): boolean {
  if (left === right || Object.is(left, right)) return true
  if (typeof left !== 'object' || typeof right !== 'object' || !left || !right) return false

  const list = Array.isArray(left)
  if (list !== Array.isArray(right)) return false

  // Read as entries rather than indexed by name: `object` carries no index signature, so the
  // two lookups needed a cast each, and the pair says the same thing without one.
  const fields = (value: object) =>
    list ? Object.entries(value) : Object.entries(value).filter(([, held]) => held !== undefined)
  const theirs = new Map(fields(right))
  const ours = fields(left)
  if (ours.length !== theirs.size) return false

  return ours.every(([name, value]) => theirs.has(name) && sameValues(value, theirs.get(name)))
}

/** The fields of `given` set to something that `reads` does not name: a call's stray settings. */
export const strayFields = (given: object, reads: readonly string[]): string[] =>
  Object.entries(given)
    .filter(([key, value]) => value !== undefined && !reads.includes(key))
    .map(([key]) => key)
