import { mdiCubeOutline } from '@mdi/js'
import { isSupportedLanguage } from '../../shared/i18n/languages.ts'
import { START_TIPS, TIP_PICTURE, tipPicture } from './startTips.ts'

/**
 * The start screen's look, worn twice: by the page as it is served, before any script runs
 * (`renderStartPage`, written into each language's page by `scripts/language-pages.ts`), and by the
 * editor's own screen that replaces it (`EditorStartScreen`). One set of classes for both, so the
 * one gives way to the other on the same colour, every part in the same place.
 *
 * Narrow, one column: the heading, the tip, the loading, then what the editor is. Wide, two: the
 * words and the loading on one side, the tip on the other, what follows under both.
 */
export const START_LOOK = {
  screen: 'bg-panel fixed inset-0 z-50 overflow-y-auto',
  layout:
    'mx-auto grid min-h-full w-full max-w-6xl 2xl:max-w-7xl content-center items-center justify-items-center gap-x-12 gap-y-5 p-4 sm:p-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]',
  headline:
    'text-base-content max-w-2xl text-center text-lg font-semibold text-balance lg:col-start-1 lg:row-start-1 lg:self-end',
  card: 'bg-surface border-border w-full max-w-2xl overflow-hidden rounded-(--radius-sc-md) border lg:col-start-2 lg:row-span-3 lg:row-start-1 lg:max-w-none',
  slides: 'flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain [scrollbar-width:none]',
  slide: 'flex w-full shrink-0 snap-start snap-always flex-col',
  picture: 'bg-elevated aspect-video w-full object-cover',
  words: 'flex flex-col gap-1 px-4 pt-3 pb-1 text-start',
  tipHeading: 'text-base-content text-sm font-semibold',
  tipBody: 'text-muted text-xs leading-relaxed text-pretty',
  dots: 'flex flex-wrap justify-center px-3 pb-2',
  // The editor's own tool button (`ToolButton`) made small: one dot per tip fits 360 px.
  dot: 'inline-flex size-3 items-center justify-center rounded-full p-0',
  // A dot's colour, one or the other: the page served draws them with no class merging.
  dotMark: 'size-1.5 rounded-full',
  dotMarkIdle: 'bg-border',
  dotMarkShown: 'bg-accent',
  // Room under the loading for its way out, hung below it once it is offered (`EmptyState`).
  loading: 'pb-4 lg:col-start-1 lg:row-start-3 lg:self-start',
  what: 'text-muted max-w-2xl text-center text-sm leading-relaxed text-pretty lg:col-start-1 lg:row-start-2',
  more: 'text-muted border-border grid w-full gap-4 border-t pt-4 text-xs leading-relaxed text-pretty md:grid-cols-3 md:text-start lg:col-span-2',
}

/** The engine's site: the portal speaks the same 15 languages; English for the pseudo-locale. */
const SITE = 'https://www.trillion3d.com/'

/** The engine's site in a language of the editor. */
export const engineSite = (language: string): string =>
  isSupportedLanguage(language) && language !== 'en' ? `${SITE}${language}/` : SITE

/** The words of the start page, in one language: read from its bundle by the build. */
export type StartPageWords = {
  about: {
    title: string
    what: string
    engine: string
    browser: string
    learn: string
    /** Holds `{{link}}`, where the link to the engine's site stands. */
    learnRest: string
  }
  /** The screen's sentence (`editorStart.title`) and the first step it names. */
  loading: string
  step: string
  tips: Record<string, { title: string; body: string }>
}

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}

const escape = (text: string): string => text.replace(/[&<>"']/g, mark => ESCAPES[mark] ?? mark)

/**
 * The tips as the page shows them before the editor draws: every one in the page, in a row that
 * scrolls, the first in view. The script after the row brings a tip drawn at random to its head
 * before the page is painted; the editor's own screen begins with that one (`firstTipShown`).
 */
function tipsMarkup(words: StartPageWords): string {
  const slides = START_TIPS.map(tip => {
    const said = words.tips[tip]
    if (!said) throw new Error(`The start page has no words for the tip ${tip}`)
    return `<article class="${START_LOOK.slide}" data-tip="${tip}">
<img class="${START_LOOK.picture}" src="${tipPicture(tip)}" width="${TIP_PICTURE.width}" height="${TIP_PICTURE.height}" alt="${escape(said.title)}" loading="lazy" decoding="async" />
<div class="${START_LOOK.words}"><h2 class="${START_LOOK.tipHeading}">${escape(said.title)}</h2><p class="${START_LOOK.tipBody}">${escape(said.body)}</p></div>
</article>`
  })
  const dots = START_TIPS.map(
    (_, index) =>
      `<span class="${START_LOOK.dot}"><span class="${START_LOOK.dotMark} ${index === 0 ? START_LOOK.dotMarkShown : START_LOOK.dotMarkIdle}"></span></span>`,
  )
  return `<section class="${START_LOOK.card}">
<div class="${START_LOOK.slides}" data-tips>
${slides.join('\n')}
</div>
<script>
{const row=document.currentScript.previousElementSibling;row.prepend(row.children[Math.floor(Math.random()*row.children.length)])}
</script>
<div class="${START_LOOK.dots}" data-tip-dots aria-hidden="true">${dots.join('')}</div>
</section>`
}

/**
 * The loading as `EmptyState` draws it for a wait that holds its place (`live`): the cube, the
 * sentence, the step, and the bar's room, empty until the editor counts.
 */
function loadingMarkup(words: StartPageWords): string {
  return `<div class="${START_LOOK.loading}" data-start-loading>
<div class="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
<div class="relative flex flex-col items-center gap-3">
<svg viewBox="0 0 24 24" style="width:32px;height:32px" class="text-muted/40" aria-hidden="true"><path d="${mdiCubeOutline}" style="fill:currentColor"></path></svg>
<div class="flex w-64 max-w-full flex-col items-center gap-1" role="status" aria-live="polite">
<p class="text-muted w-full max-w-56 text-xs leading-relaxed">${escape(words.loading)}</p>
<p class="text-muted text-tiny w-full max-w-64 leading-relaxed first-letter:uppercase">${escape(words.step)}</p>
</div>
<div class="invisible flex w-40 flex-col items-center gap-1.5" aria-hidden="true">
<div class="bg-surface h-1 w-full overflow-hidden rounded-(--radius-sc-sm)"></div>
<span class="text-muted text-tiny tabular-nums">&nbsp;</span>
</div>
</div>
</div>
</div>`
}

/**
 * The page of one language as it is served, inside `#root`: the start screen's look with every
 * word of it — what the editor is, and every tip — readable with no script, by a reader as by a
 * search engine. The editor replaces it with its own screen, which says the same.
 */
export function renderStartPage(words: StartPageWords, language: string): string {
  const [before = '', after = ''] = words.about.learnRest.split('{{link}}')
  return `<div class="${START_LOOK.screen}" data-start-page>
<div class="${START_LOOK.layout}">
<h1 class="${START_LOOK.headline}">${escape(words.about.title)}</h1>
${tipsMarkup(words)}
${loadingMarkup(words)}
<p class="${START_LOOK.what}">${escape(words.about.what)}</p>
<div class="${START_LOOK.more}">
<p>${escape(words.about.engine)}</p>
<p>${escape(words.about.browser)}</p>
<p>${escape(before)}<a class="link" href="${engineSite(language)}" target="_blank" rel="noopener">${escape(words.about.learn)}</a>${escape(after)}</p>
</div>
</div>
</div>`
}
