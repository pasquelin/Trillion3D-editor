import { isFinished, type Job, type JobStatus, type JobTarget } from '@shared/domain/job'
import type { JobFailure } from '@shared/domain/failure'
import { defined } from '@shared/guards'
import { byCodeUnit } from '@shared/text'
import { apiFailureOf, landingFailureOf } from './client'
import type { RemoteLanding } from './collector'
import { createRetry } from './retry'
import {
  DEFAULT_POLL_INTERVAL_MS,
  MAX_RESUMES,
  POLL_REQUESTS_PER_MINUTE,
  RETAINED_JOBS,
  SETTLED_FOR_GOOD,
  jobProgressOf,
  jobStatusOf,
  type Entry,
  type JobAccount,
  type JobManager,
  type JobManagerDeps,
  type RemoteJob,
} from './jobManagerContract'
import type { PersistedJob } from './jobStore'
import { ProjectChanged, type ProjectAim } from '@/stores/project'
import type { FileSystem } from '@/vfs/types'
import { entryOf } from './jobManagerEntries'

/** The words a form sent as its prompt: the field is `prompt` (measured on Scenario Voxels and Texture). */
function promptOfBody(body: Record<string, unknown>): string | undefined {
  const prompt = body.prompt
  return typeof prompt === 'string' && prompt.trim() ? prompt : undefined
}

export function createJobManager(options: JobManagerDeps): JobManager {
  const entries = new Map<string, Entry>()
  const queue: string[] = []
  let running = 0
  const pollDelay = (): number =>
    Math.max(DEFAULT_POLL_INTERVAL_MS, Math.ceil((running * 60_000) / POLL_REQUESTS_PER_MINUTE))
  const targetOf = (entry: Entry): JobTarget => ({ id: entry.job.targetId })
  const emit = (entry: Entry): void => {
    const { job } = entry
    options.onProgress({
      id: job.id,
      status: job.status,
      progress: job.progress,
      ...(job.assetIds.length > 0 ? { assetIds: job.assetIds } : {}),
      ...defined({
        error: job.error,
        cost: job.cost,
        costUnit: job.costUnit,
        note: job.note,
        landing: job.landing,
      }),
    })
  }
  const announceList = (): void => options.onListChanged(listed())
  const listed = (): Job[] =>
    [...entries.values()]
      .map(entry => entry.job)
      .sort((left, right) => byCodeUnit(right.createdAt, left.createdAt))
  /** A job's note, or `null` once nothing is left to resume: done, or never sent. */
  const noteOf = (entry: Entry): PersistedJob | null => {
    const { accountId, projectName, remoteId } = entry
    const { projectPath } = entry.job
    if (entry.done || remoteId === null || accountId === null || projectPath === undefined) {
      return null
    }
    return {
      id: entry.job.id,
      remoteId,
      targetId: entry.job.targetId,
      label: entry.job.label,
      ...(entry.job.prompt === undefined ? {} : { prompt: entry.job.prompt }),
      accountId,
      projectPath,
      ...(projectName === null ? {} : { projectName }),
      ...(entry.landed === null ? {} : { landed: [...entry.landed] }),
      createdAt: entry.job.createdAt,
    }
  }
  /**
   * Writes the note of the one job a save is about, or drops it, and no other: written back by
   * another job's save, the note another tab dropped once it landed that job had the next launch
   * download it again.
   */
  const remember = (entry: Entry): Promise<void> => {
    const note = noteOf(entry)
    return options.persist(note ? [note] : [], [entry.job.id])
  }
  /**
   * Drops the oldest finished jobs past `RETAINED_JOBS`, never `settling`, which counts among those
   * kept: evicted, a job cancelled now would answer as it stood before (`job.cancelCloudGeneration`).
   */
  const evictOldFinished = (settling: Entry): void => {
    const finished = [...entries.values()].filter(
      candidate => candidate !== settling && isFinished(candidate.job.status),
    )
    // Floored: a negative end counts from the far end, and evicted most of 101 to 199 jobs.
    const stale = finished.slice(0, Math.max(0, finished.length + 1 - RETAINED_JOBS))

    for (const entry of stale) entries.delete(entry.job.id)
    if (stale.length > 0) announceList()
  }
  const journal = (job: Job, status: JobStatus): void => {
    if (status === 'succeeded') {
      if (job.assetIds.length > 0) {
        options.record({
          level: 'info',
          messageKey: 'activity.generated',
          params: { count: job.assetIds.length },
        })
      }
      return
    }

    options.record({
      level: status === 'failed' ? 'error' : 'info',
      messageKey: status === 'failed' ? 'activity.jobFailed' : 'activity.jobCancelled',
      params: { name: job.label },
    })
  }

  /**
   * This tab stops following the job: another one, or a later launch, may pick it up — once the
   * note it leaves is written (`written`, its last `remember`), or a tab taking it in between would
   * collect it a second time.
   */
  const letGo = (entry: Entry, written: Promise<void> = Promise.resolve()): void => {
    void Promise.all([entry.claimed, written.catch(() => undefined)]).then(
      ([held]) => held && options.release(entry.job.id),
    )
  }
  /** A generation that finished with its own project not open: said now, collected on its return. */
  const journalWaiting = (entry: Entry, projectPath: string): void => {
    options.record({
      level: 'info',
      messageKey: 'activity.jobWaitsForProject',
      params: { label: entry.job.label, project: entry.projectName ?? projectPath },
    })
  }
  const settle = (entry: Entry, status: JobStatus, error?: JobFailure): void => {
    entry.job.status = status
    // A succeeded job is complete by definition, whatever its last poll said.
    if (status === 'succeeded') entry.job.progress = 1
    entry.inputs = null
    entry.account = null
    if (error !== undefined) entry.job.error = error
    emit(entry)
    journal(entry.job, status)
    evictOldFinished(entry)
    // Its note written, or dropped, one last time as it leaves; a job never sent left none.
    letGo(entry, entry.remoteId === null ? undefined : remember(entry))
  }
  /**
   * Asks the cloud, once, to stop a cancelled job, and settles it: its note is dropped on the
   * cloud's yes, or on its answer that it knows no such job. Refused otherwise, the generation may
   * still run, paid for: the next launch resumes it.
   */
  const abandon = async (entry: Entry, bound: JobAccount, remoteId: string): Promise<void> => {
    try {
      await bound.runner.cancel(remoteId, targetOf(entry))
      entry.done = true
    } catch (error) {
      // Kept, the note of a job the cloud does not know had the next launch poll it and report a
      // failure for a job the person cancelled.
      entry.done = SETTLED_FOR_GOOD.has(apiFailureOf(error))
    }
    settle(entry, 'cancelled')
  }
  /**
   * Settles a cancelled job no poll loop follows. One sent is asked of the cloud (`abandon`); one
   * never sent has nothing left to stop; one whose account is gone keeps its note, unasked.
   */
  const stopCancelled = async (entry: Entry): Promise<void> => {
    const { account, remoteId } = entry
    if (account && remoteId) return await abandon(entry, account, remoteId)
    settle(entry, 'cancelled')
  }
  const withRetry = createRetry({ maxRetries: options.maxRetries, sleep: options.sleep })
  /**
   * A generation is asked again only where the API refused it for certain, a 429. A connection
   * lost or a 5xx may come after it accepted the job: sent again, it would be billed twice, and
   * the first one never followed.
   */
  const withSubmitRetry = createRetry({
    maxRetries: options.maxRetries,
    sleep: options.sleep,
    retryable: error => apiFailureOf(error) === 'rate-limited',
  })
  const advance = (entry: Entry, remote: RemoteJob): JobStatus => {
    const status = jobStatusOf(remote.status)
    const progress = jobProgressOf(remote.progress ?? entry.job.progress)

    const priced = remote.cost !== undefined && remote.cost !== entry.job.cost
    if (priced) {
      entry.job.cost = remote.cost
      if (remote.costUnit !== undefined) entry.job.costUnit = remote.costUnit
    }

    if (isFinished(status)) return status

    if (priced || status !== entry.job.status || progress !== entry.job.progress) {
      entry.job.status = status
      entry.job.progress = progress
      emit(entry)
    }

    return status
  }
  const pollUntilFinished = async (
    entry: Entry,
    bound: JobAccount,
    remoteId: string,
    submitted?: RemoteJob,
  ): Promise<{ remote: RemoteJob; status: JobStatus } | null> => {
    let remote = submitted ?? (await withRetry(() => bound.runner.poll(remoteId, targetOf(entry))))
    let status = advance(entry, remote)
    while (!isFinished(status)) {
      await options.sleep(pollDelay())
      if (entry.cancelled) {
        await abandon(entry, bound, remoteId)
        return null
      }
      remote = await withRetry(() => bound.runner.poll(remoteId, targetOf(entry)))
      status = advance(entry, remote)
    }
    return { remote, status }
  }
  const settleRemoteFailure = (
    entry: Entry,
    remote: RemoteJob,
    status: Exclude<JobStatus, 'succeeded'>,
  ): void => {
    entry.done = true
    settle(entry, status, status === 'failed' ? (remote.error ?? 'rejected') : undefined)
  }
  /**
   * Where a finished job's files and their lines go, taken once here and handed down to the collect
   * and the index: its own project, while it is the open one, by its id, as the guard knows it
   * (`writableWhileOpen`). Otherwise `null`, the job gone from the list and let go, its note kept
   * — holding its files once they landed (`landOutputs`) — to land on its project's return.
   */
  const aimOrLeave = (entry: Entry): ProjectAim | null => {
    const open = options.project()
    const { projectPath } = entry.job
    // A job asked for with no project open is never sent (`execute`), and every note names one.
    if (projectPath === undefined) throw new Error('A job followed always names its project')
    if (open !== null && projectPath === open.aim.id) return open.aim
    entries.delete(entry.job.id)
    journalWaiting(entry, projectPath)
    announceList()
    letGo(entry)
    return null
  }
  /**
   * Writes the lines of the index for the files a job landed (`landOutputs`, or a previous
   * session), or leaves it waiting for its project with those files on its note: the next attempt,
   * now or on its return, writes those lines alone — downloaded again, the files would land a second
   * time, as « prompt 2 », beside the first. The lines after their files: the index's write is what
   * wakes a tile saying the project holds the asset (`useHeldAssets`), and a line never names a path
   * no file holds.
   */
  const indexLanded = async (entry: Entry, landed: readonly RemoteLanding[]): Promise<void> => {
    const aim = aimOrLeave(entry)
    if (aim === null) return
    let indexed: readonly RemoteLanding[]
    try {
      indexed = await options.index(aim, landed)
    } catch (error) {
      // Its project closed meanwhile, whatever stopped the lines: they are written on its return.
      if (aimOrLeave(entry) === null) return
      // Closed and opened again meanwhile: written now.
      if (error instanceof ProjectChanged) return await indexLanded(entry, landed)
      // Not done: its note keeps the files, whose lines alone the next launch writes, as for every
      // failure not settled for good — listed here still, the job is one `resume` passes over.
      settle(entry, 'failed', landingFailureOf(error))
      return
    }
    // The files still there alone: another tab may have moved one while its project was closed.
    entry.job.assetIds = indexed.map(({ path }) => path)
    entry.done = true
    settle(entry, 'succeeded')
  }
  /**
   * Lands a finished job's outputs in its own project with `bring`, then their lines of the index
   * (`indexLanded`), or leaves it waiting for that project.
   */
  const landOutputs = async (
    entry: Entry,
    bring: (aim: ProjectAim) => Promise<RemoteLanding[]>,
  ): Promise<void> => {
    const aim = aimOrLeave(entry)
    if (aim === null) return
    // From here its outputs land whatever is pressed: the row stops offering a cancellation.
    entry.job.landing = true
    emit(entry)
    try {
      entry.landed = await bring(aim)
    } catch (error) {
      // Its project closed meanwhile, whatever stopped the collect: nothing of it stays written,
      // and it lands on its return.
      if (aimOrLeave(entry) === null) return
      // Closed and opened again meanwhile: brought now.
      if (error instanceof ProjectChanged) return await landOutputs(entry, bring)
      settle(entry, 'failed', landingFailureOf(error))
      return
    }
    // On its note before their lines, which may wait their turn: a tab closed meanwhile would have
    // the next launch download them again, landed a second time as « prompt 2 ».
    await remember(entry)
    await indexLanded(entry, entry.landed)
  }
  const follow = async (
    entry: Entry,
    bound: JobAccount,
    remoteId: string,
    submitted?: RemoteJob,
  ): Promise<void> => {
    if (entry.cancelled) return await abandon(entry, bound, remoteId)
    const result = await pollUntilFinished(entry, bound, remoteId, submitted)
    if (result === null) return
    const { remote, status } = result
    if (status !== 'succeeded') {
      settleRemoteFailure(entry, remote, status)
      return
    }
    if (remote.note !== undefined) entry.job.note = remote.note
    // A cancel pressed as the last poll went comes too late: its outputs exist, and land.
    await landOutputs(entry, aim => bound.collect(aim, entry.job, remote.assetIds))
  }
  const handleExecutionFailure = async (entry: Entry, error: unknown): Promise<void> => {
    const failure = apiFailureOf(error)
    const forGood = SETTLED_FOR_GOOD.has(failure)
    if (entry.cancelled) {
      // Unknown to the cloud, it has nothing left to stop: asked, the cloud would only say so again
      // (`abandon`).
      if (forGood) {
        entry.done = true
        settle(entry, 'cancelled')
        return
      }
      // Otherwise a sent job is done only on the cloud's answer (`abandon`): dropped, its note left
      // a generation that may still run, paid for and never collected.
      return await stopCancelled(entry)
    }
    const canResume = entry.remoteId !== null && !forGood && entry.resumes < MAX_RESUMES
    if (canResume) {
      entry.resumes += 1
      queue.push(entry.job.id)
      return
    }
    entry.done = forGood
    settle(entry, 'failed', failure)
  }
  const execute = async (entry: Entry): Promise<void> => {
    const { account: bound, remoteId } = entry
    if (!bound) {
      settle(entry, 'failed', 'missing')
      return
    }

    try {
      if (remoteId !== null) return await follow(entry, bound, remoteId)

      const target = targetOf(entry)
      // Unset only for a job asked for with no project open, which `generator.submit` refuses.
      const body = await (entry.inputs ?? Promise.reject(new Error('No project is open')))
      entry.inputs = null
      const submitted = await withSubmitRetry(async () => {
        // Asked before every attempt: a cancel pressed during the upload or a wait is not paid for.
        if (entry.cancelled) throw new Error('cancelled')
        return await bound.runner.submit(target, body)
      })
      entry.remoteId = submitted.jobId
      if (submitted.cost !== undefined) entry.job.cost = submitted.cost
      if (submitted.costUnit !== undefined) entry.job.costUnit = submitted.costUnit

      void remember(entry)

      await follow(entry, bound, submitted.jobId, submitted)
    } catch (error) {
      await handleExecutionFailure(entry, error)
    }
  }
  const canStart = (): boolean => running < options.concurrency
  const executeAndRelease = async (entry: Entry): Promise<void> => {
    try {
      await execute(entry)
    } finally {
      running--
      pump()
    }
  }
  const pump = (): void => {
    while (true) {
      const index = queue.findIndex(id => {
        const entry = entries.get(id)
        return !entry || entry.landed !== null || canStart()
      })
      if (index < 0) return

      const id = queue.splice(index, 1)[0]
      if (id === undefined) return

      const entry = entries.get(id)
      if (!entry) continue

      // Its files landed already (in a previous session): their lines alone are left to write,
      // which asks no account and takes no slot — downloaded again, they would land twice.
      if (entry.landed) {
        void indexLanded(entry, entry.landed)
        continue
      }

      running++
      void executeAndRelease(entry)
    }
  }
  /** Sends a body's project files up now, from the project the job is asked for in. */
  const sentInputs = (
    entry: Entry,
    account: JobAccount,
    body: Record<string, unknown>,
    files: FileSystem,
  ) => {
    const sent = withRetry(async () => {
      // A job cancelled meanwhile sends nothing more: each attempt reads and uploads its files.
      if (entry.cancelled) throw new Error('cancelled')
      return await account.resolveInputs(body, files)
    })
    // Read when the job runs; one cancelled in the queue never reads it.
    sent.catch(() => undefined)
    return sent
  }
  const enqueue = (target: JobTarget, label: string, body: Record<string, unknown>): Job => {
    const active = options.accounts.active(target.id)
    const project = options.project()
    const id = options.newId()
    const prompt = promptOfBody(body)
    const entry = entryOf({
      job: {
        id,
        targetId: target.id,
        label,
        ...(prompt ? { prompt } : {}),
        createdAt: options.now(),
        ...(project ? { projectPath: project.aim.id } : {}),
      },
      account: active?.account ?? null,
      accountId: active?.id ?? null,
      projectName: project?.name ?? null,
      remoteId: null,
      claimed: options.claim(id),
      inputs: null,
      landed: null,
    })
    if (active && project) entry.inputs = sentInputs(entry, active.account, body, project.files)
    entries.set(entry.job.id, entry)
    queue.push(entry.job.id)
    emit(entry)
    announceList()
    pump()

    return entry.job
  }
  /**
   * A queued job is settled now (`stopCancelled`). One being run is only marked: its own loop asks
   * the cloud once — after the poll loop's next sleep (`abandon`), or as its submission or a failure
   * ends — so two requests never overlap, and one the cloud finished first lands, its note kept
   * until then. Its row turns cancelled as that loop settles it, up to a poll delay later.
   */
  async function cancelJob(jobId: string): Promise<void> {
    const entry = entries.get(jobId)
    if (!entry || isFinished(entry.job.status) || entry.cancelled) return
    // Its outputs landing, or landed: the cloud has finished, a cancellation comes too late — the
    // row and the action refuse it by this too.
    if (entry.job.landing) return
    entry.cancelled = true
    const position = queue.indexOf(jobId)
    if (position < 0) return
    queue.splice(position, 1)
    await stopCancelled(entry)
  }

  return {
    submit: enqueue,

    resume: async stored => {
      const fresh = stored.filter(remembered => !entries.has(remembered.id))
      const taken = await Promise.all(
        fresh.map(async remembered => ((await options.claim(remembered.id)) ? remembered : null)),
      )
      let added = false

      for (const remembered of taken) {
        // Taken meanwhile by a resume running beside this one.
        if (remembered === null || entries.has(remembered.id)) continue

        const entry = entryOf({
          job: {
            id: remembered.id,
            targetId: remembered.targetId,
            label: remembered.label,
            ...(remembered.prompt === undefined ? {} : { prompt: remembered.prompt }),
            createdAt: remembered.createdAt,
            projectPath: remembered.projectPath,
          },
          account: options.accounts.of(remembered.accountId),
          accountId: remembered.accountId,
          projectName: remembered.projectName ?? null,
          landed: remembered.landed ?? null,
          remoteId: remembered.remoteId,
          claimed: Promise.resolve(true),
          inputs: null,
        })
        entries.set(entry.job.id, entry)
        queue.push(entry.job.id)
        added = true
      }

      if (added) announceList()

      pump()
    },

    cancel: cancelJob,

    list: listed,
  }
}
