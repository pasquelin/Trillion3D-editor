/**
 * Reading a field off something that came back from disk, a script or an agent — ported from
 * AI Desktop Studio's `shared/guards.ts`. Readers rather than a generic merge: a document written
 * by an older build must open on the current default, and the field is the only place that knows
 * which default that is.
 */

/** `typeof null === 'object'`, so a bare `typeof value === 'object'` hands `null` through. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/**
 * A record that is not a list either: what a reader of JSON needs before it walks keys, where an
 * array would pass `isRecord` and hand its indices over as fields.
 */
export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return isRecord(value) && !Array.isArray(value)
}

/**
 * What a rejection says, whatever was thrown. A thrown string is as ordinary as a thrown
 * `Error` — a worker that dies, a loader that gives up — and both sides of the boundary need
 * the same answer for the same throw.
 *
 * The message, never the stack: the trace of a rejected loader points into three.js's own
 * microtasks and names nothing the caller does not already know, while carrying kilobytes.
 */
export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Runs `write`; where it throws, notes `name` and why in `refused` instead: how a write of many
 *  fields says each one refused and goes on with the rest. Whether it was written. */
export function writeOrNote(write: () => unknown, name: string, refused: string[]): boolean {
  try {
    write()
    return true
  } catch (error) {
    refused.push(`${name}: ${messageOf(error)}`)
    return false
  }
}

/** `NaN` and `Infinity` are refused: `JSON.stringify` writes both as `null`. */
export function readNumber(source: Record<string, unknown>, key: string, fallback: number): number {
  const value = source[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

export function readString(source: Record<string, unknown>, key: string, fallback: string): string {
  const value = source[key]
  return typeof value === 'string' ? value : fallback
}

/** A number that cannot be negative — a length, a gap, a size. */
export function readPositive(
  source: Record<string, unknown>,
  key: string,
  fallback: number,
): number {
  return Math.max(0, readNumber(source, key, fallback))
}

export function readBoolean(
  source: Record<string, unknown>,
  key: string,
  fallback: boolean,
): boolean {
  const value = source[key]
  return typeof value === 'boolean' ? value : fallback
}

/** Each field of `T` that may be left out, never there as `undefined`. */
export type DefinedFields<T> = { [K in keyof T]?: Exclude<T[K], undefined> }

/**
 * `value` without its `undefined` fields, ADS's `defined`: spread over defaults, an `undefined`
 * would erase the default it stands over, where a patch means to leave that field as it is.
 */
export function defined<T extends object>(value: T): DefinedFields<T> {
  // `as`: `Object.fromEntries` widens the keys to `string`; they are `value`'s own, those left.
  return Object.fromEntries(
    Object.entries(value).filter(([, field]) => field !== undefined),
  ) as DefinedFields<T>
}

/** A guard for one of `options`, over a set built once: what a marker, a drag or a file names. */
export function isMemberOf<T extends string>(
  options: readonly T[],
): (value: unknown) => value is T {
  const members: ReadonlySet<unknown> = new Set(options)
  return (value): value is T => members.has(value)
}

/** A stored value narrowed back to one of a union's members, or the default it does not name. */
export function oneOf<T extends string | number>(
  options: readonly T[],
  value: unknown,
  fallback: T,
): T {
  return options.find(candidate => candidate === value) ?? fallback
}
