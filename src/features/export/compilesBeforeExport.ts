import { RefusalForPerson } from '@/core/actions/registry'
import {
  isFinal,
  openProjectJobs,
  useCompileStore,
  type CompileJob,
} from '@/features/compile/compileStore'
import { modelsPrepared, nameSceneModels } from '@/features/compile/prepareModels'
import { i18n } from '@/i18n/i18n'
import { modelFolderOfManifest } from '@/model/compiledModel'
import { writeLog } from '@/stores/editor'
import { projectFs } from '@/stores/project'

/**
 * How a model's latest compile can end short of done: as an agent reads it, as a person's line
 * says it, and the state in their words when the job gave no reason.
 */
type Ending = { said: string; key: string; state: string }

const ENDINGS: Partial<Record<CompileJob['state'], Ending>> = {
  failed: { said: 'failed', key: 'export.compileFailed', state: 'jobs.status.failed' },
  cancelled: {
    said: 'was cancelled',
    key: 'export.compileCancelled',
    state: 'jobs.status.cancelled',
  },
}

/** A model's latest compile, and how it ended short of done. */
type Stopped = { job: CompileJob; ending: Ending }

/** The open project's jobs, the newest first. */
const projectJobs = (): CompileJob[] => openProjectJobs(useCompileStore.getState().jobs)

/** What the jobs compile, as the log and the refusals name it. */
const sourcesOf = (jobs: readonly CompileJob[]): string => jobs.map(job => job.source).join(', ')

/**
 * `build` run just after the model compiles of the open project the game packs, whoever started
 * them — a picture saved into a model, character.save, character.restoreSource, compile.rebuild,
 * the models a scene prepares one after another (`prepareModels`, whose pending starts are waited
 * for first) —, the survey made again until none runs: the game packs the compiled models as they
 * stand, and would hold an old texture or a half-written compile. Said once in the log while it
 * waits. Packed means named by a scene of the project as saved: a model no scene names, or whose
 * source is gone, holds nothing back.
 *
 * A scene's HLOD build is waited for only while it writes its files, a short while — never while it
 * computes, which may take half an hour: the game then takes the scene's last finished HLOD, which
 * the log and the notes say, and the build writes nothing until `build` is over (`holdPacking`,
 * taken with the last look). A model compile waiting its turn behind one that computes, the page
 * compiling one at a time, refuses the export: wait for it, or stop it. So does a model whose
 * latest compile this session failed or was cancelled — before the wait or during it —, named with
 * its reason: the game would ship a model that does not match its source. Answers what `build`
 * built, and what the export's answer takes of the wait: its notes, or nothing.
 */
export async function buildAfterCompiles<T>(
  build: () => Promise<T>,
): Promise<{ built: T; waited: { notes?: string[] } }> {
  await modelsPrepared()
  const { holdPacking, waitForJob } = await import('@/features/compile/jobs')
  const fs = projectFs()
  const packed = new Set([...(await nameSceneModels(fs)).keys()].map(modelFolderOfManifest))
  const isModel = (job: CompileJob): boolean => job.world === undefined
  const waited = (job: CompileJob): boolean =>
    !isFinal(job) && (isModel(job) ? packed.has(job.target) : job.state === 'writing')
  let told = false
  for (let now = projectJobs().filter(waited); now.length > 0; now = projectJobs().filter(waited)) {
    refuseBehindBuild(now)
    if (!told)
      writeLog('info', 'export', i18n.t('export.waitingCompiles', { models: sourcesOf(now) }))
    told = true
    await Promise.all(now.map(job => waitForJob(job.id)))
  }
  // At once with the last look, no await between: a build that would write now waits for `build`.
  const release = holdPacking()
  try {
    const stopped: Stopped[] = []
    const packedModels = projectJobs().filter(job => isModel(job) && packed.has(job.target))
    for (const job of latestOfEachModel(packedModels)) {
      const ending = ENDINGS[job.state]
      if (ending && (await fs.stat(job.source))) stopped.push({ job, ending })
    }
    if (stopped.length > 0) throw stoppedRefusal(stopped)
    const building = projectJobs().filter(job => !isModel(job) && !isFinal(job))
    const notes: string[] = []
    if (building.length > 0) {
      const scenes = sourcesOf(building)
      writeLog('info', 'export', i18n.t('export.hlodBuilding', { scenes }))
      notes.push(
        `The HLOD of ${scenes} is still being built: the game takes each scene's last finished HLOD.`,
      )
    }
    return { built: await build(), waited: notes.length > 0 ? { notes } : {} }
  } finally {
    release()
  }
}

/**
 * Refuses the export when a model compile of `waited` waits its turn behind a scene's build that
 * computes: the page compiles one at a time, and the build may take half an hour.
 */
function refuseBehindBuild(waited: readonly CompileJob[]): void {
  const behind = waited.filter(
    job => job.world === undefined && job.runner === 'page' && job.state === 'queued',
  )
  const computing = projectJobs().find(
    job => job.world !== undefined && (job.state === 'reading' || job.state === 'compiling'),
  )
  if (behind.length === 0 || !computing) return
  const models = sourcesOf(behind)
  throw new RefusalForPerson(
    `Not exported: the compile of ${models} waits its turn behind the HLOD build of ${computing.source} (job ${computing.id}), which may compute for half an hour — the page compiles one at a time. Wait for it (compile.wait ${computing.id}), or stop it (compile.cancel ${computing.id}), then export.`,
    [i18n.t('export.behindHlod', { models, scene: computing.source })],
  )
}

/** Of `jobs`, the newest first, the latest of each model folder. */
function latestOfEachModel(jobs: readonly CompileJob[]): CompileJob[] {
  const latest = new Map<string, CompileJob>()
  for (const job of jobs) if (!latest.has(job.target)) latest.set(job.target, job)
  return [...latest.values()]
}

/**
 * The export refused for models whose latest compile ended short of done, each named: in English
 * for an agent, from its state and the compiler's or the editor's own cause; in their words for a
 * person, the job's reason or else its state.
 */
function stoppedRefusal(stopped: readonly Stopped[]): RefusalForPerson {
  const said = stopped.map(({ job, ending }) => {
    const cause = job.cause ? `: ${job.cause}` : ''
    return `${job.source} (into ${job.target}) ${ending.said}${cause}`
  })
  return new RefusalForPerson(
    `Not exported: the latest compile of ${said.join('; of ')} — the game would ship a model that does not match its source. compile.rebuild it, then export.`,
    stopped.map(({ job, ending }) =>
      i18n.t(ending.key, { model: job.source, reason: job.error || i18n.t(ending.state) }),
    ),
  )
}
