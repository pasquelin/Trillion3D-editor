import { usePanels } from '@pasquelin/panels'
import { useTranslation } from 'react-i18next'
import { STATUS_BUTTON } from '@/components/styles'
import { UiIcon } from '@/components/UiIcon'
import { cn } from '@/helpers/cn'
import { HINT_TOP } from '@/helpers/tooltip'
import { ActivityStatus } from '@/features/log/ActivityStatus'
import { useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { BridgeStatus } from './BridgeStatus'
import { useEditorHeld } from './editorHeld'
import { Footer } from './Footer'
import { JobsStatus } from './JobsStatus'
import { panelHeldHintKey, panelSpec, type PanelId } from './panels'
import { TasksStatus } from './TasksStatus'

/**
 * The status bar on the studio's `Footer`: the Content Browser and Output Log drawers ahead of
 * where the level lives, and on the right its counts and the AI connection.
 */
export function StatusBar() {
  const { t } = useTranslation()
  const record = useProjectStore(state => state.record)
  const path = useLevelStore(state => state.path)
  const actors = useLevelStore(state => state.level?.actors.length ?? 0)
  const selected = useLevelStore(state => state.selection.length)
  const starting = useEditorHeld() === 'starting'
  // The project's own words wait until the editor has loaded, as the header's do (`Header`).
  const shown = starting ? null : record

  return (
    <Footer
      start={
        <>
          <DrawerButton panel="content" />
          <DrawerButton panel="log" />
        </>
      }
      left={
        shown
          ? `${t(shown.storage === 'opfs' ? 'project.inBrowser' : 'project.onDisk')} · ${path ?? t('common.noLevel')}`
          : t('common.noProject')
      }
      right={
        // Greyed and out of reach while the editor loads, as every control is: each opens a window
        // or a panel of an editor not there yet.
        <span className={cn('flex items-center gap-3', starting && 'opacity-40')} inert={starting}>
          {shown && path && <span>{t('status.actors', { count: actors, selected })}</span>}
          <BridgeStatus />
          <JobsStatus />
          <TasksStatus />
          <ActivityStatus />
        </span>
      }
    />
  )
}

/** A panel of the bottom band, put up or away from the line: a drawer. */
function DrawerButton({ panel }: { panel: PanelId }) {
  const { t } = useTranslation()
  const { toggle, isShown } = usePanels<PanelId>()
  const shown = isShown(panel)
  const spec = panelSpec(panel)
  // Greyed while the editor is held, as the rail's icons are: no panel opens then — the Output
  // Log aside, with no project, where why the last one did not reopen is said.
  const heldKey = panelHeldHintKey(panel, useEditorHeld())

  return (
    <button
      type="button"
      aria-pressed={shown}
      aria-disabled={heldKey !== null || undefined}
      {...HINT_TOP(t(heldKey ?? spec.hint))}
      // The line never fills a button: the one in force only takes the text's ink.
      className={cn(
        STATUS_BUTTON,
        shown && 'text-text',
        'aria-disabled:hover:text-muted aria-disabled:cursor-not-allowed aria-disabled:opacity-40',
      )}
      onClick={() => heldKey === null && toggle(panel)}
    >
      <UiIcon path={spec.icon} size={12} />
      {t(spec.title)}
    </button>
  )
}
