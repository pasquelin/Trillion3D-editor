import { mdiCog, mdiFullscreen, mdiFullscreenExit } from '@mdi/js'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { TITLE_BAR_LABEL, TONE_TEXT } from '@/components/styles'
import { ToolButton } from '@/components/ToolButton'
import { UiIcon } from '@/components/UiIcon'
import { KIND_ICON, KIND_INK } from '@/features/content/kindStyle'
import { cn } from '@/helpers/cn'
import { HINT_BOTTOM, TIP_LEFT } from '@/helpers/tooltip'
import { writeLog } from '@/stores/editor'
import {
  documentIn,
  isDocumentDirty,
  SCENE_DOCUMENT,
  scenePathOf,
  useLevelStore,
} from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { COMMANDS } from './commands'
import { useEditorHeld } from './editorHeld'
import { EngineReadout } from './EngineReadout'
import { MenuBar } from './MenuBar'
import { ProjectSelect } from './ProjectSelect'

/**
 * The window's top line: the menus on the left, the project and level on the right — the project
 * as ADS's title bar shows it, a select opening the others (`ProjectSelect`). The game's
 * transport is not here: as in AI Desktop Studio, whose title bar has none, it sits at the end of
 * the viewport's snap bar (`ViewportSnapPlay`). Everything else lives in exactly one menu.
 */
export function Header() {
  const { t } = useTranslation()
  const project = useProjectStore(state => state.project !== null)
  // The scene's, edited or waiting behind a model open as a scene.
  const levelName = useLevelStore(state => documentIn(state, SCENE_DOCUMENT)?.level?.name)
  const levelPath = useLevelStore(scenePathOf)
  const dirty = useLevelStore(state => isDocumentDirty(state, SCENE_DOCUMENT))
  // Greyed while the editor loads, as every control is; with no project, the settings stay.
  const starting = useEditorHeld() === 'starting'
  // The project's own readings wait until the editor has loaded: the line it loads with is the one
  // it shows with no project, so nothing on it moves as the one gives way to the other.
  const open = project && !starting

  return (
    // Centred on the band the eye sees: the panels start a gutter below the line, so the line
    // gives that gutter back at its top (the status bar does the same at its bottom).
    // On the columns below: the application's name starts on the rail buttons' left edge, half
    // the rail's margin in (its menu button opens 4 px before, `MenuBar`); at the other end, the
    // full-screen button stands over the right rail, a rail button's size and place, so the rail
    // reads as going up to it. Under the gutter, the band is ADS's whole title bar.
    <header className="flex h-[calc(var(--sc-title-bar)+var(--sc-gutter))] shrink-0 items-center ps-[calc((var(--sc-rail)-var(--sc-rail-button))/2)] pt-(--sc-gutter)">
      <div className="-ms-1 min-w-0">
        <MenuBar />
      </div>
      <div className="ms-auto flex min-w-0 items-center ps-2 pe-(--sc-gutter)">
        {open && <EngineReadout />}
        <ProjectSelect />
        {open && levelName && (
          // The scene wears its kind's glyph and colour, as in the Content Browser: a dash before
          // a bare name did not say what the name was.
          <span
            className={cn(TITLE_BAR_LABEL, 'ms-3')}
            {...HINT_BOTTOM(t('common.openSceneHint', { path: levelPath ?? levelName }))}
          >
            <UiIcon path={KIND_ICON.level} size={12} className={cn('shrink-0', KIND_INK.level)} />
            <span className="min-w-0 truncate">{levelName}</span>
            {dirty && (
              <span className={cn(TONE_TEXT.warning, 'ms-1')} aria-label={t('common.unsaved')}>
                ●
              </span>
            )}
          </span>
        )}
        {/* In sight, not only at the foot of a menu or behind ⌘, : the author looked for it. */}
        <ToolButton
          icon={mdiCog}
          label={t('settings.title')}
          description={t(starting ? 'editorStart.heldStarting' : 'commands.appSettings.help')}
          disabled={starting}
          tooltip={TIP_LEFT}
          variant="bar"
          className="ms-2"
          onClick={() => COMMANDS.projectSettings()}
        />
      </div>
      <span className="grid w-(--sc-rail) shrink-0 place-items-center">
        <FullscreenButton starting={starting} />
      </span>
    </header>
  )
}

/** The Keyboard Lock API, which lib.dom does not declare yet: Chromium only. */
type LockingNavigator = Navigator & { keyboard?: { lock?: (keys: string[]) => Promise<void> } }

/**
 * The page over the whole screen, as a desktop application fills it. Escape is the editor's own
 * key there (deselect, close a menu, leave a tool), so where the browser allows it the key is
 * locked: Chrome then asks for a long press of Escape to leave.
 */
function FullscreenButton({ starting }: { starting: boolean }) {
  const { t } = useTranslation()
  const [full, setFull] = useState(() => document.fullscreenElement !== null)
  useEffect(() => {
    const follow = () => setFull(document.fullscreenElement !== null)
    document.addEventListener('fullscreenchange', follow)
    return () => document.removeEventListener('fullscreenchange', follow)
  }, [])
  if (!document.fullscreenEnabled) return null

  const toggle = async () => {
    try {
      if (document.fullscreenElement) return await document.exitFullscreen()
      await document.documentElement.requestFullscreen()
      // `as`: the lock is a Chromium extension of Navigator that lib.dom does not type.
      await (navigator as LockingNavigator).keyboard?.lock?.(['Escape'])
    } catch (error) {
      writeLog('warn', 'shell', `Full screen refused: ${String(error)}`)
    }
  }

  return (
    <ToolButton
      icon={full ? mdiFullscreenExit : mdiFullscreen}
      label={t(full ? 'common.exitFullscreen' : 'common.fullscreen')}
      description={
        starting
          ? t('editorStart.heldStarting')
          : t(full ? 'common.exitFullscreenHint' : 'common.fullscreenHint')
      }
      disabled={starting}
      tooltip={TIP_LEFT}
      variant="bar"
      iconSize={22}
      // The rail's own button (`ShellButton`): the same size, corner and icon as those below it.
      className="size-(--sc-rail-button) rounded-(--radius-sc-md)"
      onClick={() => void toggle()}
    />
  )
}
