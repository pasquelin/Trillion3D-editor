import type { CompileJob, CompileJobState } from './compileStore'

/** The steps that report a fraction: queued has none, and a finished bar would freeze. */
const MEASURED: readonly CompileJobState[] = ['reading', 'uploading', 'compiling', 'writing']
/** The steps counted in files rather than in the compiler's estimate. */
const COUNTED: readonly CompileJobState[] = ['reading', 'uploading', 'writing']

type StepProgress = {
  /** How far the step has gone, 0 to 1. */
  ratio: number
  /** The files it counts (`completed` of `total`), or none for the compiler's share. */
  count: { completed: number; total: number } | null
}

/**
 * How far a job's current step has gone: its files while it reads, sends or writes them, the
 * compiler's own share of the work while it compiles. None for a step with nothing to measure — a
 * job waiting its turn, or one that has ended. The Compilation window and a model's tab read it
 * alike, so the two never disagree.
 */
export function stepProgress(job: CompileJob): StepProgress | null {
  if (!MEASURED.includes(job.state)) return null
  // Counted only once there is something to count: « 0 of 0 » beside the compiler's share says
  // two things at once.
  const total = job.total ?? 0
  if (!COUNTED.includes(job.state) || total <= 0) return { ratio: job.ratio, count: null }
  // A job may count more files than it said: the bar and the words under it stop at the whole.
  const completed = Math.min(job.completed ?? 0, total)
  return { ratio: completed / total, count: { completed, total } }
}
