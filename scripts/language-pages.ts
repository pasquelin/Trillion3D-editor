import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Plugin } from 'vite'
import { renderStartPage, type StartPageWords } from '../src/features/shell/startPage.ts'
import { START_TIPS } from '../src/features/shell/startTips.ts'
import {
  DEFAULT_LANGUAGE,
  LANGUAGES,
  pageLanguage,
  type Language,
} from '../src/shared/i18n/languages.ts'

/** Where the editor is published (README, "Deploy"): every page's address starts here. */
export const EDITOR_URL = 'https://editor.trillion3d.com/'

/** A language's page: English at the root, every other in its folder (`/fr/`). */
export const pageUrl = (language: Language): string =>
  language === 'en' ? EDITOR_URL : `${EDITOR_URL}${language}/`

/** What `og:locale` names, a language and the country its words are written for. */
const LOCALES: Record<Language, string> = {
  fr: 'fr_FR',
  en: 'en_US',
  de: 'de_DE',
  es: 'es_ES',
  hi: 'hi_IN',
  id: 'id_ID',
  it: 'it_IT',
  ja: 'ja_JP',
  ko: 'ko_KR',
  pt: 'pt_BR',
  ru: 'ru_RU',
  tr: 'tr_TR',
  vi: 'vi_VN',
  zh: 'zh_CN',
  ar: 'ar_AR',
}

type Bundle = Record<string, unknown>

const isBundle = (value: unknown): value is Bundle =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const lookUp = (bundle: Bundle, key: string): unknown =>
  key.split('.').reduce<unknown>((part, name) => (isBundle(part) ? part[name] : undefined), bundle)

/** A key from the first bundle that holds it: the language's own, then the editor's fallback. */
function word(bundles: Bundle[], key: string): string {
  for (const bundle of bundles) {
    const found = lookUp(bundle, key)
    if (typeof found === 'string') return found
  }
  throw new Error(`The bundle has no "${key}"`)
}

/** One section of a language's bundle (`src/i18n/<language>/<section>.json`). */
function bundleOf(root: string, language: Language, section: string): Bundle {
  const parsed: unknown = JSON.parse(
    readFileSync(resolve(root, 'src/i18n', language, `${section}.json`), 'utf8'),
  )
  if (!isBundle(parsed)) throw new Error(`src/i18n/${language}/${section}.json holds no object`)
  return parsed
}

/**
 * The menu bar's titles with no project open, as the editor shows them while it loads: the
 * application's name, then File, Edit, Window, Tools, Build and Help (`shownMenus`).
 */
const START_MENUS = ['app', 'file', 'edit', 'window', 'tools', 'build', 'help']

/**
 * A section as the editor reads it: a key a built language lacks falls back to French
 * (`fallbackLng` in `src/i18n/i18n.ts`). French and English are written by hand: a key missing
 * there is an error.
 */
function sectionOf(root: string, language: Language, section: string): Bundle[] {
  const own = bundleOf(root, language, section)
  return language === DEFAULT_LANGUAGE || language === 'en'
    ? [own]
    : [own, bundleOf(root, DEFAULT_LANGUAGE, section)]
}

/** The start page's words in one language, from its bundles (`src/i18n/<language>/`). */
export function readWords(root: string, language: Language): StartPageWords {
  const common = sectionOf(root, language, 'common')
  const menus = sectionOf(root, language, 'menus')
  const panels = sectionOf(root, language, 'panels')
  const about = (name: string) => word(common, `editorAbout.${name}`)
  return {
    about: {
      title: about('title'),
      what: about('what'),
      engine: about('engine'),
      browser: about('browser'),
      learn: about('learn'),
      learnRest: about('learnRest'),
    },
    loading: word(common, 'editorStart.title'),
    step: word(common, 'editorStart.engine'),
    frame: {
      menus: START_MENUS.map(menu => word(menus, `menus.${menu}`)),
      content: word(panels, 'panels.content'),
      log: word(panels, 'panels.log'),
      noProject: word(common, 'common.noProject'),
    },
    tips: Object.fromEntries(
      START_TIPS.map(tip => [
        tip,
        {
          title: word(common, `editorStart.tips.${tip}.title`),
          body: word(common, `editorStart.tips.${tip}.body`),
        },
      ]),
    ),
  }
}

const attribute = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

/** One change of the page, which must find its place once: a page left half-translated is refused. */
function replaceOnce(html: string, pattern: RegExp, by: (...found: string[]) => string): string {
  const matches = html.match(new RegExp(pattern.source, `${pattern.flags.replace('g', '')}g`))
  if (matches?.length !== 1)
    throw new Error(`index.html: ${pattern} is found ${matches?.length ?? 0} times, not once`)
  return html.replace(pattern, by)
}

/** Every page names the others in their own language, and the root as the one for everyone else. */
function alternates(): string {
  const links = LANGUAGES.map(
    ({ code }) => `<link rel="alternate" hreflang="${code}" href="${pageUrl(code)}" />`,
  )
  return [...links, `<link rel="alternate" hreflang="x-default" href="${EDITOR_URL}" />`].join(
    '\n    ',
  )
}

/** The JSON-LD page entry, said of this page: its address, its words, its language. */
function linkedData(json: string, language: Language, words: StartPageWords): string {
  const data: unknown = JSON.parse(json)
  const graph = isBundle(data) && Array.isArray(data['@graph']) ? data['@graph'] : []
  const page = graph.find(entry => isBundle(entry) && entry['@type'] === 'WebPage')
  if (!isBundle(page)) throw new Error('index.html: the JSON-LD has no WebPage')
  page['@id'] = `${pageUrl(language)}#page`
  page.url = pageUrl(language)
  page.name = words.about.title
  page.description = words.about.what
  page.inLanguage = language
  return `\n${JSON.stringify(data, null, 2)}\n`
}

/**
 * The page of one language, from the editor's `index.html` as Vite hands it over: English keeps
 * the root's head as written; every other language says its own title and description, names its
 * own address, and every page carries the others' (`hreflang`) and the start page's words.
 */
export function languagePage(html: string, language: Language, words: StartPageWords): string {
  // Where the start page stands in `index.html`: the editor's root, until it draws.
  let page = replaceOnce(html, /<!--start-page-->/, () => renderStartPage(words, language))
  page = replaceOnce(
    page,
    /(<link rel="canonical" href=")[^"]*(" \/>)/,
    (_, open = '', close = '') => `${open}${pageUrl(language)}${close}\n    ${alternates()}`,
  )
  if (language === 'en') return page
  const direction = LANGUAGES.find(({ code }) => code === language)?.direction ?? 'ltr'
  const title = attribute(words.about.title)
  const description = attribute(words.about.what)
  const edits: [RegExp, string][] = [
    [/(<html lang=")en(" dir=")ltr(">)/, `$1${language}$2${direction}$3`],
    [/(<title>)[^<]*(<\/title>)/, `$1${title}$2`],
    [/(<meta\s+name="description"\s+content=")[^"]*(")/, `$1${description}$2`],
    [/(<meta\s+property="og:url"\s+content=")[^"]*(")/, `$1${pageUrl(language)}$2`],
    [/(<meta\s+property="og:title"\s+content=")[^"]*(")/, `$1${title}$2`],
    [/(<meta\s+property="og:description"\s+content=")[^"]*(")/, `$1${description}$2`],
    [/(<meta\s+property="og:locale"\s+content=")[^"]*(")/, `$1${LOCALES[language]}$2`],
  ]
  for (const [pattern, by] of edits)
    page = replaceOnce(page, pattern, (...found) =>
      by.replace(/\$(\d)/g, (_, index: string) => found[Number(index)] ?? ''),
    )
  return replaceOnce(
    page,
    /(<script type="application\/ld\+json">)([\s\S]*?)(\s*<\/script>)/,
    (_, open = '', json = '', close = '') => `${open}${linkedData(json, language, words)}${close}`,
  )
}

/**
 * One page per language, each at its own address, for search engines to show the editor in the
 * reader's language: the root in English, `/fr/`, `/de/`… in theirs. The server answers a folder
 * with its `index.html` (README, "Deploy"), so no rule is needed. The dev server answers every
 * address with `index.html`: its page is written in the address's language.
 */
export function languagePages(): Plugin {
  let root = process.cwd()
  return {
    name: 't3d-language-pages',
    enforce: 'post',
    configResolved(config) {
      root = config.root
    },
    transformIndexHtml: {
      order: 'post',
      handler(html, context) {
        // The build writes every language at once, from the page Vite finished (below).
        if (!context.server) return html
        const language =
          pageLanguage(new URL(context.originalUrl ?? '/', EDITOR_URL).pathname) ?? 'en'
        return languagePage(html, language, readWords(root, language))
      },
    },
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        const index = bundle['index.html']
        if (index?.type !== 'asset' || typeof index.source !== 'string')
          throw new Error('The build wrote no index.html to translate')
        const html = index.source
        for (const { code } of LANGUAGES) {
          const source = languagePage(html, code, readWords(root, code))
          if (code === 'en') index.source = source
          else this.emitFile({ type: 'asset', fileName: `${code}/index.html`, source })
        }
      },
    },
  }
}
