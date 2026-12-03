import { create } from 'zustand'
import { projectPathsWhere } from '@/features/content/fileOps'
import { formatList } from '@/helpers/format'
import { keyedQueue } from '@/helpers/keyedQueue'
import { i18n } from '@/i18n/i18n'
import {
  compiledManifestPath,
  isCompiledManifest,
  isInCompiledCache,
  modelFolderOfManifest,
} from '@/model/compiledModel'
import { isScenePath } from '@/model/project'
import { READ_AT_ONCE } from '@/project/storedPaths'
import { writeLog } from '@/stores/editor'
import { SCENE_DOCUMENT, scenePathOf, useLevelStore } from '@/stores/level'
import {
  aimAtProject,
  isOpenProject,
  onProjectChange,
  projectFs,
  ProjectChanged,
  type ProjectAim,
} from '@/stores/project'
import { startTask } from '@/stores/tasks'
import { inBatches } from '@shared/collections'
import type { TaskWatch } from '@shared/domain/taskProgress'
import { messageOf } from '@shared/guards'
import { eachJsonString } from '@shared/text'
import type { FileSystem } from '@/vfs/types'
import { readDocument } from '@/model/documentNames'
import { compileUnavailable } from './compileAvailability'
import { isFinal, jobById, newestCompileOf, useCompileStore, type CompileJob } from './compileStore'
import { listedOnce, modelSourceIn } from './modelSource'

/**
 * The models a scene names and its project holds no compile of — a project brought in as a zip
 * carries `Models/Lamp.glb`, never the `Models/Lamp/native/…` its scene names —, compiled one after
 * another as one task: the status line's row, the Preparing window, `compile.prepare`. Opening a
 * scene asks for its own (`startModelPreparing`), importing a project for every scene's. Each
 * model shows in the scene as its manifest is written, the last file of its compile.
 */

/** A model to compile: its source, and the folder whose manifest the scenes name. */
type ModelToMake = { source: string; target: string }

/** A compile that could not start or did not finish, and why. */
type Refusal = { source: string; target: string; error: string }

export type PrepareBatch = {
  project: ProjectAim
  /** The task the status line shows, which `task.wait` follows. */
  task: string
  jobs: string[]
  /** Those of `jobs` it started: a stop stops them alone, never a compile asked elsewhere. */
  started: string[]
  /** The manifests named whose model has no source in the project to compile it from. */
  unsourced: string[]
  refused: Refusal[]
  /** Its window is open; hidden, the status line's row still follows it. */
  shown: boolean
}

export const usePreparing = create<{ batch: PrepareBatch | null }>(() => ({ batch: null }))

/**
 * What failed, once by model folder: a refusal, then each job in the order the batch took them —
 * one done or under way since clears the model's failure, a stop leaves it as it was.
 */
function failuresOf(refused: readonly Refusal[], jobs: readonly (CompileJob | undefined)[]) {
  const failed = new Map(refused.map(refusal => [refusal.target, refusal]))
  for (const job of jobs) {
    if (!job) continue
    const { source, target } = job
    if (job.state === 'failed') failed.set(target, { source, target, error: job.error ?? '' })
    else if (job.state !== 'cancelled') failed.delete(target)
  }
  return [...failed.values()]
}

/** How far a batch is among `all` the compile jobs — a job the list forgot had stopped. */
export function batchProgress(batch: PrepareBatch, all: readonly CompileJob[]) {
  const byId = new Map(all.map(job => [job.id, job]))
  const jobs = batch.jobs.map(id => byId.get(id))
  const ended = (job: CompileJob | undefined) => !job || isFinal(job)
  return {
    jobs,
    /** The whole, 0 to 1: a stopped job counts whole. */
    ratio: jobs.length
      ? jobs.reduce((sum, job) => sum + (ended(job) ? 1 : (job?.ratio ?? 0)), 0) / jobs.length
      : 1,
    done: jobs.filter(job => job?.state === 'done').length,
    stopped: jobs.every(ended),
    failed: failuresOf(batch.refused, jobs),
  }
}

/** The batch as the compile jobs stand now. */
const progressNow = (batch: PrepareBatch) => batchProgress(batch, useCompileStore.getState().jobs)

/** Hides the Preparing window, or closes it once its work is over. */
export function hidePreparing(): void {
  const { batch } = usePreparing.getState()
  if (!batch) return
  usePreparing.setState({
    batch: progressNow(batch).stopped ? null : { ...batch, shown: false },
  })
}

/** The compiled models `value` names — a scene, its actors —, counted into `into`. */
export function namedModels(value: unknown, into = new Map<string, number>()): Map<string, number> {
  eachJsonString(value, text => {
    if (isInCompiledCache(text) && isCompiledManifest(text))
      into.set(text, (into.get(text) ?? 0) + 1)
  })
  return into
}

/** The newest compile of the model `target` in the open project: one running is joined, never
 *  started twice; one stopped, or failed in the compiler, is not started again by an opening. */
const newestCompileOfTarget = (target: string): CompileJob | null =>
  newestCompileOf(useCompileStore.getState().jobs, job => job.target === target)

/**
 * What of `named` the project lacks, the most named first so the bulk of a scene shows soonest:
 * the models to compile, and the manifests no compile can make — no source, or a cache other than
 * the one a compile writes.
 */
export async function modelsToMake(
  fs: FileSystem,
  named: ReadonlyMap<string, number>,
): Promise<{ toMake: ModelToMake[]; unsourced: string[] }> {
  // Most models of a scene share one folder: it is listed once.
  const list = listedOnce(fs)
  const ordered = [...named].sort(([, one], [, other]) => other - one).map(([path]) => path)
  const found = await inBatches(ordered, READ_AT_ONCE, async manifest => {
    if (await fs.stat(manifest)) return null
    const target = modelFolderOfManifest(manifest)
    const writes = compiledManifestPath(target) === manifest
    // One compiling already is joined: its source is not looked for again.
    const running = writes && newestCompileOfTarget(target)
    if (running && !isFinal(running)) return { manifest, target, source: running.source }
    return { manifest, target, source: writes ? await modelSourceIn(fs, target, list) : null }
  })
  const toMake: ModelToMake[] = []
  const unsourced: string[] = []
  for (const model of found) {
    if (!model) continue
    if (model.source) toMake.push({ source: model.source, target: model.target })
    else unsourced.push(model.manifest)
  }
  return { toMake, unsourced }
}

/**
 * Counts into `named` what the project's scenes name, as their files hold them — `skip` left out:
 * a preparation counts the open one as it stands, unsaved edits included; an export, as saved.
 */
export async function nameSceneModels(
  fs: FileSystem,
  named = new Map<string, number>(),
  skip: string | null = null,
): Promise<Map<string, number>> {
  const scenes = await projectPathsWhere(fs, path => isScenePath(path) && path !== skip)
  await inBatches(scenes, READ_AT_ONCE, async scene => {
    namedModels(await readDocument(fs, scene).catch(() => null), named)
  })
  return named
}

type Prepared = Pick<PrepareBatch, 'jobs' | 'unsourced' | 'refused'> & {
  /** The task following them, null when nothing was missing. */
  task: string | null
}

/** What a preparation covers, and whether it starts again a model whose compile failed or was
 *  stopped: asked (`compile.prepare`), yes; on a scene's opening, no — a stop stays a stop. */
type PrepareAsk = { scope: 'level' | 'project'; retry: boolean }

async function prepareNow({ scope, retry }: PrepareAsk): Promise<Prepared> {
  const project = aimAtProject()
  const fs = projectFs()
  // The open scene as it stands, unsaved edits included.
  const named = namedModels(useLevelStore.getState().level)
  if (scope === 'project') await nameSceneModels(fs, named, scenePathOf(useLevelStore.getState()))
  const { toMake, unsourced } = await modelsToMake(fs, named)
  if (!isOpenProject(project)) throw new ProjectChanged()
  if (unsourced.length)
    writeLog(
      'warning',
      'compile',
      i18n.t('compile.prepare.unsourcedLog', {
        count: unsourced.length,
        paths: formatList(unsourced, i18n.language, 'conjunction'),
      }),
    )

  const blocked = toMake.length ? compileUnavailable() : null
  if (blocked) {
    // Said once per project and reason, with no window: each scene opening would ask again what
    // cannot be done here.
    const said = `${project.id}:${blocked}`
    if (said !== blockedSaid) writeLog('warning', 'compile', `${toMake.length} × ${blocked}`)
    blockedSaid = said
    const refused = toMake.map(model => ({ ...model, error: blocked }))
    return { task: null, jobs: [], unsourced, refused }
  }
  const jobs: string[] = []
  const started: string[] = []
  const refused: Refusal[] = []
  if (toMake.length) {
    const { startCompile } = await import('./jobs')
    for (const model of toMake) {
      const newest = newestCompileOfTarget(model.target)
      if (newest && !isFinal(newest)) {
        jobs.push(newest.id)
        continue
      }
      const stopped =
        newest?.state === 'cancelled' || (newest?.state === 'failed' && !newest.interrupted)
      if (!retry && stopped) continue
      try {
        const job = await startCompile(model)
        jobs.push(job.id)
        started.push(job.id)
      } catch (error) {
        if (error instanceof ProjectChanged) throw error
        refused.push({ ...model, error: messageOf(error) })
      }
    }
  }
  for (const refusal of refused) writeLog('error', 'compile', `${refusal.source}: ${refusal.error}`)
  const task =
    jobs.length || refused.length ? follow({ project, jobs, started, unsourced, refused }) : null
  return { task, jobs, unsourced, refused }
}

/** The last « cannot compile here » said, by project and reason. */
let blockedSaid = ''

/** One preparation at a time: two openings asking together never start one model twice. */
const queue = keyedQueue()

/** The preparation asked last, settled however it went: those before it settled first. */
let lastPrepared: Promise<unknown> = Promise.resolve()

/**
 * Compiles what the open scene — or every scene of the project (`project`) — names and the project
 * holds no compile of, the compiles already running joined.
 */
export function prepareModels(ask: PrepareAsk): Promise<Prepared> {
  const prepared = queue('prepare', () => prepareNow(ask))
  lastPrepared = prepared.catch(() => undefined)
  return prepared
}

/**
 * Settles once every preparation asked so far has listed its compiles — each waits on the page's
 * checks (`pageBlock`, `webGpuRefusal`) before its job is listed, one model after another: what an
 * export waits for before it reads the list.
 */
export const modelsPrepared = async (): Promise<void> => void (await lastPrepared)

const union = (one: readonly string[], other: readonly string[]) => [...new Set([...one, ...other])]

/** The batch's task: a new one, or the one still running, which takes the new jobs in. */
function follow(found: Omit<PrepareBatch, 'task' | 'shown'>): string {
  const held = usePreparing.getState().batch
  if (held && !progressNow(held).stopped) {
    const jobs = union(held.jobs, found.jobs)
    usePreparing.setState({
      batch: {
        ...held,
        jobs,
        started: union(held.started, found.started),
        unsourced: union(held.unsourced, found.unsourced),
        // Read once by model folder (`batchProgress`): a model refused twice is one failure.
        refused: [...held.refused, ...found.refused],
        // Shown again for news, not for the same compiles found again.
        shown: held.shown || jobs.length > held.jobs.length || found.refused.length > 0,
      },
    })
    return held.task
  }
  let task: string | null = null
  const started = startTask(i18n.t('compile.prepare.task'), watch =>
    untilCompiled(() => task, watch),
  )
  task = started.id
  usePreparing.setState({ batch: { ...found, task, shown: true } })
  return task
}

/** How a preparation ended, what `task.wait` answers. */
type PrepareEnd = {
  compiled: number
  failed: Refusal[]
  cancelled: number
  unsourced: string[]
}

/** Settles once every job of the batch of `task` has stopped, or the batch is gone. */
function untilCompiled(task: () => string | null, watch: TaskWatch): Promise<PrepareEnd | null> {
  return new Promise(resolve => {
    const stops: (() => void)[] = []
    // Before the batch changes: that change would call `check` again.
    const quiet = () => stops.splice(0).forEach(stop => stop())
    const settle = (end: PrepareEnd | null) => {
      quiet()
      resolve(end)
    }
    const check = () => {
      const id = task()
      // Not started yet: the batch is laid right after.
      if (id === null) return
      const { batch } = usePreparing.getState()
      if (batch?.task !== id || !isOpenProject(batch.project)) return settle(null)
      const { jobs, ratio, done, stopped, failed } = progressNow(batch)
      watch.onStep?.(ratio * jobs.length, jobs.length)
      if (!stopped) return
      quiet()
      // Kept open only to say what went wrong.
      const troubled = failed.length > 0 || batch.unsourced.length > 0
      if (!batch.shown || !troubled) usePreparing.setState({ batch: null })
      settle({
        compiled: done,
        failed,
        cancelled: jobs.filter(job => job?.state === 'cancelled').length,
        unsourced: batch.unsourced,
      })
    }
    // Stopped from the status line or the window: the compiles it waits on stop with it.
    const stopAll = () => {
      const batch = usePreparing.getState().batch
      quiet()
      if (!batch || batch.task !== task()) return settle(null)
      usePreparing.setState({ batch: null })
      void import('./jobs').then(({ cancelCompile }) => {
        for (const id of batch.started) {
          const job = jobById(id)
          if (job && !isFinal(job)) cancelCompile(id)
        }
      })
      settle(null)
    }
    watch.signal?.addEventListener('abort', stopAll, { once: true })
    stops.push(
      () => watch.signal?.removeEventListener('abort', stopAll),
      useCompileStore.subscribe(check),
      usePreparing.subscribe(check),
    )
  })
}

/**
 * Prepares the models of each scene as it opens, and forgets a batch of a project left: its jobs
 * stopped with it (`jobs.ts`).
 */
export function startModelPreparing(): () => void {
  // The scene's opening prepared last: coming back to it from a model's tab prepares nothing again.
  let prepared: number | null = null
  const stopLevel = useLevelStore.subscribe(state => {
    if (state.document !== SCENE_DOCUMENT || state.opening === prepared || !state.level) return
    prepared = state.opening
    void prepareModels({ scope: 'level', retry: false }).catch(error => {
      if (!(error instanceof ProjectChanged)) writeLog('error', 'compile', messageOf(error))
    })
  })
  const stopProject = onProjectChange(() => {
    const { batch } = usePreparing.getState()
    if (batch && !isOpenProject(batch.project)) usePreparing.setState({ batch: null })
  })
  return () => {
    stopLevel()
    stopProject()
  }
}
