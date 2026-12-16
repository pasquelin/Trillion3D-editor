import { useTranslation } from 'react-i18next'

/** The engine's site, in the reader's language when it has one: the portal speaks the same 15. */
const SITE = 'https://www.trillion3d.com/'

/**
 * What the editor is, said on its start screen with no project open: the page's heading and the
 * words a search engine shows of it, there for everyone to read — never text only a crawler sees.
 */
export function EditorAbout() {
  const { t, i18n } = useTranslation()
  const language = i18n.resolvedLanguage ?? 'en'
  return (
    <section className="text-muted max-w-prose px-6 pb-6 text-start text-xs leading-relaxed">
      <h1 className="text-base-content mb-2 text-sm font-semibold">{t('editorAbout.title')}</h1>
      <p className="mb-2">{t('editorAbout.what')}</p>
      <p className="mb-2">{t('editorAbout.engine')}</p>
      <p className="mb-2">{t('editorAbout.browser')}</p>
      <p>
        <a
          className="link"
          href={language === 'en' ? SITE : `${SITE}${language}/`}
          target="_blank"
          rel="noopener"
        >
          {t('editorAbout.learn')}
        </a>
        {': '}
        {t('editorAbout.learnRest')}
      </p>
    </section>
  )
}
