import { mdiCheck, mdiFolderOpenOutline, mdiFolderOutline } from '@mdi/js'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { UiIcon } from '@/components/UiIcon'
import { WindowButton } from '@/components/WindowButton'
import { WINDOW_CAPTION, WINDOW_GROUP_LABEL, WINDOW_ROW } from '@/components/windowStyles'
import { cn } from '@/helpers/cn'
import { timeAgo } from '@/helpers/relativeTime'
import { HINT_TOP } from '@/helpers/tooltip'
import type { ProjectRecord } from '@/stores/project'
import { canPickFolder } from '@/vfs/handleFs'

export type NewDocumentNoProjectProps = {
  /** Newest created first, the order the title bar's menu reads them in too. */
  recent: readonly ProjectRecord[]
  onNewProject: () => void
  onOpenProject: () => void
  onOpenRecent: (id: string) => void
  title?: string
  body?: string
  /** The open project, ticked: the project browser lists it among the others. */
  current?: string | null
  /** What a row offers at its end — the project browser's « remove » — or nothing. */
  rowAction?: (project: ProjectRecord) => ReactNode
}

/**
 * The pane with no project open: why nothing can be made yet, and the shelf that gets out of it
 * without closing this window. The project browser lays the same shelf, with its own heading.
 *
 * Each row says where the project lives and when it was last opened: the editor's projects have
 * no path to tell two of them apart, as ADS's folders do.
 */
export function NewDocumentNoProject({
  recent,
  onNewProject,
  onOpenProject,
  onOpenRecent,
  title,
  body,
  current = null,
  rowAction,
}: NewDocumentNoProjectProps) {
  const { t, i18n } = useTranslation()

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <h2 className="m-0 text-base font-semibold">{title ?? t('project.none')}</h2>
        <p className={cn(WINDOW_CAPTION, 'm-0')}>{body ?? t('documents.noProjectBody')}</p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <WindowButton {...HINT_TOP(t('project.newHint'))} onClick={onNewProject}>
          {t('project.create')}
        </WindowButton>
        {/* A folder of the disk is the only project not listed below, and only Chrome and Edge
            can open one: elsewhere the button would promise a picker that never comes. */}
        {canPickFolder() && (
          <WindowButton
            variant="secondary"
            {...HINT_TOP(t('project.openHint'))}
            onClick={onOpenProject}
          >
            <UiIcon path={mdiFolderOpenOutline} size={14} className="shrink-0" />
            {t('project.open')}
          </WindowButton>
        )}
      </div>

      {recent.length > 0 && (
        <div className="flex flex-col">
          <span className={WINDOW_GROUP_LABEL}>{t('documents.recentProjects')}</span>
          {recent.map(entry => {
            const open = entry.id === current
            const when = timeAgo(new Date(entry.opened).toISOString(), i18n.language)
            const where = t(entry.storage === 'opfs' ? 'project.inBrowser' : 'project.onDisk')
            return (
              <div key={entry.id} className={cn(WINDOW_ROW, 'items-center py-0')}>
                <button
                  type="button"
                  className="hover:bg-base-200 flex min-w-0 flex-1 items-center gap-2 px-2 py-3 text-start"
                  {...HINT_TOP(t(open ? 'project.currentHint' : 'project.useHint'))}
                  onClick={() => onOpenRecent(entry.id)}
                >
                  <UiIcon path={mdiFolderOutline} size={14} className="shrink-0" />
                  <span className="truncate">{entry.name}</span>
                  {open && <UiIcon path={mdiCheck} size={14} className="text-primary shrink-0" />}
                  <span className={cn(WINDOW_CAPTION, 'ms-auto shrink-0')}>
                    {when ? `${where} · ${t('project.opened', { when })}` : where}
                  </span>
                </button>
                {rowAction?.(entry)}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
