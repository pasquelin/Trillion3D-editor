import { mdiFolderSearchOutline } from '@mdi/js'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CREDIT_UNIT } from '@shared/domain/credits'
import type { Job } from '@shared/domain/job'
import { TONE_TEXT, type StatusTone } from '@/components/styles'
import { ToolButton } from '@/components/ToolButton'
import { runAction } from '@/core/actions/registry'
import { failureMessageKey } from '@/services/failureMessage'
import { cn } from '@/helpers/cn'
import { formatUnits } from '@/helpers/format'
import { HINT_TOP, TIP_LEFT } from '@/helpers/tooltip'
import { useProjectStore } from '@/stores/project'

const toned = (tone: StatusTone): string => cn(TONE_TEXT[tone], 'text-tiny')

/**
 * Where a finished job's files went, and the way to them: the Content Browser moves on this press
 * alone, a generation having ended while the person works on something else. A file moved or thrown
 * away since is said here rather than in the Output Log, where nobody is looking.
 */
function JobRowFiles({ job }: { job: Job }) {
  const { t } = useTranslation()
  const project = useProjectStore(state => state.record?.id)
  const [gone, setGone] = useState(false)
  const [first] = job.assetIds

  // Another project's paths name nothing here, or another file.
  if (job.status !== 'succeeded' || !first || job.projectPath !== project) return null

  return (
    <div className="flex items-center gap-1">
      <span
        {...HINT_TOP(job.assetIds.join('\n'))}
        className={cn(toned('muted'), 'min-w-0 flex-1 truncate')}
      >
        {t(gone ? 'jobs.fileGone' : 'jobs.filed', { count: job.assetIds.length, path: first })}
      </span>
      <ToolButton
        icon={mdiFolderSearchOutline}
        label={t('fileInfo.reveal')}
        description={t('fileInfo.revealHint')}
        tooltip={TIP_LEFT}
        variant="header"
        onClick={() => {
          void runAction('files.reveal', { path: first }, 'ui').then(({ ok }) => setGone(!ok))
        }}
      />
    </div>
  )
}

/** Under a job: where its files went, and why it failed, what its runner said, or what it cost. */
export function JobRowDetail({ job }: { job: Job }) {
  return (
    <>
      <JobRowFiles job={job} />
      <JobRowWords job={job} />
    </>
  )
}

function JobRowWords({ job }: { job: Job }) {
  const { t, i18n } = useTranslation()

  if (job.error) {
    return (
      <span role="alert" className={toned('danger')}>
        {t(failureMessageKey(job.error))}
      </span>
    )
  }

  if (job.note) {
    const { labelKey, params, tone = 'muted' } = job.note
    const holes = Object.fromEntries(
      Object.entries(params ?? {}).map(([hole, key]): [string, string] => [hole, t(key)]),
    )
    return <span className={toned(tone)}>{t(labelKey, { replace: holes })}</span>
  }

  if (job.cost === undefined) return null

  const units = formatUnits(job.cost, i18n.language)
  return (
    <span className={toned('muted')}>
      {t(job.costUnit === CREDIT_UNIT ? 'accounts.credits.unit' : 'units.creative', { units })}
    </span>
  )
}
