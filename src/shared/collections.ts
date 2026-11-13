/**
 * The list cut into runs of at most `size`, in order. An empty input gives NO batch rather than
 * one empty batch: callers send a request per batch, and an empty one would ask for nothing.
 *
 * Shared because both sides batch — the main against the endpoint's body limits, the window
 * against the channel's.
 */
export function chunk<T>(items: readonly T[], size: number): T[][] {
  if (size < 1) throw new Error('chunk size must be at least 1')

  const batches: T[][] = []
  for (let start = 0; start < items.length; start += size) {
    batches.push(items.slice(start, start + size))
  }
  return batches
}

/**
 * `run` over every item, at most `size` at a time, the answers in the items' order: a project's
 * documents read without opening hundreds of files at once.
 */
export async function inBatches<T, R>(
  items: readonly T[],
  size: number,
  run: (item: T) => Promise<R>,
): Promise<R[]> {
  const answers: R[] = []
  for (const batch of chunk(items, size)) answers.push(...(await Promise.all(batch.map(run))))
  return answers
}

/**
 * Whether two lists name the same things in the same order — the identity guard a store or a hook
 * needs before replacing what it holds with an answer equal to it.
 */
export function sameOrder<T>(one: readonly T[], other: readonly T[]): boolean {
  if (one.length !== other.length) return false
  // Indexed rather than `every`: a callback allocates a closure per call, and this runs once per
  // instanced bucket of a rebuild — 2 080 of them on 5 000 bodies over 40 shapes.
  for (let at = 0; at < one.length; at += 1) if (one[at] !== other[at]) return false
  return true
}

/** Whether two sets hold the same members, in whatever order they were added. */
export function sameMembers<T>(one: ReadonlySet<T>, other: ReadonlySet<T>): boolean {
  return one.size === other.size && [...one].every(member => other.has(member))
}

/** The members of exactly one of the two sets: what changed from one to the other. */
export function changedMembers<T>(one: ReadonlySet<T>, other: ReadonlySet<T>): T[] {
  return [...one, ...other].filter(member => one.has(member) !== other.has(member))
}

/**
 * The list with its `at`-th item replaced, or without it when the row answers `null` — the one
 * move every « change or remove this row » handler of an expert editor makes.
 */
export function withItemAt<T>(items: readonly T[], at: number, item: T | null): T[] {
  return item === null
    ? items.filter((_, index) => index !== at)
    : items.map((one, index) => (index === at ? item : one))
}

/**
 * The same record, minus one key. `delete` on a copy, which the stores kept rewriting.
 *
 * Shared because both sides drop a key: the window off its own tables, the main process off the
 * settings it composes for a project that went to the bin or moved.
 */
export function withoutKey<T>(record: Record<string, T>, key: string): Record<string, T> {
  const rest = { ...record }
  delete rest[key]
  return rest
}

/** `fields` but those `keep` turns away. */
export const fieldsWhere = <V>(
  fields: Readonly<Record<string, V>>,
  keep: (field: string) => boolean,
): Record<string, V> => Object.fromEntries(Object.entries(fields).filter(([field]) => keep(field)))

/** `record` without its keys set to null; what a null means is its caller's to say. */
export function withoutNulls<V>(record: Record<string, V | null>): Record<string, V> {
  const kept: Record<string, V> = {}
  for (const [key, value] of Object.entries(record)) if (value !== null) kept[key] = value
  return kept
}

/** `record` with each of `values` set, those null taken out: back to their default. */
export function withFields<V>(
  record: Record<string, V>,
  values: Record<string, V | null>,
): Record<string, V> {
  return Object.entries(values).reduce(
    (next, [field, value]) => withField(next, field, value),
    record,
  )
}

/** `record` with `field` set, or taken out when `value` is null: back to its default. */
export function withField<V>(
  record: Record<string, V>,
  field: string,
  value: V | null,
): Record<string, V> {
  return value === null ? withoutKey(record, field) : { ...record, [field]: value }
}

/** `items` split by `test`: those it holds for, then the others, each in their order. */
export function partition<T>(items: readonly T[], test: (item: T) => boolean): [T[], T[]] {
  const held: T[] = []
  const rest: T[] = []
  for (const item of items) (test(item) ? held : rest).push(item)
  return [held, rest]
}

/**
 * `run` on every one of `items`, though one throws — a teardown whose every part must go. Each
 * failure goes to `failed`, with its item, when given; else the first is thrown once all ran.
 */
export function runEach<T>(
  items: Iterable<T>,
  run: (item: T) => void,
  failed?: (error: unknown, item: T) => void,
): void {
  let first: { error: unknown } | null = null
  for (const item of items)
    try {
      run(item)
    } catch (error) {
      if (failed) failed(error, item)
      else first ??= { error }
    }
  if (first) throw first.error
}
