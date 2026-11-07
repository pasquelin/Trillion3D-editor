import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { runningJobs, type Job } from '@shared/domain/job'
import { STATUS_FLYOUT_LIST } from '@/components/panelStyles'
import { StatusFlyout } from '@/components/StatusFlyout'
import { StatusProgressFace } from '@/components/StatusProgressFace'
import { Jobs } from '@/features/generation/components/Jobs'
import { useJobs } from '@/stores/jobs'

type Summary = { count: number; ratio: number; failed: number; succeeded: number }

function summarize(jobs: readonly Job[]): Summary {
  const running = runningJobs(jobs)
  const total = running.reduce((sum, job) => sum + job.progress, 0)
  return {
    count: running.length,
    ratio: running.length ? total / running.length : 0,
    failed: jobs.filter(job => job.status === 'failed').length,
    succeeded: jobs.filter(job => job.status === 'succeeded').length,
  }
}

/**
 * Generations, in the status line rather than in a panel of their own — ported from AI Desktop
 * Studio. A generation is minutes of waiting the user spends elsewhere: it has to be readable from
 * every mode, and the full list is one click away.
 */
export function JobsStatus() {
  const { t } = useTranslation()
  const jobs = useJobs(state => state.jobs)

  const { count, ratio, failed, succeeded } = useMemo(() => summarize(jobs), [jobs])

  // Silent when there is nothing to say. A failure outlives the run it belongs to, and so does a
  // success here: its files were only filed, and this is the way back to where they went.
  if (!count && !failed && !succeeded) return null

  const label = count
    ? t('jobs.running', { count })
    : failed
      ? t('jobs.failed', { count: failed })
      : t('jobs.finished', { count: succeeded })

  return (
    <StatusFlyout
      label={t('jobs.open')}
      hint={t('jobs.openHint')}
      face={<StatusProgressFace label={label} ratio={count > 0 ? ratio : undefined} />}
      panel={
        <div className={STATUS_FLYOUT_LIST}>
          <Jobs />
        </div>
      }
    />
  )
}
