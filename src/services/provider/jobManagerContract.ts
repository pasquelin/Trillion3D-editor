import type { ApiFailure, JobFailure } from '@shared/domain/failure'
import { clamp } from '@shared/numeric'
import {
  INTERACTIVE_REQUESTS_PER_MINUTE,
  type Job,
  type JobNote,
  type JobProgress,
  type JobStatus,
  type JobTarget,
} from '@shared/domain/job'
import type { CurrentProject, ProjectAim } from '@/stores/project'
import type { FileSystem } from '@/vfs/types'
import type { RemoteLanding } from './collector'
import type { PersistedJob } from './jobStore'
import { ORDINARY_REQUESTS_PER_WINDOW } from './rateLimiter'

/**
 * A job as the runner hands it over, reduced to what the studio reads. Whichever endpoint ran
 * it, and however that endpoint reports its outputs — see `outputsOf` in `runner.ts`.
 */
export type RemoteJob = {
  jobId: string
  status: string
  progress?: number
  /** What it has produced so far, as remote asset ids. */
  assetIds: readonly string[]
  /** On a submission, and on a poll too — which is where a resumed job finds its own. */
  cost?: number
  /** What the figure above is quoted in. Absent means Scenario's creative units — see `Job`. */
  costUnit?: string
  /** Why it failed, when the runner can say. */
  error?: JobFailure
  /** A sentence for the job's own row — see `Job.note`, which it is copied onto. */
  note?: JobNote
}

export type JobRunner = {
  submit: (target: JobTarget, body: Record<string, unknown>) => Promise<RemoteJob>
  /**
   * The target rides along, and a runner needing neither may take one argument: a job picked up
   * from a previous session reaches a runner that has never heard of its id.
   */
  poll: (jobId: string, target: JobTarget) => Promise<RemoteJob>
  cancel: (jobId: string, target: JobTarget) => Promise<void>
}

/**
 * Brings a finished job's outputs into the project `aim` names, answering which file holds which of
 * the cloud's assets: the files alone, their lines of the index are the manager's to write
 * (`index`). Separate from the runner because it is not an API call but a disk write — and because
 * a job is not done until it lands.
 */
export type AssetCollector = (
  aim: ProjectAim,
  job: Job,
  remoteAssetIds: readonly string[],
) => Promise<RemoteLanding[]>

/**
 * What a job addresses its account through, captured at submission so that it finishes on the
 * one that launched it. Resolved per call instead, an account switch mid-flight has the next
 * poll ask the new key about the previous account's job id: the API answers 404, no retry can
 * fix a 404, and a ten-minute video generation dies on a switch unrelated to it.
 *
 * `collect` is here for the one dependency of its own that is account-scoped — retrieving the
 * outputs is an API call, and a signed URL fetched under the wrong key answers 404 too.
 */
export type JobAccount = {
  runner: JobRunner
  collect: AssetCollector
  /**
   * The project files a body names, sent up to THIS account and replaced by the ids it keeps them
   * under — bound with the runner, so a key switched while the job waits sends nothing elsewhere.
   */
  resolveInputs: (
    body: Record<string, unknown>,
    files: FileSystem,
  ) => Promise<Record<string, unknown>>
}

/**
 * The account in force, named by its key's fingerprint so a job outliving the session finds its
 * way back to it — even through the key being removed and added again.
 */
type ActiveAccount = { id: string; account: JobAccount }

type JobAccounts = {
  /**
   * The account of the cloud serving this target, `null` when no key is held for it. Read once
   * per job, at submission.
   */
  active: (targetId: string) => ActiveAccount | null
  /** The account a resumed job was submitted on, or `null` if the studio no longer holds it. */
  of: (accountId: string) => JobAccount | null
}

/** A line for the Output Log, as a key and its values: the log translates it. */
type JobReport = {
  level: 'info' | 'error'
  messageKey: string
  params: Record<string, string | number>
}

export type JobManagerDeps = {
  accounts: JobAccounts
  /**
   * The project open now — captured at submission as the one a job's outputs belong in, and asked
   * again when they land, where its aim is what the collect and the index are handed — with its
   * name, for the line saying a result waits for it.
   */
  project: () => CurrentProject | null
  /**
   * Writes the lines of the index for the files a collect landed (`AssetCollector`) in the project
   * `aim` names, for those still there, and answers them: refused (`ProjectChanged`), as the
   * collector's writes are, once that project is no longer the open one.
   */
  index: (aim: ProjectAim, landed: readonly RemoteLanding[]) => Promise<RemoteLanding[]>
  /**
   * Takes the job for this tab alone, `false` when another tab already follows it: two would poll
   * it twice and write its output twice. Held until `release`, once the job is no longer followed.
   */
  claim: (jobId: string) => Promise<boolean>
  release: (jobId: string) => void
  /**
   * Where unfinished jobs are kept so that closing the tab does not abandon them. Each save is one
   * job's: `handled` names it, and `jobs` holds its note, or nothing once it is done or was never
   * sent. The store replaces that job's note alone: another's, which another tab may have dropped
   * since, is never written back.
   */
  persist: (jobs: readonly PersistedJob[], handled: readonly string[]) => Promise<void>
  /** Jobs run at once. */
  concurrency: number
  /** Retries of a refused call. */
  maxRetries: number
  onProgress: (progress: JobProgress) => void
  /** Told when the list gains or loses an entry. */
  onListChanged: (jobs: readonly Job[]) => void
  /** Where a finished generation says what became of it. */
  record: (report: JobReport) => void
  now: () => string
  newId: () => string
  sleep: (ms: number) => Promise<void>
}

export type JobManager = {
  submit: (target: JobTarget, label: string, body: Record<string, unknown>) => Job
  cancel: (jobId: string) => Promise<void>
  list: () => Job[]
  /**
   * Picks up jobs left running by a previous session: polling starts again, and one that
   * finished while the tab was closed is collected into the project it was meant for. A job this
   * manager already holds, or another tab follows, is left alone.
   */
  resume: (jobs: readonly PersistedJob[]) => Promise<void>
}

export const DEFAULT_POLL_INTERVAL_MS = 2000

/**
 * What the poll loop alone may spend.
 *
 * Left at two seconds whatever the load, four concurrent jobs ask for 120 a minute against the
 * hundred the API grants: the limiter then holds every poll, the SDK retries, and a generation
 * that is running and being paid for is reported as a rate-limit failure fifteen seconds in.
 *
 * Derived and not written down: the budget it stays under is three constants of `rateLimiter.ts`
 * away, and stated as prose it would go quietly false the day one of them is tuned — with that
 * same failure as the symptom.
 */
export const POLL_REQUESTS_PER_MINUTE =
  ORDINARY_REQUESTS_PER_WINDOW - INTERACTIVE_REQUESTS_PER_MINUTE

/** Finished jobs kept for the bar's history. Beyond this a long session is just a leak. */
export const RETAINED_JOBS = 200

/**
 * The one answer that settles a job's fate for good: the API says it has no such job.
 *
 * A short list rather than `isRetryable`, which answers a different question — whether asking
 * again might work — and agrees with this one only by coincidence. Keeping the note is the
 * default because the two mistakes do not cost the same: an entry replayed for nothing is
 * noise, an entry dropped is a paid generation abandoned. So `missing` and `invalid-credentials`
 * stay, the user may yet re-add the key and the fingerprint naming the account is the same one;
 * `forbidden` stays, a scope the key lost says nothing about a job that is still running and
 * still billed; and `unexpected` stays, which this `catch` also reaches for anything thrown
 * outside the SDK. `rejected` is not here because it cannot arrive here — the API pronouncing a
 * job failed is `follow`'s business, and it settles `done` itself.
 */
export const SETTLED_FOR_GOOD: ReadonlySet<ApiFailure> = new Set(['not-found'])

/**
 * How many times a job may go back in the queue after losing its connection mid-follow. Past
 * this it is reported failed, and the note left on disk lets the next launch collect its output
 * — the outcome the studio had before, minus the false report on a short outage.
 */
export const MAX_RESUMES = 3

/**
 * The API spells eight states, the studio has five. `warming-up` and `finalizing` are running
 * states, not states of their own; an unknown one is treated as running, so a status Scenario
 * adds keeps the job polling instead of declaring an outcome nobody understood.
 *
 * `succeeded` and `failed` are insurance, not observation: the SDK types spell eight states and
 * the prose guide has been seen using these two instead. They cost two rows and no collision —
 * and without them, the guide being right means a job polls for ever while holding its place in
 * the concurrency count.
 */
const STATUS: Record<string, JobStatus> = {
  pending: 'queued',
  queued: 'queued',
  'warming-up': 'running',
  'in-progress': 'running',
  finalizing: 'running',
  running: 'running',
  success: 'succeeded',
  succeeded: 'succeeded',
  failure: 'failed',
  failed: 'failed',
  canceled: 'cancelled',
  /**
   * 🛑 The three a second cloud spells and Scenario does not — plus its own spelling of
   * cancelled, with two `l`s. Unmapped, each is read as RUNNING and polls for ever while holding
   * its slot: one banned picture would block a lane whose ceiling is one for the whole session.
   */
  cancelled: 'cancelled',
  banned: 'failed',
  expired: 'failed',
}

export function jobStatusOf(remoteStatus: string): JobStatus {
  // Own keys only: a status spelled like an inherited member would otherwise resolve to one.
  return Object.hasOwn(STATUS, remoteStatus) ? (STATUS[remoteStatus] ?? 'running') : 'running'
}

/**
 * A progress reading above this is a percentage, below it a fraction. Not 1: generation
 * overshoots its own scale — `ProgressBar` is clamped because a job reports 1.02 — so dividing
 * from 1 would show the end of a generation as 1 %.
 */
const PERCENTAGE_ABOVE = 2

/**
 * Progress as the fraction `Job.progress` promises, which several surfaces sum.
 *
 * The SDK types say 0–1; the prose guide has been seen saying 0–100, and reading the larger
 * scale costs nothing if the types are right. Anything outside either scale
 * is out of contract and clamped rather than passed on — NaN included, which would otherwise
 * emit on every poll, `NaN !== NaN` defeating the guard that only emits on change.
 */
export function jobProgressOf(reported: number): number {
  if (!Number.isFinite(reported)) return 0

  const fraction = reported > PERCENTAGE_ABOVE ? reported / 100 : reported
  return clamp(fraction, 0, 1)
}

export type Entry = {
  job: Job
  /**
   * How many times the connection has been lost while FOLLOWING this job. Bounded because the
   * queue is not a retry loop: without a ceiling, a network that stays down puts the same job
   * back for ever, and it holds a concurrency slot on every pass.
   */
  resumes: number
  /** Captured when the user asked for it: the credits and the output belong to that account. */
  account: JobAccount | null
  /** Kept beside the account itself, because it is the half that survives the session. */
  accountId: string | null
  /**
   * What the job's project is called. Where it goes is `job.projectPath`, decided when the job was
   * asked for, not when it lands.
   */
  projectName: string | null
  /** Whether this tab took the job (`claim`): only a claim granted is released. */
  claimed: Promise<boolean>
  /**
   * The body with its project files sent up, begun when the job was asked for and read from that
   * project's files: a job waiting in the queue while another project opens still sends its own.
   * `null` once sent, or for a job resumed (it was sent in an earlier session).
   */
  inputs: Promise<Record<string, unknown>> | null
  /**
   * Its files, once they landed, until their lines of the index are written: kept on its note, they
   * are what its project, open again, is given, with no second download.
   */
  landed: readonly RemoteLanding[] | null
  remoteId: string | null
  /**
   * Asked to stop. While the job runs this only marks it: its own loop asks the cloud, once
   * (`abandon`), so two requests never overlap.
   */
  cancelled: boolean
  /**
   * Whether the API has said what became of it, and its outputs are where they belong.
   *
   * The one thing that decides whether the note may be dropped. A job can fail here while it is
   * alive and paid for over there — a poll past its retry budget, a key that was removed, a
   * project folder that refused the download — and forgetting it then is the exact loss this
   * whole mechanism exists to prevent.
   */
  done: boolean
}
