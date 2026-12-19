import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { isSupportedLanguage } from '@shared/i18n/languages'

/**
 * The engine's site, in the reader's language: the portal speaks the same 15; English for the
 * pseudo-locale.
 */
const SITE = 'https://www.trillion3d.com/'

/** Where the link goes in its sentence: a character no translation writes. */
const LINK = '\u0000'

/**
 * What the editor is, said on its start screen with no project open: the page's heading and the
 * words a search engine shows of it, there for everyone to read — never text only a crawler sees.
 * Short enough to sit in the middle of the centre, under the content browser too: the heading and
 * what the editor does beside the ways to a project (`children`), the rest in three short columns
 * under a rule; one column on a narrow screen.
 */
export function EditorAbout({ children }: { children: ReactNode }) {
  const { t, i18n } = useTranslation()
  const language = i18n.resolvedLanguage ?? 'en'
  // The sentence places the link, with its own language's colon (« Trillion3D : » in French).
  const [before, after = ''] = t('editorAbout.learnRest', { link: LINK }).split(LINK)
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
      <div className="text-muted border-border grid w-full gap-4 border-t pt-4 text-xs leading-relaxed text-pretty md:grid-cols-3 md:text-start">
        <p>{t('editorAbout.engine')}</p>
        <p>{t('editorAbout.browser')}</p>
        <p>
          {before}
          <a
            className="link"
            href={isSupportedLanguage(language) && language !== 'en' ? `${SITE}${language}/` : SITE}
            target="_blank"
            rel="noopener"
          >
            {t('editorAbout.learn')}
          </a>
          {after}
        </p>
      </div>
    </section>
  )
}
