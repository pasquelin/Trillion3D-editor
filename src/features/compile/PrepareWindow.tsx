import { useTranslation } from 'react-i18next'
import { ProgressBar } from '@/components/ProgressBar'
import { WindowButton } from '@/components/WindowButton'
import { WINDOW_CAPTION, WINDOW_HELP } from '@/components/windowStyles'
import { act } from '@/core/actions/registry'
import { Dialog } from '@/features/shell/Dialog'
import { formatList, formatPercent } from '@/helpers/format'
import { HINT_TOP } from '@/helpers/tooltip'
import { modelNameOf } from '@/model/compiledModel'
import { sourceModelName } from '@/model/project'
import { isFinal, useCompileStore } from './compileStore'
import { batchProgress, hidePreparing, type PrepareBatch } from './prepareModels'

/**
 * The models a scene names being compiled for it (`prepareModels.ts`): how far the whole is, the
 * model now compiling, then what went wrong. Closed, the compiles go on under the status line's
 * row; it closes by itself once everything compiled.
 */
export function PrepareWindow({ batch }: { batch: PrepareBatch }) {
  const { t, i18n } = useTranslation()
  const all = useCompileStore(state => state.jobs)
  const { jobs, ratio, done, stopped, failed } = batchProgress(batch, all)
  const current = jobs.find(job => job && !isFinal(job) && job.state !== 'queued')
  const names = formatList(batch.unsourced.map(modelNameOf), i18n.language, 'conjunction')

  return (
    <Dialog
      title={t('compile.prepare.title')}
      onClose={hidePreparing}
      actions={
        stopped ? (
          <>
            {failed.length > 0 && (
              <WindowButton
                size="dialog"
                variant="secondary"
                {...HINT_TOP(t('compile.prepare.openCompileHint'))}
                onClick={() => {
                  hidePreparing()
                  void act('compile.showWindow', {}, 'ui')
                }}
              >
                {t('compile.prepare.openCompile')}
              </WindowButton>
            )}
            <WindowButton
              size="dialog"
              autoFocus
              {...HINT_TOP(t('compile.prepare.closeHint'))}
              onClick={hidePreparing}
            >
              {t('common.close')}
            </WindowButton>
          </>
        ) : (
          <>
            <WindowButton
              size="dialog"
              variant="secondary"
              {...HINT_TOP(t('compile.prepare.stopHint'))}
              // The status line's Stop: one way to stop a task.
              onClick={() => void act('task.cancelLocalTask', { taskId: batch.task }, 'ui')}
            >
              {t('compile.prepare.stop')}
            </WindowButton>
            <WindowButton
              size="dialog"
              // The way that stops nothing, rather than the one that stops everything.
              autoFocus
              {...HINT_TOP(t('compile.prepare.backgroundHint'))}
              onClick={hidePreparing}
            >
              {t('compile.prepare.background')}
            </WindowButton>
          </>
        )
      }
    >
      <div className="flex flex-col gap-3">
        <p className={WINDOW_HELP}>{t('compile.prepare.intro')}</p>
        <ProgressBar ratio={ratio} label={t('compile.prepare.title')} />
        <div className={`${WINDOW_CAPTION} flex justify-between gap-3`}>
          <span>
            {t(stopped ? 'compile.prepare.finished' : 'compile.prepare.ready', {
              done,
              total: jobs.length,
            })}
          </span>
          <span>{formatPercent(ratio, i18n.language)}</span>
        </div>
        {!stopped && (
          <p className={WINDOW_CAPTION}>
            {current
              ? t('compile.prepare.current', {
                  name: sourceModelName(current.source),
                  percent: formatPercent(current.ratio, i18n.language),
                })
              : t('compile.prepare.waiting')}
          </p>
        )}
        {failed.length > 0 && (
          <div className="flex flex-col gap-1">
            <p className="text-error text-sm">
              {t('compile.prepare.failed', { count: failed.length })}
            </p>
            <ul className={`${WINDOW_CAPTION} max-h-40 overflow-y-auto pr-2`}>
              {failed.map(({ source, target, error }) => (
                <li key={target}>
                  <span className="text-base-content font-medium">{sourceModelName(source)}</span>
                  {` — ${error}`}
                </li>
              ))}
            </ul>
          </div>
        )}
        {batch.unsourced.length > 0 && (
          <p className="text-warning text-sm">
            {t('compile.prepare.unsourced', { count: batch.unsourced.length, names })}
          </p>
        )}
      </div>
    </Dialog>
  )
}
