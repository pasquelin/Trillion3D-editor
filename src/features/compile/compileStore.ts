import { useRef } from 'react'
import { create } from 'zustand'
import type { CompileLogLevel } from '@/mcp/protocol'
import type { JsonValue } from '@/model/level'
import { isOpenProject, type ProjectAim } from '@/stores/project'
import type { Runner } from './compileRoute'
import type { WorldExtras } from './worldFile'

/**
 * Model compile jobs of this editor page, and which compile window is open. The jobs live as long
 * as the page: its own compiles stop with it, and the bridge cancels a page's jobs when it goes.
 */

export type CompileJobState =
  'reading' | 'uploading' | 'queued' | 'compiling' | 'writing' | 'done' | 'failed' | 'cancelled'

const FINAL_STATES: ReadonlySet<CompileJobState> = new Set<CompileJobState>([
  'done',
  'failed',
  'cancelled',
])

export type CompileLogLine = { at: number; level: CompileLogLevel; text: string }

export type CompileJob = {
  id: string
  /** The project path of the model's source (`Models/Robot.glb`). */
  source: string
  /** The project folder the compiled model is written to (`Models/Robot`). */
  target: string
  /**
   * The project it was asked in: it reads and writes there alone, while that project is open
   * (`writableWhileOpen`), and its model is that project's, never the one of the same path in
   * another.
   */
  project: ProjectAim
  /** The options it was compiled with: the project's defaults, the model's, then the job's own. */
  options: Record<string, JsonValue>
  /** Add the compiled model to the open level when it is written. */
  place: boolean
  /** Where it runs (`compileRoute.ts`), and where it was asked to: null let the editor choose. */
  runner: Runner
  asked: Runner | null
  /**
   * A scene's build (`startWorldCompile`): the world file it compiles, every model read from its
   * source; none for a model's own compile.
   */
  world?: string
  /** A scene's build: the scene's HLOD settings it was built with, kept beside its world. */
  worldSettings?: string
  /** A scene's build: the glTFs written for its meshes and the project images its graphs read. */
  worldExtras?: WorldExtras
  state: CompileJobState
  /** The compiler's phase (`import`, `primitive`, `textures`…), or the editor's own step. */
  phase: string
  /** The whole job, 0 to 1. */
  ratio: number
  completed: number | null
  total: number | null
  log: CompileLogLine[]
  /** Why it stopped short of done, in the person's words. */
  error: string | null
  /** Failed, why in an agent's words: the compiler's or the editor's English (`finish`). */
  cause?: string
  /**
   * Its compile over, it waits to write its files while an export packs a game (`holdPacking`): a
   * short wait, its computing done.
   */
  waitingToWrite?: boolean
  /** Failed by no fault of its own — its project left, the bridge gone —: a scene's opening tries
   *  it again, where a stop or a compiler's failure stays as it is (`prepareModels`). */
  interrupted?: boolean
  /** A scene's build stopped because its scene, or the folder it writes, was moved or trashed. */
  moved?: boolean
  /** The compiled model's manifest, the `source` of a model actor, once written. */
  manifest: string | null
  files: number
  bytes: number
  triangles: number | null
  /** The compiler's own time, in milliseconds. */
  compileMs: number | null
  /** The most memory a page compile's module held (its events' `peakRssBytes`). */
  peakBytes: number | null
  started: number
  finished: number | null
}

type CompileState = {
  jobs: CompileJob[]
  /** The Compilation window. */
  windowOpen: boolean
  /** The source the Compilation window compiles, and whose model's settings it shows. */
  source: string | null
}

export const useCompileStore = create<CompileState>(() => ({
  jobs: [],
  windowOpen: false,
  source: null,
}))

/** The source the Compilation window shows. */
export function chooseSource(source: string | null): void {
  useCompileStore.setState({ source })
}

const LOG_LIMIT = 300

export const jobById = (id: string): CompileJob | undefined =>
  useCompileStore.getState().jobs.find(job => job.id === id)

export function patchJob(id: string, patch: Partial<CompileJob>): void {
  useCompileStore.setState(state => ({
    jobs: state.jobs.map(job => (job.id === id ? { ...job, ...patch } : job)),
  }))
}

export function logJob(id: string, level: CompileLogLevel, text: string): void {
  useCompileStore.setState(state => ({
    jobs: state.jobs.map(job =>
      job.id === id
        ? { ...job, log: [...job.log.slice(-(LOG_LIMIT - 1)), { at: Date.now(), level, text }] }
        : job,
    ),
  }))
}

/** Whether a job has stopped for good. */
export const isFinal = (job: CompileJob): boolean => FINAL_STATES.has(job.state)

/**
 * The open project's jobs, the only ones the window and `compile.jobs` list: another project's
 * model is not this one's to retry or place. Its jobs, all stopped when it was left, show again
 * once it is open again.
 */
export const openProjectJobs = (jobs: readonly CompileJob[]): CompileJob[] =>
  jobs.filter(job => isOpenProject(job.project))

/**
 * The newest compile among `jobs` in the open project that `test` takes — of a source, of a model
 * folder —, or none: another project's model at the same path is another model. The newest stands
 * first.
 */
export const newestCompileOf = (
  jobs: readonly CompileJob[],
  test: (job: CompileJob) => boolean,
): CompileJob | null =>
  // Found, not filtered: it runs at each progress tick of every job.
  jobs.find(job => test(job) && isOpenProject(job.project)) ?? null

/** The compile still running into the model folder `folder` of the open project among `jobs`. */
const runningIn = (jobs: readonly CompileJob[], folder: string): CompileJob | null =>
  newestCompileOf(jobs, job => job.target === folder && !isFinal(job))

/** The compile still running into the model folder `folder` of the open project, if one is. */
export const runningCompileOf = (folder: string): CompileJob | null =>
  runningIn(useCompileStore.getState().jobs, folder)

/** The same, followed: whether a compile into `folder` runs, what greys its Recompiler. */
export const useCompiling = (folder: string | null): boolean =>
  useCompileStore(state => folder !== null && runningIn(state.jobs, folder) !== null)

/** The same, followed: what a model's tab shows of its compile while it waits on it. */
export const useNewestCompile = (source: string): CompileJob | null =>
  useCompileStore(state => newestCompileOf(state.jobs, job => job.source === source))

/** Forgets the finished jobs of the list (`openProjectJobs`); the running ones stay. */
export function clearFinishedJobs(): void {
  useCompileStore.setState(state => ({
    jobs: state.jobs.filter(job => !isFinal(job) || !isOpenProject(job.project)),
  }))
}

export function showCompileWindow(open = true): void {
  useCompileStore.setState({ windowOpen: open })
}

/**
 * When the model at `manifest` was last compiled here, 0 if not since the page opened: what shows
 * it again. A list of jobs cleared changes nothing.
 */
export function useLastCompile(manifest: string): number {
  const last = useRef(0)
  // The newest job stands first.
  const finished = useCompileStore(
    state =>
      state.jobs.find(job => job.manifest === manifest && job.state === 'done')?.finished ?? 0,
  )
  last.current = Math.max(last.current, finished)
  return last.current
}
