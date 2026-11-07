import { describe, expect, it } from 'vitest'
import { DEFAULT_LANGUAGE, LANGUAGES, type Language } from '@shared/i18n/languages'
import { TRANSLATIONS } from '.'

/** Every file of every language folder, as text — read through Vite: `src` has no filesystem. */
const SECTION_TEXT: Record<string, string> = import.meta.glob('./*/*.json', {
  query: '?raw',
  import: 'default',
  eager: true,
})
const INDEX_TEXT: Record<string, string> = import.meta.glob('./*/index.ts', {
  query: '?raw',
  import: 'default',
  eager: true,
})
const FLAT_FILES = Object.keys(import.meta.glob('./*.json'))

const CODES: readonly Language[] = LANGUAGES.map(({ code }) => code)

function sectionFiles(language: Language): readonly string[] {
  return Object.keys(SECTION_TEXT)
    .filter(path => path.startsWith(`./${language}/`))
    .map(path => path.slice(`./${language}/`.length))
    .sort()
}

function rootsOf(language: Language, file: string): readonly string[] {
  const parsed: unknown = JSON.parse(SECTION_TEXT[`./${language}/${file}`] ?? 'null')
  if (parsed === null || typeof parsed !== 'object')
    throw new Error(`${language}/${file} is not an object`)
  return Object.keys(parsed)
}

function quotedKey(
  source: string,
  start: number,
  line: number,
): { key: string; line: number; end: number } {
  let end = start + 1
  while (end < source.length && source[end] !== '"') end += source[end] === '\\' ? 2 : 1
  return { key: source.slice(start + 1, end), line, end }
}

/**
 * The keys a file declares twice inside ONE object, with the line of the loser.
 *
 * Read off the TEXT, because `JSON.parse` keeps the last of the two and drops the other without
 * a word: by the time an object exists the defect is gone. Strings are walked rather than
 * matched — a French value holds `{{name}}`, colons and braces of its own.
 */
function duplicateKeysOf(source: string): string[] {
  const duplicates: string[] = []
  const containers: (Set<string> | null)[] = []
  let last: { key: string; line: number } | null = null
  let line = 1

  for (let at = 0; at < source.length; at += 1) {
    const char = source[at]

    if (char === '\n') line += 1
    else if (char === '"') {
      const quoted = quotedKey(source, at, line)
      last = quoted
      at = quoted.end
    } else if (char === '{') containers.push(new Set())
    else if (char === '[') containers.push(null)
    else if (char === '}' || char === ']') containers.pop()
    else if (char === ':') {
      const held = containers.at(-1)
      if (held && last) {
        if (held.has(last.key)) duplicates.push(`${last.key} (line ${last.line})`)
        held.add(last.key)
      }
    }
  }

  return duplicates
}

/**
 * Ported from AI Desktop Studio's `main/i18n-sections.test.ts`. The bundles are split by surface,
 * and several agents write them at once — so they are also the likeliest to be merged wrong. Each
 * failure below loses screen text without breaking anything the compiler would notice.
 */
describe('i18n sections', () => {
  it('has no flat locale file left beside the directories', () => {
    // `tsc` reads `./fr` as the directory index, Vite would read `fr.json`: the whole language
    // would be gone at run time with the typecheck green.
    expect(FLAT_FILES).toEqual([])
  })

  it('carries the same sections in every language', () => {
    const found = Object.fromEntries(CODES.map(code => [code, sectionFiles(code)]))
    const reference = sectionFiles(DEFAULT_LANGUAGE)

    expect(found).toEqual(Object.fromEntries(CODES.map(code => [code, reference])))
  })

  it.each(CODES)('takes the sections of %s from its own directory', language => {
    const index = INDEX_TEXT[`./${language}/index.ts`] ?? ''
    const valueImports = [...index.matchAll(/^import (?!type )[^']+'([^']+\.json)'/gm)]

    // Each index carries one `'../fr/…'` type import per section above its `'./…'` value one;
    // swapping a value import for the French file compiles green and turns a section French.
    expect(valueImports.map(([, path]) => path)).toEqual(
      sectionFiles(language).map(file => `./${file}`),
    )
  })

  it.each(CODES)('spreads every section of %s into the bundle', language => {
    const claimed = new Map<string, string>()

    for (const file of sectionFiles(language))
      for (const root of rootsOf(language, file)) {
        // Two files claiming one root is not an error at run time: the later spread wins and the
        // earlier file becomes dead weight nobody sees is dead.
        expect(claimed.get(root), `${root} in ${file} and ${claimed.get(root)}`).toBeUndefined()
        claimed.set(root, file)
      }

    // A section file the directory index forgets to import parses fine and reaches nothing.
    expect([...claimed.keys()].sort()).toEqual(Object.keys(TRANSLATIONS[language]).sort())
  })

  it.each(CODES)('declares no key twice inside one object in %s', language => {
    const twice = sectionFiles(language)
      .map(file => ({
        file,
        keys: duplicateKeysOf(SECTION_TEXT[`./${language}/${file}`] ?? ''),
      }))
      .filter(({ keys }) => keys.length > 0)

    expect(twice).toEqual([])
  })

  // The reading above is only worth its green if it can go red.
  it('reads a doubled key off the text, and leaves values that look like one alone', () => {
    const source = '{\n "a": { "x": "1" },\n "b": "{{x}}: 2",\n "x": "3",\n "x": "4"\n}'

    expect(duplicateKeysOf(source)).toEqual(['x (line 5)'])
  })
})
