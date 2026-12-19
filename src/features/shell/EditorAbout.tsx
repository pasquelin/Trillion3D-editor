import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { engineSite, START_LOOK } from './startPage'

/** Where the link goes in its sentence: a character no translation writes. */
const LINK = '\u0000'

/**
 * The rest of what the editor is, in three short columns under a rule; one column on a narrow
 * screen: the engine, the browser, and the way to learn the engine, on its site in the reader's
 * language. Said under the start screen too, as the page served before it says it.
 */
export function AboutMore() {
  const { t, i18n } = useTranslation()
  // The sentence places the link, with its own language's colon (« Trillion3D : » in French).
  const [before, after = ''] = t('editorAbout.learnRest', { link: LINK }).split(LINK)
  return (
    <div className={START_LOOK.more}>
      <p>{t('editorAbout.engine')}</p>
      <p>{t('editorAbout.browser')}</p>
      <p>
        {before}
        <a
          className="link"
          href={engineSite(i18n.resolvedLanguage ?? 'en')}
          target="_blank"
          rel="noopener"
        >
          {t('editorAbout.learn')}
        </a>
        {after}
      </p>
    </div>
  )
}

/**
 * What the editor is, said on its start screen with no project open: the page's heading and the
 * words a search engine shows of it, there for everyone to read — never text only a crawler sees.
 * Short enough to sit in the middle of the centre, under the content browser too: the heading and
 * what the editor does beside the ways to a project (`children`), the rest under a rule
 * (`AboutMore`).
 */
export function EditorAbout({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  return (
    <section className="flex w-full max-w-4xl flex-col items-center gap-3 px-4 py-2 text-center">
      <div className="grid w-full items-center gap-x-10 gap-y-2 md:grid-cols-2">
        <div className="flex flex-col gap-3 md:text-start">
          <h1 className="text-base-content text-lg font-semibold text-balance">
            {t('editorAbout.title')}
          </h1>
          <p className="text-muted text-sm leading-relaxed text-pretty">{t('editorAbout.what')}</p>
        </div>
        {children}
      </div>
      <AboutMore />
    </section>
  )
}
