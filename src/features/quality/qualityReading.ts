import type { i18n as I18n, TFunction } from 'i18next'
import { familyOf, type EngineSchema } from '@/engine/engineSchema'
import type { QualityState } from '@/engine/engineSettings'
import { labelOf } from '@/features/settings/fieldWords'
import { formatList } from '@/helpers/format'
import type { QualityLevels } from './useLiveQuality'

/**
 * The quality said in words from what the engine answers: which engine settings a group drives,
 * what a level changes of them, what the benchmark chose. The settings are named by their family,
 * as the Settings window's Rendering page names them, never by their engine identifiers.
 */

/** The three settings of the engine's registry that belong to no family, by the family that
 *  covers the same ground (`WORLD_SETTINGS`, `session/world/settings.ts`). */
const OUTSIDE_FAMILIES: Record<string, string> = {
  antialiasing: 'temporal',
  bounce: 'indirectLight',
  pixelError: 'cut',
}

/** What the sentences are written with: the translator and the language lists are joined in. */
export type Words = Pick<I18n, 'language'> & { t: TFunction }

function familiesOf(schema: EngineSchema, names: readonly string[], { t, language }: Words) {
  const families = new Set(
    names.map(name => familyOf(schema, name)?.name ?? OUTSIDE_FAMILIES[name] ?? name),
  )
  const words = [...families].map(family =>
    t(`settings.families.${family}`, { defaultValue: labelOf(family) }),
  )
  return formatList(words, language, 'conjunction')
}

/** Which engine settings `group` drives, by family: every level writes the same ones. */
export function drivesText(
  schema: EngineSchema,
  levels: QualityLevels | null,
  group: string,
  words: Words,
): string {
  const written = levels?.groups[group as keyof QualityLevels['groups']] // schema groups are the engine's
  const names = Object.keys(written?.max ?? {})
  if (!names.length) return ''
  const families = familiesOf(schema, names, words)
  return words.t('quality.drives', { count: names.length, families })
}

/** What `level` of `group` changes against `max`, the engine's defaults. */
export function changesText(
  schema: EngineSchema,
  levels: QualityLevels | null,
  group: string,
  level: string,
  words: Words,
): string {
  const written = levels?.groups[group as keyof QualityLevels['groups']] // schema groups are the engine's
  const values = written?.[level as keyof typeof written] // schema levels are the engine's presets
  if (!written || !values) return ''
  const changed = Object.keys(values).filter(name => values[name] !== written.max[name])
  if (!changed.length) return words.t('quality.changesNone')
  const families = familiesOf(schema, changed, words)
  return words.t('quality.changes', { count: changed.length, families })
}

/** The levels the benchmark gave, as one level everywhere and the groups that differ from it. */
export function choseText(
  hardware: QualityState['hardware'],
  label: (level: string) => string,
  groupLabel: (group: string) => string,
  { t, language }: Words,
): string {
  const groups = Object.entries(hardware?.groups ?? {})
  if (!groups.length) return ''
  const counts = new Map<string, number>()
  for (const [, level] of groups) counts.set(level, (counts.get(level) ?? 0) + 1)
  const [most] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? []
  const others = groups.filter(([, level]) => level !== most)
  if (!most) return ''
  if (!others.length) return t('quality.choseAll', { level: label(most) })
  const listed = others.map(([group, level]) =>
    t('quality.choseGroup', { group: groupLabel(group), level: label(level) }),
  )
  return t('quality.choseExcept', {
    level: label(most),
    others: formatList(listed, language, 'conjunction'),
  })
}
