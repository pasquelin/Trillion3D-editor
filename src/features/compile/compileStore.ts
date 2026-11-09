import { useRef } from 'react'
import { create } from 'zustand'
import type { CompileLogLevel } from '@/mcp/protocol'
import type { JsonValue } from '@/model/level'
import { isOpenProject, type ProjectAim } from '@/stores/project'
import type { Runner } from './compileRoute'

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
  state: CompileJobState
  /** The compiler's phase (`import`, `primitive`, `textures`…), or the editor's own step. */
  phase: string
  /** The whole job, 0 to 1. */
  ratio: number
  completed: number | null
  total: number | null
  log: CompileLogLine[]
  error: string | null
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
  /** The model folder whose compile settings window is open (`ModelSettingsWindow`). */
  inspecting: string | null
}

export const useCompileStore = create<CompileState>(() => ({
  jobs: [],
  windowOpen: false,
  source: null,
  inspecting: null,
}))

/** The source the Compilation window shows. */
export function chooseSource(source: string | null): void {
  useCompileStore.setState({ source })
}

/** Opens the compile settings window of the model `folder`, or closes it with null. */
export function inspectModel(folder: string | null): void {
  useCompileStore.setState({ inspecting: folder })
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
 * The job once it has stopped for good, however long that takes; undefined once no job has that
 * id (the list cleared).
 */
export const finishedJob = (id: string): Promise<CompileJob | undefined> =>
  new Promise(resolve => {
    const stopped = (): boolean => {
      const job = jobById(id)
      if (job && !isFinal(job)) return false
      resolve(job)
      return true
    }
    if (stopped()) return
    const stop = useCompileStore.subscribe(() => {
      if (stopped()) stop()
    })
  })

/**
 * The open project's jobs, the only ones the window and `compile.jobs` list: another project's
 * model is not this one's to retry or place. Its jobs, all stopped when it was left, show again
 * once it is open again.
 */
export const openProjectJobs = (jobs: readonly CompileJob[]): CompileJob[] =>
  jobs.filter(job => isOpenProject(job.project))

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

/**
 * Told each compile of the open project that has just finished writing its model, once: one seen
 * under way, then done — not one listed done already, nor again on a later change of the list.
 */
export function onModelCompiled(listen: (job: CompileJob) => void): () => void {
  // The jobs seen under way; one that failed is let go of.
  const running = new Set(
    useCompileStore
      .getState()
      .jobs.filter(job => !isFinal(job))
      .map(job => job.id),
  )
  return useCompileStore.subscribe((state, previous) => {
    if (state.jobs === previous.jobs) return
    for (const job of state.jobs) {
      if (!isFinal(job)) running.add(job.id)
      else if (running.delete(job.id) && job.state === 'done' && isOpenProject(job.project))
        listen(job)
    }
  })
}

/**
 * Told the manifest of each model compiled again — after an edit of its source, or asked —, once
 * that compile is done: an actor drawing it loads it again. Not a compile that places a new actor,
 * which loads it.
 */
export const onModelRecompiled = (listen: (manifest: string) => void): (() => void) =>
  onModelCompiled(job => {
    if (job.manifest && !job.place) listen(job.manifest)
  })
