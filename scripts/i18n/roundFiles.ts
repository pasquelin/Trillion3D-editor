/**
 * The files of a translation round (`.i18n-round/`), shared by `round.ts`, `check.ts` and
 * `apply.ts`:
 * - `parts/<lang>/part-NN.json`: what a translator reads;
 * - `out/<lang>/part-NN.json`: what the translator writes, `{ "s1": "…", "p1": { "one": "…" } }`;
 * - `jobs/<lang>.json`: the keys each id stands for, the hash of its English + French, and which
 *   of them a review sent back (`redo`);
 * - `terms/<lang>.json`: the editor's short lines already translated, to grep.
 */
import { existsSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { z } from 'zod'
import { readJson, type Target } from './bundle.ts'

const yours = z.union([z.string(), z.record(z.string(), z.string())])

const lineItem = z.object({
  id: z.string(),
  key: z.string(),
  alsoShownAt: z.array(z.string()).optional(),
  fr: z.string(),
  en: z.string(),
  ads: z.object({ fr: z.string(), en: z.string(), yours: z.string() }).optional(),
  before: z.object({ yours }).optional(),
  /** A line already translated that a review sent back (`round.ts --keys`): its text today, and why. */
  redo: z.object({ yours: z.string(), why: z.string().optional() }).optional(),
})

const pluralItem = z.object({
  id: z.string(),
  key: z.string(),
  kind: z.literal('plural'),
  forms: z.array(z.string()),
  source: z.record(z.string(), z.object({ fr: z.string(), en: z.string() })),
  before: z.object({ yours }).optional(),
})

const partSchema = z.object({
  language: z.string(),
  pluralFormsOfLanguage: z.array(z.string()),
  glossary: z.record(z.string(), z.string()),
  context: z.array(
    z.object({ key: z.string(), fr: z.string(), en: z.string(), yours: z.string() }),
  ),
  items: z.array(z.union([pluralItem, lineItem])),
})

const jobSchema = z.object({
  language: z.string(),
  strings: z.array(
    z.object({
      id: z.string(),
      hash: z.string(),
      keys: z.array(z.string()),
      /** The keys among `keys` that were translated already: their output replaces that translation. */
      redo: z.array(z.string()).optional(),
    }),
  ),
  plurals: z.array(z.object({ id: z.string(), hash: z.string(), base: z.string() })),
})

export type LineItem = z.infer<typeof lineItem>
export type PluralItem = z.infer<typeof pluralItem>
export type Part = z.infer<typeof partSchema>
export type Job = z.infer<typeof jobSchema>

export const isPlural = (item: LineItem | PluralItem): item is PluralItem => 'kind' in item

export const partPath = (round: string, lang: Target, name: string) =>
  resolve(round, 'parts', lang, `${name}.json`)
export const outPath = (round: string, lang: Target, name: string) =>
  resolve(round, 'out', lang, `${name}.json`)
export const jobPath = (round: string, lang: Target) => resolve(round, 'jobs', `${lang}.json`)
export const termsPath = (round: string, lang: Target) => resolve(round, 'terms', `${lang}.json`)

export const readPart = (round: string, lang: Target, name: string): Part =>
  partSchema.parse(readJson(partPath(round, lang, name)))

export const readJob = (round: string, lang: Target): Job =>
  jobSchema.parse(readJson(jobPath(round, lang)))

/** A language's part names (`part-01`…), in order; none when the round has nothing for it. */
export function partsOf(round: string, lang: Target): string[] {
  const folder = resolve(round, 'parts', lang)
  if (!existsSync(folder)) return []
  return readdirSync(folder)
    .filter(file => file.endsWith('.json'))
    .map(file => file.slice(0, -'.json'.length))
    .sort()
}
