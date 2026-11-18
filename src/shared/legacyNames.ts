import {
  RENAMED,
  RENAMED_VALUES as ENGINE_RENAMED_VALUES,
} from '#engine/packages/sdk-core/src/contracts/renamedNames.ts'
import { isPlainRecord } from './guards'

/**
 * The names a project file was saved under before the engine and the editor gave them their own
 * words. A file saved now writes the new names; a file saved before is read as if it had, so a
 * project laid down earlier opens whole, and what it saves next carries the new names.
 */

/**
 * Keys: the engine's renamed settings, object fields, families and modules, read from its own
 * table in its checkout as it publishes none (docs/fr/ecarts-moteur.md « Les anciens noms des
 * réglages »), then the rows that table has not: the editor's own words, the settings it leaves
 * out, a name a setting held between two of the engine's.
 */
const RENAMED_KEYS: Readonly<Record<string, string>> = {
  ...RENAMED.key,
  ...RENAMED.family,
  ...RENAMED.module,
  ambientOcclusionComputeSoftening: 'ambientOcclusionAsComputeSoftening',
  fogScreenSpaceScatteringMaxLuminance: 'fogScatterInScreenSpaceMaxLuminance',
  fogScreenSpaceScatteringTemporal: 'fogScatterInScreenSpaceTemporal',
  fogScreenSpaceScatteringTemporalWeight: 'fogScatterInScreenSpaceTemporalWeight',
  lightGridDebugSlice: 'lightGridHeatmapSlice',
  pathTracingDenoiserOutputVarianceTexture: 'pathTracingDenoiseKindOutputVarianceTexture',
  pathTracingDenoiserRankedLuminanceVariance: 'pathTracingDenoiseKindRankedLuminanceVariance',
  pathTracingDenoiserVarianceType: 'pathTracingDenoiseKindVarianceType',
  pathTracingTemporalDenoiserSubPixelOffset: 'pathTracingHistoryDenoiseSubPixelOffset',
  pathTracingTemporalDenoiserVisualizeWarp: 'pathTracingHistoryDenoiseVisualizeWarp',
  pawns: 'avatars',
  rectLightAtlasDebugClear: 'rectLightAtlasViewClear',
}

/** Values, by the key that holds them (the new name of that key when the key was renamed too): the
 *  engine's, its tables under the editor's names for the fields that hold them, the editor's own. */
const RENAMED_VALUES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  ...ENGINE_RENAMED_VALUES,
  kind: {
    springArm: 'armCamera',
    pawn: 'avatar',
  },
  domain: RENAMED.materialDomain,
  format: {
    'trillion3d-pawn': 'trillion3d-avatar',
  },
  profile: RENAMED.collisionProfile,
  objectType: RENAMED.collisionChannel,
  diagnosticView: RENAMED.diagnosticMode,
}

/** Each field's names before, by its name now (`RENAMED_KEYS` read backwards). */
export const FORMER_NAMES: ReadonlyMap<string, readonly string[]> = (() => {
  const formers = new Map<string, string[]>()
  for (const [old, name] of Object.entries(RENAMED_KEYS)) {
    const known = formers.get(name)
    if (known) known.push(old)
    else formers.set(name, [old])
  }
  return formers
})()

/** `held`, saved under the key `name` (its name now), with the names it holds renamed. */
function namedValue(name: string, held: unknown): unknown {
  const values = Object.hasOwn(RENAMED_VALUES, name) ? RENAMED_VALUES[name] : undefined
  return typeof held === 'string' && values && Object.hasOwn(values, held)
    ? values[held]
    : withCurrentNames(held)
}

/** `list` with each item renamed (`withCurrentNames`); `list` itself where none was. */
function namedItems(list: readonly unknown[]): readonly unknown[] {
  let named: unknown[] | undefined
  list.forEach((item, at) => {
    const next = withCurrentNames(item)
    if (!named && next === item) return
    named ??= list.slice(0, at)
    named.push(next)
  })
  return named ?? list
}

/** `record` with each key and value renamed; `record` itself where none was. Built from its
 *  entries, so a key saved as `__proto__` stays a key and never sets the prototype. */
function namedFields(record: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> {
  const keys = Object.keys(record)
  let named: [string, unknown][] | undefined
  keys.forEach((key, at) => {
    const held = record[key]
    const name = Object.hasOwn(RENAMED_KEYS, key) ? RENAMED_KEYS[key]! : key
    // An old name saved beside its new one is left out: the new one holds.
    const dropped = name !== key && Object.hasOwn(record, name)
    const next = dropped ? held : namedValue(name, held)
    if (!named && !dropped && name === key && next === held) return
    named ??= keys.slice(0, at).map((kept): [string, unknown] => [kept, record[kept]])
    if (!dropped) named.push([name, next])
  })
  return named ? Object.fromEntries(named) : record
}

/**
 * `value`, a parsed project file, with every name an earlier version wrote renamed; never mutated,
 * and itself, as each record and list in it, where nothing in it was renamed: a file read twice
 * (its reader, then its schema) is copied once at most. A key written under both names keeps the
 * value of its new one, wherever each stands.
 */
export function withCurrentNames(value: unknown): unknown {
  if (Array.isArray(value)) return namedItems(value)
  return isPlainRecord(value) ? namedFields(value) : value
}
