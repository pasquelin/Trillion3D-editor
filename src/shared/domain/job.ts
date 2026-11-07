import type { JobFailure } from './failure'

export type JobStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled'

/**
 * What to run. One shape for the two questions asked of it — what would this cost, and run it —
 * so a second runnable thing is a value here rather than a second channel, a second estimator
 * and a second branch in every caller.
 */
export type JobTarget = { id: string }

/** A generation, as the editor sees it, whichever cloud runs it. */
export type Job = {
  id: string
  /** The model of the catalogue this job runs. */
  targetId: string
  label: string
  /**
   * What the person wrote, when the form had a prompt: what its files are named after, as ADS's
   * `authored` names them — a model's output does not always say it back (measured 6 November
   * 2026: Scenario Voxels keeps no `metadata.prompt`).
   */
  prompt?: string
  status: JobStatus
  /** From 0 to 1. */
  progress: number
  createdAt: string
  /** The project its files land in: they are paths of that project. */
  projectPath?: string
  assetIds: string[]
  /** A code, never a message: the panel translates it — see `domain/failure.ts`. */
  error?: JobFailure
  /**
   * What it cost, in the unit `costUnit` names.
   *
   * Read from `creativeUnitsCost` beside a submission, and from `billing.cuCost` on the job
   * itself — which is where a job resumed from a previous session can still find it.
   */
  cost?: number
  /**
   * The unit the figure above is quoted in. ABSENT means Scenario's creative units, which every
   * job carried before a second cloud arrived — and nothing on disk has to be rewritten for it.
   *
   * 🛑 Two clouds, two counters, and nothing is ever added across them: a Tripo credit is not a
   * creative unit and no rate anywhere converts one into the other.
   */
  costUnit?: string
  /**
   * Whether the service running it takes a cancellation at all. Absent means yes, which every
   * job carried before a second cloud arrived.
   *
   * 🛑 A property of the SERVICE, decided where the runners live: read off the target by the
   * window instead, a row would carry a rule of the main process and name a cloud to apply it.
   */
  cancellable?: boolean
  /**
   * The cloud has finished it and its files are being filed in the project: a cancellation comes
   * too late, nothing is left to stop.
   *
   * 🛑 Decided by the job manager, which knows: read off the status by a row instead, a job resumed
   * with its files landed still reads `queued`.
   */
  landing?: boolean
  /** A sentence a runner wants said on the job's own row. */
  note?: JobNote
}

/** What a runner says on a row, as `JobFailure` does: a KEY, never a message. */
export type JobNote = {
  readonly labelKey: string
  /** The holes of the sentence, and their values are KEYS too — the row translates each. */
  readonly params?: Readonly<Record<string, string>>
  /** Absent reads as a plain fact; `warning` is what should stop a spend. */
  readonly tone?: 'warning'
}

/**
 * What a generation would cost, asked before it is run.
 *
 * `null` where the API declines to say. An estimate is a courtesy: a button with no figure on it
 * is a small disappointment, a button that refuses to work because the price would not come is a
 * broken button.
 */
export type CostEstimate = { creativeUnits: number } | null

/**
 * Requests a minute the editor keeps for what the user is waiting on — a catalogue page, a sheet
 * of thumbnails, a cost estimate.
 *
 * Shared because two sides spend from it: the job loop sizes its polls around what is left of
 * it, and the panel paces its estimates to stay inside it. Written down once, or the two drift
 * and the poll loop is the one that pays.
 */
export const INTERACTIVE_REQUESTS_PER_MINUTE = 15

export type JobProgress = Pick<Job, 'id' | 'status' | 'progress'> & {
  assetIds?: string[]
  error?: JobFailure
  cost?: number
  costUnit?: string
  /**
   * 🛑 Here or the panel never gets it: settling emits a progress event and nothing else, the
   * whole-job list being announced only when the LIST gains or loses an entry.
   */
  note?: JobNote
  /** Here for the same reason: it turns true as the files start landing (`Job.landing`). */
  landing?: boolean
}

/** All of them, in the order a job goes through. The jobs panel names each one from a bundle. */
export const JOB_STATUSES: readonly JobStatus[] = [
  'queued',
  'running',
  'succeeded',
  'failed',
  'cancelled',
]

const FINISHED_STATUSES: readonly JobStatus[] = ['succeeded', 'failed', 'cancelled']

export function isFinished(status: JobStatus): boolean {
  return FINISHED_STATUSES.includes(status)
}

/** What the editor is doing right now: the status bar's generations. */
export function runningJobs(jobs: readonly Job[]): Job[] {
  return jobs.filter(job => !isFinished(job.status))
}
