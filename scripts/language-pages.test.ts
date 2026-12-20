// @vitest-environment jsdom
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { START_TIPS } from '../src/features/shell/startTips.ts'
import { LANGUAGES } from '../src/shared/i18n/languages.ts'
import { ROOT } from './engine.ts'
import { EDITOR_URL, languagePage, pageUrl, readWords } from './language-pages.ts'

/** What this test reads of a parsed page: the scripts' program has no DOM types of its own. */
type Element = {
  textContent: string | null
  getAttribute: (name: string) => string | null
  querySelector: (selector: string) => Element | null
  querySelectorAll: (selector: string) => ArrayLike<Element> & Iterable<Element>
  getElementsByTagName: (name: string) => ArrayLike<Element> & Iterable<Element>
}
type Document = Element & {
  title: string
  documentElement: { lang: string; dir: string }
  body: Element
}
/** The browser's parser, which the jsdom environment of this test gives it. */
declare const DOMParser: new () => { parseFromString: (text: string, type: string) => Document }

const INDEX = readFileSync(join(ROOT, 'index.html'), 'utf8')

/** A language's page as the build writes it, read as a browser reads it. */
function page(code: (typeof LANGUAGES)[number]['code']) {
  const html = languagePage(INDEX, code, readWords(ROOT, code))
  return { html, document: new DOMParser().parseFromString(html, 'text/html') }
}

const linkedPage = (document: Document): Record<string, unknown> => {
  const data: unknown = JSON.parse(
    document.querySelector('script[type="application/ld+json"]')?.textContent ?? '{}',
  )
  // `as`: the JSON-LD `index.html` writes, its `@graph` a list of entries.
  const graph = (data as { '@graph': Record<string, unknown>[] })['@graph']
  return graph.find(entry => entry['@type'] === 'WebPage') ?? {}
}

describe('one page per language', () => {
  it.each(LANGUAGES.map(({ code }) => code))(
    'writes the %s page in its language, every tip in it, readable with no script',
    code => {
      const words = readWords(ROOT, code)
      const { html, document } = page(code)
      expect(document.documentElement.lang).toBe(code)
      expect(document.documentElement.dir).toBe(code === 'ar' ? 'rtl' : 'ltr')
      expect(html).not.toContain('<!--start-page-->')
      expect(document.querySelector('h1')?.textContent).toBe(words.about.title)
      const slides = [...document.querySelectorAll('[data-tips] > [data-tip]')]
      expect(slides.map(slide => slide.getAttribute('data-tip'))).toEqual(START_TIPS)
      for (const slide of slides) {
        const said = words.tips[slide.getAttribute('data-tip') ?? '']
        expect(slide.querySelector('h2')?.textContent).toBe(said?.title)
        expect(slide.querySelector('p')?.textContent).toBe(said?.body)
        expect(slide.querySelector('img')?.getAttribute('alt')).toBe(said?.title)
      }
      expect(document.body.textContent).toContain(words.about.what)
      expect(document.body.textContent).toContain(words.about.engine)
      expect(document.body.textContent).toContain(words.about.browser)
    },
  )

  it('draws the editor’s frame round the page, the start page in its centre', () => {
    const words = readWords(ROOT, 'fr')
    const { document } = page('fr')
    const centre = document.querySelector('[data-start-page] [data-start-centre]')
    expect(centre?.querySelector('h1')?.textContent).toBe(words.about.title)
    expect(centre?.querySelector('[data-tips]')).not.toBeNull()
    expect(centre?.querySelector('[data-start-loading]')).not.toBeNull()
    // The header's line with the menu bar's titles as the editor loads with them, the status line.
    const chrome = [...document.querySelectorAll('[data-start-chrome]')]
    expect(chrome.map(part => part.getAttribute('aria-hidden'))).toContain('true')
    const titles = [...document.querySelectorAll('header[data-start-chrome] div > span')]
    // The titles the editor's own bar shows with no project (`shownMenus`), in French.
    expect(titles.map(title => title.textContent)).toEqual([
      'Trillion3D',
      'Fichier',
      'Édition',
      'Fenêtre',
      'Outils',
      'Construire',
      'Aide',
    ])
    const footer = document.querySelector('footer[data-start-chrome]')?.textContent ?? ''
    for (const word of [words.frame.content, words.frame.log, words.frame.noProject])
      expect(footer).toContain(word)
  })

  it.each(LANGUAGES.map(({ code }) => code))(
    'names the %s page’s own address, and every other language’s',
    code => {
      const { document } = page(code)
      expect(document.querySelector('link[rel=canonical]')?.getAttribute('href')).toBe(
        pageUrl(code),
      )
      expect(document.querySelector('meta[property="og:url"]')?.getAttribute('content')).toBe(
        pageUrl(code),
      )
      const alternates = [...document.querySelectorAll('link[rel=alternate][hreflang]')].map(
        link => [link.getAttribute('hreflang'), link.getAttribute('href')],
      )
      expect(alternates).toEqual([
        ...LANGUAGES.map(language => [language.code, pageUrl(language.code)]),
        ['x-default', EDITOR_URL],
      ])
      expect(linkedPage(document)).toMatchObject({
        url: pageUrl(code),
        '@id': `${pageUrl(code)}#page`,
        inLanguage: code,
      })
    },
  )

  it('gives each language its own title and description, English keeping the root’s', () => {
    const english = page('en').document
    expect(english.title).toBe(new DOMParser().parseFromString(INDEX, 'text/html').title)
    for (const { code } of LANGUAGES.filter(language => language.code !== 'en')) {
      const words = readWords(ROOT, code)
      const { document } = page(code)
      expect(document.title, code).toBe(words.about.title)
      expect(document.querySelector('meta[name=description]')?.getAttribute('content')).toBe(
        words.about.what,
      )
      expect(document.querySelector('meta[property="og:title"]')?.getAttribute('content')).toBe(
        words.about.title,
      )
      expect(linkedPage(document)).toMatchObject({ name: words.about.title })
    }
  })

  it('sends each reader to the engine’s site in the page’s language', () => {
    expect(page('fr').document.querySelector('a.link')?.getAttribute('href')).toBe(
      'https://www.trillion3d.com/fr/',
    )
    expect(page('en').document.querySelector('a.link')?.getAttribute('href')).toBe(
      'https://www.trillion3d.com/',
    )
  })

  it('lets the head’s early script, which cannot import the list, know every language', () => {
    const codes = /var codes = '([^']*)'/.exec(INDEX)?.[1]?.split(' ') ?? []
    expect(codes.sort()).toEqual(LANGUAGES.map(({ code }) => code).sort())
  })

  it('reads a key a built language lacks in French, as the editor does, and never for French', () => {
    const root = mkdtempSync(join(tmpdir(), 'language-pages-'))
    try {
      for (const code of ['fr', 'de'])
        cpSync(join(ROOT, 'src/i18n', code), join(root, 'src/i18n', code), { recursive: true })
      const drop = (code: string) => {
        const file = join(root, 'src/i18n', code, 'common.json')
        // `as`: the bundle `common.json` holds, its `editorStart` an object of words.
        const bundle = JSON.parse(readFileSync(file, 'utf8')) as {
          editorStart: Record<string, unknown>
        }
        delete bundle.editorStart.engine
        writeFileSync(file, JSON.stringify(bundle))
      }
      drop('de')
      expect(readWords(root, 'de').step).toBe(readWords(ROOT, 'fr').step)
      drop('fr')
      expect(() => readWords(root, 'fr')).toThrow(/editorStart\.engine/)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('refuses a page whose head has moved, rather than serve it half translated', () => {
    const moved = INDEX.replace(/<meta\s+property="og:locale"[^>]*>/, '')
    expect(() => languagePage(moved, 'de', readWords(ROOT, 'de'))).toThrow(/og:locale/)
  })
})

describe('the sitemap', () => {
  it('lists every language’s page, each naming the others', () => {
    const sitemap = readFileSync(join(ROOT, 'public', 'sitemap.xml'), 'utf8')
    const document = new DOMParser().parseFromString(sitemap, 'application/xml')
    const pages = [...document.getElementsByTagName('loc')].map(loc => loc.textContent)
    expect(pages).toEqual(LANGUAGES.map(({ code }) => pageUrl(code)))
    for (const url of document.getElementsByTagName('url'))
      expect(url.getElementsByTagName('xhtml:link')).toHaveLength(LANGUAGES.length + 1)
  })
})
