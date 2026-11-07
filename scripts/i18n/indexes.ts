/**
 * Each language's `index.ts`, from the French section list: French merges its sections into the
 * source bundle, every other language checks each section against its French twin as it merges.
 * Written by `assemble.ts`, so a section added in French reaches every language and the typecheck.
 */
import { resolve } from 'node:path'
import { LANGS, writeIfChanged } from './bundle.ts'

/** `export` is a keyword: its section is imported under another name. */
const ident = (section: string) => (section === 'export' ? 'exporting' : section)
const typeName = (section: string) => 'fr' + section.charAt(0).toUpperCase() + section.slice(1)

const french = (
  sections: readonly string[],
) => `${sections.map(s => `import ${ident(s)} from './${s}.json'`).join('\n')}

/**
 * The source bundle, split by surface — one JSON per panel or tool, as in AI Desktop Studio — so
 * that two branches working on different panels do not collide on one file.
 *
 * Merged back into one object on purpose: the editor has a single namespace, and every other
 * language is type-checked against this shape. Each root lives in ONE section, which is what
 * lets a plain spread merge them (\`sections.test.ts\` holds it).
 */
export const fr = {
${sections.map(s => `  ...${ident(s)},`).join('\n')}
}

/** The shape every other language must have, in full. Named here because \`fr\` defines it. */
export type Translations = typeof fr
`

const other = (
  lang: string,
  sections: readonly string[],
) => `import type { Translations } from '../fr'
${sections.map(s => `import type * as ${typeName(s)} from '../fr/${s}.json'`).join('\n')}
${sections.map(s => `import ${ident(s)} from './${s}.json'`).join('\n')}

/** The roots a section is responsible for, read off its French twin rather than listed here. */
type Section<Roots extends keyof Translations> = Pick<Translations, Roots>

/**
 * Each section is checked against its French twin as it is merged, so a forgotten key is named
 * with the section it was forgotten in. The roots come from the French files: a list written by
 * hand goes stale the day a root is added to a French section.
 */
export const ${lang} = {
${sections.map(s => `  ...(${ident(s)} satisfies Section<keyof typeof ${typeName(s)}>),`).join('\n')}
}
`

/** Writes the fifteen `index.ts`; returns the ones that changed. */
export function writeIndexes(dir: string, sectionFiles: readonly string[]): string[] {
  const sections = sectionFiles.map(file => file.slice(0, -'.json'.length))
  return LANGS.flatMap(lang => {
    const path = resolve(dir, lang, 'index.ts')
    const text = lang === 'fr' ? french(sections) : other(lang, sections)
    return writeIfChanged(path, text) ? [path] : []
  })
}
