import { mdiAlertCircleOutline } from '@mdi/js'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { act } from '@/core/actions/registry'
import { ModalWindow, type WindowSize } from '@/components/ModalWindow'
import { PropertySection } from '@/components/PropertySection'
import { UiIcon } from '@/components/UiIcon'
import { WindowButton } from '@/components/WindowButton'
import { WindowNote } from '@/components/WindowNote'
import { CLICKABLE } from '@/helpers/appRegion'
import { HINT_BOTTOM } from '@/helpers/tooltip'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'
import { isFinal, openProjectJobs, showCompileWindow, useCompileStore } from './compileStore'
import { BLOCKED } from './compileUi'
import { CompileWindowRow } from './CompileWindowRow'
import { CompileWindowModel } from './CompileWindowModel'
import { CompileWindowStart } from './CompileWindowStart'
import { compileBlock } from './compileAvailability'
import { usePageBlock } from './usePageBlock'

/**
 * AI Desktop Studio's `openJournalWindow`: ADS has no compiler, and the journal is the window it
 * follows long work in — one column, read beside the work it reports on.
 */
const SIZE: WindowSize = { width: 760, height: 720, minWidth: 420, minHeight: 320 }

/** A clock for the elapsed times, ticking only while a job runs. */
function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [active])
  return now
}

/** The Compilation window: follow the open project's jobs, cancel or retry one, start a model
 *  compile. */
export function CompileWindow() {
  const { t } = useTranslation()
  const all = useCompileStore(state => state.jobs)
  // Drawn again when another project opens: the open project's jobs are those listed.
  useProjectStore(state => state.fs)
  const jobs = openProjectJobs(all)
  // The bridge's state re-renders the window when it comes or goes; the reason is read fresh.
  useEditorStore(state => state.bridge)
  const blocked = compileBlock(usePageBlock())
  const now = useNow(jobs.some(job => !isFinal(job)))

  return (
    <ModalWindow
      title={t('compile.ui.title')}
      size={SIZE}
      onClose={() => showCompileWindow(false)}
      headerActions={
        <div style={CLICKABLE} className="ml-auto flex">
          <WindowButton
            variant="secondary"
            disabled={!jobs.some(isFinal)}
            {...HINT_BOTTOM(
              t(
                jobs.some(isFinal)
                  ? 'compile.ui.clearFinishedHint'
                  : 'compile.ui.clearFinishedNone',
              ),
            )}
            onClick={() => act('compile.clearJobs', {})}
          >
            {t('compile.ui.clearFinished')}
          </WindowButton>
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        {blocked && (
          <p className="alert alert-warning alert-soft m-0">
            <UiIcon path={mdiAlertCircleOutline} />
            {t(BLOCKED[blocked])}
          </p>
        )}
        {/* What runs first: a build started from a menu (the scene's HLOD) is followed here, and
            below the start form it went unseen. */}
        <PropertySection
          title={t('compile.ui.jobs')}
          description={t('compile.ui.jobsNote')}
          scId="compile.jobs"
          plate
        >
          {jobs.length === 0 ? (
            <WindowNote>{t('compile.ui.noJobs')}</WindowNote>
          ) : (
            <ul className="m-0 list-none p-0">
              {jobs.map(job => (
                <CompileWindowRow key={job.id} job={job} now={now} />
              ))}
            </ul>
          )}
        </PropertySection>
        <CompileWindowStart blocked={blocked && t(BLOCKED[blocked])} />
        <CompileWindowModel blocked={blocked !== null} />
      </div>
    </ModalWindow>
  )
}
