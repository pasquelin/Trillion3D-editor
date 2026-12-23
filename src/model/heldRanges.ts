/** The bounds the engine holds a number to: a side it does not hold is absent. */
export type HeldRange = { min?: number; max?: number }

/** Past any bound of the engine: a value handed out unheld comes back as it went in. */
const FAR = 1e9

/**
 * The range of each number of `defaults`, read off the engine's own `resolve`: what it makes of a
 * value far too low and of one far too high. Its schema publishes none for an object placed in the
 * scene (`docs/fr/ecarts-moteur.md`), and a list copied here would drift from it.
 */
export function heldRanges<F extends string>(
  defaults: Readonly<Record<F, number>>,
  resolve: (given: Record<F, number>) => Readonly<Record<F, number>>,
): Record<F, HeldRange> {
  const names = Object.keys(defaults) as F[] // `defaults`' own keys
  // as: every name of `names` is written, which `fromEntries` widens to `string`
  const all = <V>(of: (name: F) => V) =>
    Object.fromEntries(names.map(name => [name, of(name)])) as Record<F, V>
  const low = resolve(all(() => -FAR))
  const high = resolve(all(() => FAR))
  return all(name => ({
    ...(low[name] === -FAR ? {} : { min: low[name] }),
    ...(high[name] === FAR ? {} : { max: high[name] }),
  }))
}
