import { mdiChevronDown, mdiChevronRight } from '@mdi/js'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { act } from '@/core/actions/registry'
import { ProgressBar } from '@/components/ProgressBar'
import { UiIcon } from '@/components/UiIcon'
import { WindowButton } from '@/components/WindowButton'
import { WindowFailure } from '@/components/WindowFailure'
import { WindowTag } from '@/components/WindowTag'
import { WINDOW_CAPTION, WINDOW_ROW } from '@/components/windowStyles'
import { cn } from '@/helpers/cn'
import { formatPercent, kept } from '@/helpers/format'
import { HINT_BOTTOM } from '@/helpers/tooltip'
import { useBytes } from '@/hooks/useBytes'
import { placedModel } from '@/model/compiledModel'
import { useLevelStore } from '@/stores/level'
import { basename } from '@/vfs/types'
import { isFinal, type CompileJob, type CompileJobState, type CompileLogLine } from './compileStore'

/**
 * AI Desktop Studio's job words (`jobs.status`) wherever a compile job is in a state a generation
 * has too; the three steps a generation does not have keep the compiler's own.
 */
const STATUS: Record<CompileJobState, string> = {
  reading: 'compile.ui.state.reading',
  uploading: 'compile.ui.state.uploading',
  queued: 'jobs.status.queued',
  compiling: 'compile.ui.state.compiling',
  writing: 'compile.ui.state.writing',
  done: 'jobs.status.succeeded',
  failed: 'jobs.status.failed',
  cancelled: 'jobs.status.cancelled',
}

const TONE: Partial<Record<CompileJobState, 'success' | 'error'>> = {
  done: 'success',
  failed: 'error',
}

/** The steps that report a fraction: queued has none, and a finished bar would freeze. */
const MEASURED: readonly CompileJobState[] = ['reading', 'uploading', 'compiling', 'writing']
/** The steps counted in files rather than in the compiler's estimate. */
const COUNTED: readonly CompileJobState[] = ['reading', 'uploading', 'writing']

const LOG_INK: Record<CompileLogLine['level'], string> = {
  info: '',
  warning: 'text-warning',
  error: 'text-error',
}

const SECONDS = new Map<string, Intl.NumberFormat>()

/** Seconds in the reader's unit under a minute, `m:ss` above. */
function elapsed(ms: number, language: string): string {
  const seconds = Math.max(0, Math.round(ms / 1000))
  if (seconds >= 60) return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
  return kept(
    SECONDS,
    language,
    () => new Intl.NumberFormat(language, { style: 'unit', unit: 'second', unitDisplay: 'short' }),
  ).format(seconds)
}

/**
 * The one thing a job's state offers, as `ProgressRow` offers its cancel: stop a running job,
 * start a cancelled one again, place a written model. A failure offers its retry under the row,
 * with the compiler's words.
 *
 * « Add to level » with no level open is REFUSED rather than disabled, as `ProgressRow` refuses a
 * cancel: `aria-disabled` keeps the pointer events, so the tooltip still says why.
 */
function CompileWindowRowAction({ job }: { job: CompileJob }) {
  const { t } = useTranslation()
  const hasLevel = useLevelStore(state => state.level !== null)

  if (!isFinal(job))
    return (
      <WindowButton
        variant="secondary"
        size="row"
        {...HINT_BOTTOM(t('compile.ui.cancelHint'))}
        onClick={() => act('compile.cancel', { jobId: job.id })}
      >
        {t('jobs.cancel')}
      </WindowButton>
    )
  if (job.state === 'cancelled')
    return (
      <WindowButton
        variant="secondary"
        size="row"
        {...HINT_BOTTOM(t('compile.ui.retryHint'))}
        onClick={() => act('compile.retry', { jobId: job.id })}
      >
        {t('compile.ui.retry')}
      </WindowButton>
    )
  const manifest = job.manifest
  if (job.state !== 'done' || !manifest) return null
  return (
    <WindowButton
      variant="secondary"
      size="row"
      aria-disabled={!hasLevel || undefined}
      {...HINT_BOTTOM(t(hasLevel ? 'compile.ui.addToLevelHint' : 'compile.ui.addToLevelRefused'))}
      onClick={hasLevel ? () => act('level.addActor', placedModel(manifest)) : undefined}
    >
      {t('compile.ui.addToLevel')}
    </WindowButton>
  )
}

type CompileWindowRowProps = {
  job: CompileJob
  /** The window's clock, for the elapsed time of a running job. */
  now: number
}

/**
 * One compile job, as a line of the window: what goes where, how far, its one state and its one
 * action — the shape of AI Desktop Studio's `CopiesWindowRow`, with `ProgressRow`'s bar.
 */
export function CompileWindowRow({ job, now }: CompileWindowRowProps) {
  const { t, i18n } = useTranslation()
  const bytes = useBytes()
  // A failure opens on its log: what the compiler said is the reason.
  const [open, setOpen] = useState(job.state === 'failed')
  const status = t(STATUS[job.state])
  const counted = COUNTED.includes(job.state) && job.total !== null
  const ratio = counted && job.total ? (job.completed ?? 0) / job.total : job.ratio
  const facts = [
    // The page is where a compile runs unless said otherwise: only the bridge is named.
    job.runner === 'bridge' ? t('compile.ui.onBridge') : null,
    // The compiler's own step name, a word of its protocol: the editor's steps are the state.
    job.state === 'compiling' && job.phase ? t('compile.ui.phase', { phase: job.phase }) : null,
    elapsed((job.finished ?? now) - job.started, i18n.language),
    ...(job.state === 'done'
      ? [
          t('compile.ui.files', { count: job.files }),
          bytes(job.bytes),
          job.triangles === null ? null : t('compile.ui.triangles', { count: job.triangles }),
          job.peakBytes === null ? null : t('compile.ui.peak', { size: bytes(job.peakBytes) }),
        ]
      : []),
  ].filter(fact => fact !== null)

  return (
    <li className={cn(WINDOW_ROW, 'flex-col')}>
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <p
            className="m-0 truncate text-xs"
            dir="ltr"
            {...HINT_BOTTOM(t('compile.ui.rowHint', { source: job.source, target: job.target }))}
          >
            {basename(job.source)} → {job.target}
          </p>
          <p className={cn(WINDOW_CAPTION, 'm-0 truncate')}>{facts.join(' · ')}</p>
        </div>
        {MEASURED.includes(job.state) && (
          <>
            <ProgressBar ratio={ratio} label={status} className="w-24 shrink-0" />
            <span className={cn(WINDOW_CAPTION, 'shrink-0 tabular-nums')}>
              {counted
                ? t('compile.ui.count', { completed: job.completed ?? 0, count: job.total })
                : formatPercent(ratio, i18n.language)}
            </span>
          </>
        )}
        <WindowTag tone={TONE[job.state]}>{status}</WindowTag>
        <CompileWindowRowAction job={job} />
      </div>
      {job.state === 'failed' && job.error && (
        <WindowFailure
          action={{
            label: t('compile.ui.retry'),
            hint: t('compile.ui.retryHint'),
            onClick: () => act('compile.retry', { jobId: job.id }),
          }}
        >
          {job.error}
        </WindowFailure>
      )}
      {job.manifest && (
        <p className={cn(WINDOW_CAPTION, 'm-0 truncate')} dir="ltr">
          {job.manifest}
        </p>
      )}
      {job.log.length > 0 && (
        <div>
          <button
            type="button"
            aria-expanded={open}
            {...HINT_BOTTOM(t(open ? 'compile.ui.logFold' : 'compile.ui.logUnfold'))}
            onClick={() => setOpen(!open)}
            className={cn(
              WINDOW_CAPTION,
              'hover:text-base-content flex cursor-pointer items-center gap-1',
            )}
          >
            <UiIcon path={open ? mdiChevronDown : mdiChevronRight} size={14} />
            {t('compile.ui.log', { count: job.log.length })}
          </button>
          {open && (
            <pre
              className={cn(
                WINDOW_CAPTION,
                'bg-base-100 mt-1 max-h-72 overflow-auto rounded p-3 whitespace-pre-wrap',
              )}
            >
              {job.log.map((line, index) => (
                <span key={index} className={cn('block', LOG_INK[line.level])}>
                  {line.text}
                </span>
              ))}
            </pre>
          )}
        </div>
      )}
    </li>
  )
}
