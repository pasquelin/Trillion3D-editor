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
 */
export function EditorAbout() {
  const { t, i18n } = useTranslation()
  const language = i18n.resolvedLanguage ?? 'en'
  // The sentence places the link, with its own language's colon (« Trillion3D : » in French).
  const [before, after = ''] = t('editorAbout.learnRest', { link: LINK }).split(LINK)
  return (
    <section className="text-muted max-w-prose space-y-2 px-4 pb-6 text-start text-xs leading-relaxed">
      <h1 className="text-base-content text-sm font-semibold">{t('editorAbout.title')}</h1>
      <p>{t('editorAbout.what')}</p>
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
    </section>
  )
}
