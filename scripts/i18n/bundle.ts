/**
 * What the i18n scripts share: where the bundles live, how one is read and flattened, and the
 * short hash that says which English + French a translation was made from.
 *
 * French and English are written by hand (`src/i18n/{fr,en}/<section>.json`); the thirteen others
 * are built by `assemble.ts`. The built files ARE the translation memory: `sources.json`, beside
 * this file, records for each line the hash of the English + French its translations were made
 * from, so a line whose source changed is found and only that line goes back to English.
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, relative, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { z } from 'zod'

const ROOT = resolve(import.meta.dirname, '../..')
export const I18N = resolve(ROOT, 'src/i18n')
export const MEMORY = resolve(import.meta.dirname, 'sources.json')
/** A round in progress: what translators read and write. Temporary, never committed. */
export const ROUND = resolve(ROOT, '.i18n-round')
/** AI Desktop Studio's bundles: the words a new line starts from, when ADS already said it. */
export const ADS_I18N =
  process.env.ADS_I18N ?? resolve(ROOT, '../../AI Desktop Studio/src/shared/i18n')

export type Target =
  'de' | 'es' | 'hi' | 'id' | 'it' | 'ja' | 'ko' | 'pt' | 'ru' | 'tr' | 'vi' | 'zh' | 'ar'
export type Lang = 'fr' | 'en' | Target

/** The thirteen built languages, in the order of `src/shared/i18n/languages.ts`. */
export const TARGETS: readonly Target[] = [
  'de',
  'es',
  'hi',
  'id',
  'it',
  'ja',
  'ko',
  'pt',
  'ru',
  'tr',
  'vi',
  'zh',
  'ar',
]
export const LANGS: readonly Lang[] = ['fr', 'en', ...TARGETS]

export const isTarget = (code: string): code is Target => TARGETS.some(target => target === code)

export const FORMS = ['zero', 'one', 'two', 'few', 'many', 'other']
export const PLURAL = /_(zero|one|two|few|many|other)$/

export type Tree = { [name: string]: string | Tree }
/** A plural family's text per form (`one`, `other`…). */
export type Forms = Record<string, string>

const treeSchema: z.ZodType<Tree> = z.lazy(() =>
  z.record(z.string(), z.union([z.string(), treeSchema])),
)

function readTree(path: string): Tree {
  return treeSchema.parse(JSON.parse(readFileSync(path, 'utf8')))
}

/** `null` when the file is missing, so a caller can tell an empty bundle from no bundle. */
function readTreeIfAny(path: string): Tree | null {
  return existsSync(path) ? readTree(path) : null
}

/** Every key, nested ones joined by dots, in the order the file writes them. */
export function flatten(tree: Tree, prefix = '', into = new Map<string, string>()) {
  for (const [name, value] of Object.entries(tree)) {
    const key = prefix ? `${prefix}.${name}` : name
    if (typeof value === 'string') into.set(key, value)
    else flatten(value, key, into)
  }
  return into
}

/** The French section files: every language carries the same ones. */
export function sectionNames(dir = I18N): string[] {
  return readdirSync(resolve(dir, 'fr'))
    .filter(file => file.endsWith('.json'))
    .sort()
}

export function readSections(dir: string, lang: Lang, names: readonly string[]) {
  return new Map(names.map(name => [name, readTreeIfAny(resolve(dir, lang, name)) ?? {}]))
}

/** One language's sections merged, flat: what a screen would read. */
export function flatBundle(dir: string, lang: Lang): Map<string, string> {
  const folder = resolve(dir, lang)
  const into = new Map<string, string>()
  if (!existsSync(folder)) return into
  for (const file of readdirSync(folder)
    .filter(name => name.endsWith('.json'))
    .sort())
    flatten(readTree(resolve(folder, file)), '', into)
  return into
}

/** Typography a source may change without changing what it says (spaces, apostrophes). */
export const norm = (text: string) => text.replace(/[  ]/g, ' ').replace(/’/g, "'")

/** 24 bits: a changed source going unnoticed is a one in sixteen million chance per edit. */
const short = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 6)

export const pairHash = (en: string, fr: string) => short(`${norm(en)}\u0000${norm(fr)}`)

/** A plural family is translated as one: its hash covers every form the French gives. */
export const familyHash = (forms: readonly (readonly [string, string, string])[]) =>
  short(forms.map(([form, en, fr]) => `${form}\u0000${norm(en)}\u0000${norm(fr)}`).join('\u0001'))

/** What is left of a line once its holes and its code spans are taken out: the prose alone. */
export const bareWords = (text: string) =>
  text.replace(/\{\{[^}]*\}\}/g, '').replace(/`[^`]*`/g, '')

/** Writes only a change, so Vite reloads nothing when nothing moved. */
export function writeIfChanged(path: string, text: string): boolean {
  if (existsSync(path) && readFileSync(path, 'utf8') === text) return false
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, text)
  return true
}

export const readJson = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'))

export const writeJson = (path: string, value: unknown) =>
  writeIfChanged(path, JSON.stringify(value, null, 1) + '\n')

const formsSchema = z.record(z.string(), z.string())

const memorySchema = z.object({
  pending: z.record(z.string(), z.array(z.string())),
  stale: z.record(
    z.string(),
    z.record(z.string(), z.record(z.string(), z.union([z.string(), formsSchema]))),
  ),
  sources: treeSchema,
})

/**
 * `sources.json`:
 * - `pending`: the lines still showing the English (a flat key, `<base>_*` for a plural family),
 *   under `all` when every language does, else under each language;
 * - `stale`: translations whose English or French changed since, line → their old hash →
 *   language → text, until the line is translated again (a round shows them as `before`) or its
 *   source comes back to that hash (they come back with it);
 * - `sources`: the French tree, each line holding the hash of the English + French it reads
 *   today, which is what every language not pending for it was translated from.
 */
export type Memory = z.infer<typeof memorySchema>

export function readMemory(path = MEMORY): Memory {
  if (!existsSync(path)) return { pending: {}, stale: {}, sources: {} }
  return memorySchema.parse(readJson(path))
}

/** Plural form names of a language, as i18next asks for them (`Intl.PluralRules`). */
export const pluralForms = (lang: Lang) =>
  new Set<string>(new Intl.PluralRules(lang).resolvedOptions().pluralCategories)

/** `--name value` from the command line. */
export function option(args: readonly string[], name: string): string | undefined {
  const at = args.indexOf(`--${name}`)
  return at >= 0 ? args[at + 1] : undefined
}

/** The folders the scripts work on; `--dir`, `--memory`, `--round` point them at a copy. */
export function pathsOf(args: readonly string[]) {
  const dir = option(args, 'dir')
  const memory = option(args, 'memory')
  const round = option(args, 'round')
  return {
    dir: dir ? resolve(dir) : I18N,
    memory: memory ? resolve(memory) : MEMORY,
    round: round ? resolve(round) : ROUND,
  }
}

/** A path as a reader of the repo would type it: relative inside the repo, whole outside. */
export const shown = (path: string) => (path.startsWith(ROOT + sep) ? relative(ROOT, path) : path)

/** The command-line words that are not `--name value` options or `--flags`. */
export function positional(args: readonly string[]): string[] {
  const words: string[] = []
  for (let at = 0; at < args.length; at += 1) {
    const word = args[at] ?? ''
    if (['--dir', '--memory', '--round', '--keys', '--langs', '--why', '--redo'].includes(word))
      at += 1
    else if (!word.startsWith('--')) words.push(word)
  }
  return words
}

/** A script run directly (`node scripts/i18n/x.ts`), not imported by another one. */
export const isMain = (url: string) =>
  process.argv[1] !== undefined && url === pathToFileURL(resolve(process.argv[1])).href
