import { mdiCubeOutline, mdiFolderMultipleOutline, mdiTextBoxOutline } from '@mdi/js'
import { isSupportedLanguage } from '../../shared/i18n/languages.ts'
import { START_TIPS, TIP_PICTURE, tipPicture } from './startTips.ts'

/**
 * The start page's look, worn twice: by the page as it is served, before any script runs
 * (`renderStartPage`, written into each language's page by `scripts/language-pages.ts`), and by the
 * editor's own centre that replaces it (`EditorStartScreen`). One set of classes for both, so the
 * one gives way to the other on the same colour, every part in the same place.
 *
 * The served page draws the editor's frame round it, empty and greyed — the header's line, the
 * rails, the status line — at the chassis' own sizes (`@pasquelin/panels`, `Header`, `Footer`),
 * so the centre it holds is the editor's to the pixel. The rails' icons are left to the editor:
 * the person may have moved them, which only the editor reads.
 *
 * Narrow, one column: the heading, the tip, the loading, then what the editor is. Wide, two: the
 * words and the loading on one side, the tip on the other, what follows under both.
 */
export const START_LOOK = {
  /** The editor's centre while it is held (`editorHeld`): over the documents, in their place. */
  cover: 'bg-panel absolute inset-0 overflow-y-auto',
  /** The served page's frame: the chassis' root (`.pnl-root`), over the whole window. */
  frame: 'bg-chassis text-text text-body fixed inset-0 flex flex-col',
  /** `Header`'s line, its menu bar (`MenuBar`) and one title of it, greyed as while it loads. */
  header:
    'flex h-[calc(var(--sc-title-bar)+var(--sc-gutter))] shrink-0 items-center ps-[calc((var(--sc-rail)-var(--sc-rail-button))/2)] pt-(--sc-gutter)',
  menus: '-ms-1 flex min-w-0 items-center gap-0.5 overflow-hidden',
  // Each title wears one ink and one size, never two: the page served merges no classes.
  menu: 'flex h-(--sc-control) shrink-0 items-center rounded-(--radius-sc-md) pe-2.5 opacity-40',
  brand: 'text-text ps-1 text-base font-bold',
  menuWord: 'text-muted text-body ps-2.5',
  /** The chassis' middle (`.pnl-middle`), a rail (`.pnl-rail`) and the columns between. */
  middle: 'flex min-h-0 flex-1',
  rail: 'w-(--sc-rail) shrink-0',
  columns: 'flex min-w-0 flex-1 flex-col py-(--sc-gutter)',
  /** The centre's card (`.pnl-surface`), the start page scrolling in it. */
  centre: 'bg-panel min-h-0 flex-1 overflow-y-auto rounded-(--radius-sc-lg)',
  /** `Footer`'s line and a drawer's button of it (`StatusBar`), greyed as while it loads. */
  footer:
    'text-muted text-tiny relative flex shrink-0 items-center gap-3 overflow-x-clip px-(--sc-rail-inset) pt-0 pb-(--sc-gutter)',
  footerStart: 'flex shrink-0 items-center gap-3',
  drawer:
    '-my-(--sc-gutter) flex h-(--sc-control) min-w-(--sc-control) items-center justify-center gap-1.5 opacity-40',
  layout:
    'mx-auto grid min-h-full w-full max-w-6xl 2xl:max-w-7xl content-center items-center justify-items-center gap-x-12 gap-y-5 p-4 sm:p-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]',
  headline:
    'text-base-content max-w-2xl text-center text-lg font-semibold text-balance lg:col-start-1 lg:row-start-1 lg:self-end',
  /**
   * Where the tips stand, and the known projects over them once the editor has loaded with none
   * open (`EditorAbout`): one place, the card's size, so the one fades into the other.
   */
  // `min-w-0`: a grid item sizes itself on its content's widest otherwise, and the row of tips is
  // every tip wide.
  cardPlace:
    'relative w-full max-w-2xl min-w-0 lg:col-start-2 lg:row-span-3 lg:row-start-1 lg:max-w-none',
  card: 'bg-surface border-border w-full overflow-hidden rounded-(--radius-sc-md) border',
  /** The known projects over the card, at its size (`EditorAbout`). */
  projects: 'absolute inset-0 flex flex-col',
  /**
   * The tips' card and the projects trade places in a fade as long as the editor's own
   * (`EditorStartScreen`), at once for a reader who asked for less motion. The projects fade in
   * from their first frame (`fadeIn`); never the tips, drawn over the same served tips.
   */
  fade: 'motion-safe:transition-opacity motion-safe:duration-300',
  fadeIn: 'motion-safe:starting:opacity-0',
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
  /**
   * The loading's place: one size whatever it holds, the loading or the ways to a project
   * (`NoProject`), the one fading into the other in it, layer over layer (`layer`), each centred:
   * nothing round it moves. The room under a layer is for the loading's way out, hung below it
   * once it is offered (`EmptyState`). Taller on a narrow screen, where the two ways to a project
   * stand one under the other.
   */
  loading: 'relative h-72 w-full max-w-80 sm:h-60 lg:col-start-1 lg:row-start-3 lg:self-start',
  layer: 'absolute inset-x-0 top-0 bottom-4',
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
  /**
   * The frame's words: the menu bar's titles with no project (`menus.json`), the status line's
   * two drawers (`panels.content`, `panels.log`) and what it says with no project.
   */
  frame: { menus: string[]; content: string; log: string; noProject: string }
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
  return `<div class="${START_LOOK.cardPlace}"><section class="${START_LOOK.card}">
<div class="${START_LOOK.slides}" data-tips>
${slides.join('\n')}
</div>
<script>
{const row=document.currentScript.previousElementSibling;row.prepend(row.children[Math.floor(Math.random()*row.children.length)])}
</script>
<div class="${START_LOOK.dots}" data-tip-dots aria-hidden="true">${dots.join('')}</div>
</section></div>`
}

/**
 * The loading as `EmptyState` draws it for a wait that holds its place (`live`): the cube, the
 * sentence, the step, and the bar's room, empty until the editor counts.
 */
function loadingMarkup(words: StartPageWords): string {
  return `<div class="${START_LOOK.loading}" data-start-loading><div class="${START_LOOK.layer}">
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
</div></div>`
}

/** A glyph as `UiIcon` draws it, at `size` px. */
const glyph = (path: string, size: number): string =>
  `<svg viewBox="0 0 24 24" style="width:${size}px;height:${size}px" aria-hidden="true"><path d="${path}" style="fill:currentColor"></path></svg>`

/**
 * The editor's frame round the centre, greyed as while it loads: the header's line with the menu
 * bar's titles, the rails, the status line with its drawers. Inert, out of a reader's way: the
 * editor draws its own over it.
 */
function frameMarkup(words: StartPageWords, centre: string): string {
  const [brand = '', ...menus] = words.frame.menus
  const titles = [
    `<span class="${START_LOOK.menu} ${START_LOOK.brand}">${escape(brand)}</span>`,
    ...menus.map(
      menu => `<span class="${START_LOOK.menu} ${START_LOOK.menuWord}">${escape(menu)}</span>`,
    ),
  ]
  const drawer = (icon: string, word: string) =>
    `<span class="${START_LOOK.drawer}">${glyph(icon, 12)}${escape(word)}</span>`
  return `<div class="${START_LOOK.frame}" data-start-page>
<header class="${START_LOOK.header}" data-start-chrome aria-hidden="true"><div class="${START_LOOK.menus}">${titles.join('')}</div></header>
<div class="${START_LOOK.middle}">
<div class="${START_LOOK.rail}" data-start-chrome></div>
<div class="${START_LOOK.columns}"><div class="${START_LOOK.centre}" data-start-centre>
${centre}
</div></div>
<div class="${START_LOOK.rail}" data-start-chrome></div>
</div>
<footer class="${START_LOOK.footer}" data-start-chrome aria-hidden="true"><span class="${START_LOOK.footerStart}">${drawer(mdiFolderMultipleOutline, words.frame.content)}${drawer(mdiTextBoxOutline, words.frame.log)}</span><span class="truncate">${escape(words.frame.noProject)}</span></footer>
</div>`
}

/**
 * The page of one language as it is served, inside `#root`: the editor's frame (`frameMarkup`)
 * round the start page's look, with every word of it — what the editor is, and every tip —
 * readable with no script, by a reader as by a search engine. The editor replaces it with its own,
 * which says the same in the same place.
 */
export function renderStartPage(words: StartPageWords, language: string): string {
  const [before = '', after = ''] = words.about.learnRest.split('{{link}}')
  return frameMarkup(
    words,
    `<div class="${START_LOOK.layout}">
<h1 class="${START_LOOK.headline}">${escape(words.about.title)}</h1>
${tipsMarkup(words)}
${loadingMarkup(words)}
<p class="${START_LOOK.what}">${escape(words.about.what)}</p>
<div class="${START_LOOK.more}">
<p>${escape(words.about.engine)}</p>
<p>${escape(words.about.browser)}</p>
<p>${escape(before)}<a class="link" href="${engineSite(language)}" target="_blank" rel="noopener">${escape(words.about.learn)}</a>${escape(after)}</p>
</div>
</div>`,
  )
}
