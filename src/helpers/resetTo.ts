/**
 * The handler a `ResetButton` takes, or `undefined` where the value already stands at its default
 * — which leaves the button drawn and INERT rather than absent, so no field narrows under the
 * pointer the moment its value moves. Ported from the studio.
 */
export function resetTo<T>(
  value: T,
  fallback: T | undefined,
  apply: (fallback: T) => void,
): (() => void) | undefined {
  return fallback === undefined || fallback === value ? undefined : () => apply(fallback)
}
