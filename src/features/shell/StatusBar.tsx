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
import { Footer } from './Footer'
import { JobsStatus } from './JobsStatus'
import { panelSpec, type PanelId } from './panels'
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

  return (
    <Footer
      start={
        <>
          <DrawerButton panel="content" />
          <DrawerButton panel="log" />
        </>
      }
      left={
        record
          ? `${t(record.storage === 'opfs' ? 'project.inBrowser' : 'project.onDisk')} · ${path ?? t('common.noLevel')}`
          : t('common.noProject')
      }
      right={
        <>
          {path && <span>{t('status.actors', { count: actors, selected })}</span>}
          <BridgeStatus />
          <JobsStatus />
          <TasksStatus />
          <ActivityStatus />
        </>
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

  return (
    <button
      type="button"
      aria-pressed={shown}
      {...HINT_TOP(t(spec.hint))}
      // The line never fills a button: the one in force only takes the text's ink.
      className={cn(STATUS_BUTTON, shown && 'text-text')}
      onClick={() => toggle(panel)}
    >
      <UiIcon path={spec.icon} size={12} />
      {t(spec.title)}
    </button>
  )
}
