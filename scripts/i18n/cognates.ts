/**
 * `src/i18n/englishCognates.testFixtures.ts`, kept by the pipeline: the lines a language says in
 * the very words of the English while the French found others (`Bloom`, `HUD`). `assemble.ts`
 * names there every TRANSLATED line that does — a borrowing the checker let through, ADS's own —
 * and drops a line that stopped repeating the English or fell back to English because its source
 * changed. So `allLanguages.test.ts` flags every English placeholder, and nothing else.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { bareWords, LANGS, type Lang, type Target, writeIfChanged } from './bundle.ts'

const FIXTURE = 'englishCognates.testFixtures.ts'
const DECLARATION = 'export const ENGLISH_COGNATES'

/** The keys the fixture names, per language. */
export function readCognates(dir: string): Map<Lang, string[]> {
  const text = readFileSync(resolve(dir, FIXTURE), 'utf8')
  const named = new Map<Lang, string[]>()
  for (const match of text.matchAll(/^ {2}(\w\w): \[([^\]]*)\]/gm)) {
    const lang = LANGS.find(code => code === match[1])
    if (lang)
      named.set(
        lang,
        [...(match[2] ?? '').matchAll(/'([^']+)'/g)].map(m => m[1] ?? ''),
      )
  }
  return named
}

/** A line whose French differs from its English, and which says words (not only a name or holes). */
export const translatable = (fr: string | undefined, en: string | undefined) =>
  en !== undefined && fr !== en && /\p{Letter}{3}/u.test(bareWords(en))

/** Rewrites the fixture from the assembled bundles: what each language gained or lost, and the file if it moved. */
export function syncCognates(
  dir: string,
  bundles: ReadonlyMap<Lang, ReadonlyMap<string, string>>,
  isPending: (lang: Target, key: string) => boolean,
) {
  const path = resolve(dir, FIXTURE)
  const text = readFileSync(path, 'utf8')
  const head = text.slice(0, text.indexOf(DECLARATION))
  const named = readCognates(dir)
  const fr = bundles.get('fr') ?? new Map<string, string>()
  const en = bundles.get('en') ?? new Map<string, string>()
  const moves: string[] = []
  const body = LANGS.map(lang => {
    const before = named.get(lang) ?? []
    let keys = before
    if (lang !== 'fr' && lang !== 'en') {
      const bundle = bundles.get(lang) ?? new Map<string, string>()
      const repeats = (key: string) => bundle.get(key) === en.get(key) && !isPending(lang, key)
      const now = [...en.keys()].filter(
        key => translatable(fr.get(key), en.get(key)) && repeats(key),
      )
      keys = [...new Set([...before, ...now])].filter(repeats).sort()
      const added = keys.filter(key => !before.includes(key))
      const dropped = before.filter(key => !keys.includes(key))
      if (added.length) moves.push(`${lang} + ${added.join(' ')}`)
      if (dropped.length) moves.push(`${lang} - ${dropped.join(' ')}`)
    }
    const one = `  ${lang}: [${keys.map(key => `'${key}'`).join(', ')}],`
    return one.length <= 100
      ? one
      : `  ${lang}: [\n${keys.map(key => `    '${key}',`).join('\n')}\n  ],`
  }).join('\n')
  const next = `${head}${DECLARATION}: Record<Language, readonly string[]> = {\n${body}\n}\n`
  return { moves, written: writeIfChanged(path, next) ? [path] : [] }
}
