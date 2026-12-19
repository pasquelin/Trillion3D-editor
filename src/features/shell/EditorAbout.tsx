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
 * One centred column: the heading, what the editor does, the ways to a project (`children`), then
 * the rest in smaller words under a rule — no block wider than the others to tip the page.
 */
export function EditorAbout({ children }: { children: ReactNode }) {
  const { t, i18n } = useTranslation()
  const language = i18n.resolvedLanguage ?? 'en'
  // The sentence places the link, with its own language's colon (« Trillion3D : » in French).
  const [before, after = ''] = t('editorAbout.learnRest', { link: LINK }).split(LINK)
  return (
    <section className="flex max-w-xl flex-col items-center gap-4 px-4 py-6 text-center">
      <h1 className="text-base-content text-lg font-semibold text-balance">
        {t('editorAbout.title')}
      </h1>
      <p className="text-muted text-sm leading-relaxed text-pretty">{t('editorAbout.what')}</p>
      {children}
      <div className="text-muted border-border space-y-2 border-t pt-4 text-xs leading-relaxed text-pretty">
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
