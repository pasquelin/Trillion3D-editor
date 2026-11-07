import { memo } from 'react'
import { useTranslation } from 'react-i18next'
import { isFinished, type Job } from '@shared/domain/job'
import { ProgressRow } from '@/components/ProgressRow'
import type { StatusTone } from '@/components/styles'
import { act } from '@/core/actions/registry'
import { JobRowDetail } from './JobRowDetail'

const STATUS_TONE: Record<Job['status'], StatusTone> = {
  queued: 'muted',
  running: 'accent',
  succeeded: 'success',
  failed: 'danger',
  cancelled: 'muted',
}

/** One generation: its model, how far it got, the way to stop it, and what it cost or why it failed. */
export const JobRow = memo(function JobRow({ job }: { job: Job }) {
  const { t } = useTranslation()
  // One whose files are landing (`Job.landing`) has nothing left to stop. Otherwise only once it
  // has REACHED the service: one still waiting its turn in the studio's own queue has cost nothing
  // and stops here, whoever would have run it.
  const refusedBecause = job.landing
    ? t('jobs.cancelTooLate')
    : job.cancellable === false && job.status !== 'queued'
      ? t('jobs.cancelRefused')
      : undefined

  return (
    <ProgressRow
      label={job.label}
      // A queued job has nothing measured yet, and an empty bar reads as a run stuck at zero.
      ratio={job.status === 'running' ? job.progress : undefined}
      status={t(`jobs.status.${job.status}`)}
      tone={STATUS_TONE[job.status]}
      cancel={
        isFinished(job.status)
          ? undefined
          : {
              label: t('jobs.cancel'),
              onClick: () => act('job.cancelCloudGeneration', { jobId: job.id }),
              ...(refusedBecause === undefined ? {} : { refusedBecause }),
            }
      }
      detail={<JobRowDetail job={job} />}
    />
  )
})
