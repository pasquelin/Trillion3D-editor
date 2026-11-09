import { RefusalForPerson } from '@/core/actions/registry'
import {
  isFinal,
  openProjectJobs,
  useCompileStore,
  type CompileJob,
} from '@/features/compile/compileStore'
import { i18n } from '@/i18n/i18n'
import { writeLog } from '@/stores/editor'

/** How a model's latest compile can end short of done: as an agent reads it, and a person. */
const ENDINGS: Partial<Record<CompileJob['state'], { said: string; key: string }>> = {
  failed: { said: 'failed', key: 'export.compileFailed' },
  cancelled: { said: 'was cancelled', key: 'export.compileCancelled' },
}

/** A model's own compile — not a scene's HLOD build (`world`), which may run half an hour. */
const isModelCompile = (job: CompileJob): boolean => job.world === undefined

/** The open project's jobs, the newest first. */
const projectJobs = (): CompileJob[] => openProjectJobs(useCompileStore.getState().jobs)

/** What the jobs compile, as the log and the refusals name it. */
const sourcesOf = (jobs: readonly CompileJob[]): string => jobs.map(job => job.source).join(', ')

/**
 * Every model compile of the open project, waited for just before a game is built, whoever started
 * it — a picture saved into a model, character.save, character.restoreSource, compile.rebuild, the
 * models a scene prepares one after another (`prepareModels`) —, the survey made again until none
 * runs: the game packs the compiled models as they stand, and would hold an old texture or a
 * half-written compile. Said once in the log while it waits. A scene's HLOD build is not waited
 * for: the game takes the scene's last finished HLOD, which the log says, and the answer's notes.
 * A model whose latest compile this session failed or was cancelled — before the wait or during
 * it — refuses the export, named with its reason: the game would ship a model that does not match
 * its source. A job that leaves the list counts as finished.
 */
export async function compilesBeforeExport(): Promise<string[]> {
  const { JobGone, waitForJob } = await import('@/features/compile/jobs')
  const notes: string[] = []
  const building = projectJobs().filter(job => !isModelCompile(job) && !isFinal(job))
  if (building.length > 0) {
    const scenes = sourcesOf(building)
    writeLog('info', 'export', i18n.t('export.hlodBuilding', { scenes }))
    notes.push(
      `The HLOD of ${scenes} is still being built: the game takes each scene's last finished HLOD.`,
    )
  }
  let told = false
  const running = () => projectJobs().filter(job => isModelCompile(job) && !isFinal(job))
  for (let now = running(); now.length > 0; now = running()) {
    if (!told)
      writeLog('info', 'export', i18n.t('export.waitingCompiles', { models: sourcesOf(now) }))
    told = true
    await Promise.all(
      now.map(job =>
        waitForJob(job.id).catch((error: unknown) => {
          if (error instanceof JobGone) return null
          throw error
        }),
      ),
    )
  }
  const stopped = latestOfEachModel(projectJobs().filter(isModelCompile)).filter(
    job => ENDINGS[job.state] !== undefined,
  )
  if (stopped.length > 0) throw stoppedRefusal(stopped)
  return notes
}

/** Of `jobs`, the newest first, the latest of each model folder. */
function latestOfEachModel(jobs: readonly CompileJob[]): CompileJob[] {
  const latest = new Map<string, CompileJob>()
  for (const job of jobs) if (!latest.has(job.target)) latest.set(job.target, job)
  return [...latest.values()]
}

/** The export refused for models whose latest compile ended short of done: each named, and why. */
function stoppedRefusal(stopped: readonly CompileJob[]): RefusalForPerson {
  const said = stopped.map(job => {
    const reason = job.error ? `: ${job.error}` : ''
    return `${job.source} (into ${job.target}) ${ENDINGS[job.state]?.said ?? job.state}${reason}`
  })
  return new RefusalForPerson(
    `Not exported: the latest compile of ${said.join('; of ')} — the game would ship a model that does not match its source. compile.rebuild it, then export.`,
    stopped.map(job =>
      i18n.t(ENDINGS[job.state]?.key ?? 'export.compileFailed', {
        model: job.source,
        reason: job.error ?? job.state,
      }),
    ),
  )
}
