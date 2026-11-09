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
 * says it, and — for a line that gives a reason — the state in their words when the job gave none.
 */
type Ending = { said: string; key: string; state?: string }

const ENDINGS: Partial<Record<CompileJob['state'], Ending>> = {
  failed: { said: 'failed', key: 'export.compileFailed', state: 'jobs.status.failed' },
  cancelled: { said: 'was cancelled', key: 'export.compileCancelled' },
}

/** A model's latest compile, and how it ended short of done. */
type Stopped = { job: CompileJob; ending: Ending }

/** The open project's jobs, the newest first. */
const projectJobs = (): CompileJob[] => openProjectJobs(useCompileStore.getState().jobs)

/** What the jobs compile, as the log and the refusals name it. */
const sourcesOf = (jobs: readonly CompileJob[]): string => jobs.map(job => job.source).join(', ')

/** A model's own compile — not a scene's HLOD build (`world`), which may run half an hour. */
const isModel = (job: CompileJob): boolean => job.world === undefined

/**
 * A scene's build still computing: neither writing nor waiting to write, its computing done
 * (`waitingToWrite`), which is a short wait.
 */
const computes = (job: CompileJob): boolean =>
  !isModel(job) &&
  (job.state === 'reading' || job.state === 'compiling') &&
  job.waitingToWrite !== true

/**
 * `build` run just after the model compiles of the open project the game packs, whoever started
 * them — a picture saved into a model, character.save, character.restoreSource, compile.rebuild,
 * the models a scene prepares one after another (`prepareModels`, whose pending starts are waited
 * for at each turn, one begun during the wait too) —, the survey made again until none runs: the
 * game packs the compiled models as they stand, and would hold an old texture or a half-written
 * compile. Said once in the log while it waits. Packed means named by a scene of the project as
 * saved: a model no scene names, or whose source is gone, holds nothing back.
 *
 * A scene's HLOD build is waited for only while it writes its files, or waits to, a short while —
 * never while it computes, which may take half an hour: the game then takes the scene's last
 * finished HLOD, which the log and the notes say. A model compile waiting its turn behind one that
 * computes, the page compiling one at a time, refuses the export: wait for it, or stop it. So does
 * a model whose latest compile this session failed or was cancelled — before the wait or during it
 * —, named with its reason: the game would ship a model that does not match its source.
 *
 * Then the packing hold (`holdPacking`), taken with the last look: no compile, packed or not,
 * writes until `build` is over, and the writes already under way end first. Answers what `build`
 * built, and what the export's answer takes of the wait: its notes, or nothing.
 */
export async function buildAfterCompiles<T>(
  build: () => Promise<T>,
): Promise<{ built: T; waited: { notes?: string[] } }> {
  const { holdPacking, waitForJob } = await import('@/features/compile/jobs')
  const fs = projectFs()
  const packed = new Set([...(await nameSceneModels(fs)).keys()].map(modelFolderOfManifest))
  const waited = (job: CompileJob): boolean =>
    !isFinal(job) &&
    (isModel(job) ? packed.has(job.target) : job.state === 'writing' || job.waitingToWrite === true)
  /** Whether each source of a model left short of done is still there, read once. */
  const present = new Map<string, boolean>()
  let told = false
  for (;;) {
    await modelsPrepared()
    const now = projectJobs().filter(waited)
    if (now.length > 0) {
      refuseBehindBuild(now)
      if (!told)
        writeLog('info', 'export', i18n.t('export.waitingCompiles', { models: sourcesOf(now) }))
      told = true
      await Promise.all(now.map(job => waitForJob(job.id)))
      continue
    }
    const ended = endedShort(packed)
    const unread = [...new Set(ended.map(({ job }) => job.source))].filter(
      source => !present.has(source),
    )
    if (unread.length === 0) {
      const stopped = ended.filter(({ job }) => present.get(job.source))
      if (stopped.length > 0) throw stoppedRefusal(stopped)
      break
    }
    // Read together, before the hold; then everything is looked at again.
    const found = await Promise.all(unread.map(source => fs.stat(source)))
    unread.forEach((source, at) => present.set(source, Boolean(found[at])))
  }
  // At once with the last look, no await between: a compile that would write now waits for `build`.
  const release = holdPacking()
  try {
    // What writes already, packed or not, ends before the game is read.
    const writing = projectJobs().filter(job => job.state === 'writing')
    await Promise.all(writing.map(job => waitForJob(job.id)))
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

/** The latest compile of each packed model that ended short of done, with how. */
function endedShort(packed: ReadonlySet<string>): Stopped[] {
  const models = projectJobs().filter(job => isModel(job) && packed.has(job.target))
  return latestOfEachModel(models).flatMap(job => {
    const ending = ENDINGS[job.state]
    return ending ? [{ job, ending }] : []
  })
}

/**
 * Refuses the export when a model compile of `waited` waits its turn behind a scene's build that
 * computes: the page compiles one at a time, and the build may take half an hour.
 */
function refuseBehindBuild(waited: readonly CompileJob[]): void {
  const behind = waited.filter(
    job => isModel(job) && job.runner === 'page' && job.state === 'queued',
  )
  const computing = projectJobs().find(computes)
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
    stopped.map(({ job, ending: { key, state } }) =>
      i18n.t(key, {
        model: job.source,
        ...(state ? { reason: job.error || i18n.t(state) } : {}),
      }),
    ),
  )
}
