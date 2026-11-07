import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { STATUS_FLYOUT_LIST } from '@/components/panelStyles'
import { ProgressRow } from '@/components/ProgressRow'
import { StatusFlyout } from '@/components/StatusFlyout'
import { StatusProgressFace } from '@/components/StatusProgressFace'
import { act } from '@/core/actions/registry'
import { formatPercent } from '@/helpers/format'
import { useTasks } from '@/stores/tasks'

/**
 * The long work the editor has in hand — AI Desktop Studio's `TasksStatus`: writing files out.
 * Readable from every view, and, unlike a generation, stoppable from there too.
 */
export function TasksStatus() {
  const { t, i18n } = useTranslation()
  const running = useTasks(state => state.running)

  // Derived here rather than in a selector: `Object.values` allocates, and a store selector that
  // hands back a new array every call re-renders on every snapshot React takes.
  const rows = useMemo(() => Object.values(running), [running])

  // Silent when there is nothing to say. Nothing outlives a run either: whoever asked for the work
  // says how it ended, and it shows in the activity list.
  if (rows.length === 0) return null

  const ratio = rows.reduce((sum, row) => sum + row.ratio, 0) / rows.length
  const label = t('tasks.running', { count: rows.length })

  return (
    <StatusFlyout
      label={t('tasks.open')}
      hint={t('tasks.openHint')}
      face={<StatusProgressFace label={label} ratio={ratio} />}
      panel={
        <ul className={STATUS_FLYOUT_LIST}>
          {rows.map(row => (
            <ProgressRow
              key={row.id}
              label={row.label}
              ratio={row.ratio}
              status={formatPercent(row.ratio, i18n.language)}
              cancel={{
                label: t('tasks.cancel'),
                // The action an agent calls too: a stop is no reach of the status line alone.
                onClick: () => act('task.cancelLocalTask', { taskId: row.id }, 'ui'),
              }}
            />
          ))}
        </ul>
      }
    />
  )
}
