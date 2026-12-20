import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Projects } from '@/features/project/components/Project/Projects'
import { cn } from '@/helpers/cn'
import { engineSite, START_LOOK } from './startPage'
import { StartScreenTips } from './StartScreenTips'

/** Where the link goes in its sentence: a character no translation writes. */
const LINK = '\u0000'

/**
 * The rest of what the editor is, in three short columns under a rule; one column on a narrow
 * screen: the engine, the browser, and the way to learn the engine, on its site in the reader's
 * language. Said under the start screen too, as the page served before it says it.
 */
function AboutMore() {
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
 * What the editor is, in the start screen's look (`START_LOOK`): its heading, a tip of the editor
 * turning every few seconds (`StartScreenTips`), what it does, and the rest under a rule
 * (`AboutMore`). `children` take the loading's place: the loading itself while the editor starts
 * (`EditorStartScreen`), the ways to a project once it stands with none open (`DocumentsIdle`) —
 * so the one screen gives way to the other with nothing moved but that place. The page's heading
 * and the words a search engine shows, there for everyone to read.
 *
 * `projects`: the projects this browser knows take the tips' place, at the card's size, the card
 * fading out as they fade in (`START_LOOK.fade`) — the editor loaded with none open, and some to
 * open. The editor's own list (`Projects`): a click opens one.
 */
export function EditorAbout({
  children,
  projects = false,
}: {
  children: ReactNode
  projects?: boolean
}) {
  const { t } = useTranslation()
  return (
    <div className={START_LOOK.layout}>
      <h1 className={START_LOOK.headline}>{t('editorAbout.title')}</h1>
      <div className={START_LOOK.cardPlace}>
        <StartScreenTips faded={projects} />
        {projects && (
          <div
            className={cn(START_LOOK.card, START_LOOK.projects, START_LOOK.fade, START_LOOK.fadeIn)}
          >
            <Projects />
          </div>
        )}
      </div>
      <div className={START_LOOK.loading} data-start-loading>
        {children}
      </div>
      <p className={START_LOOK.what}>{t('editorAbout.what')}</p>
      <AboutMore />
    </div>
  )
}
