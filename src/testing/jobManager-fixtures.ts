import { vi } from 'vitest'
import { isFinished, type Job } from '@shared/domain/job'
import { createJobManager } from '@/services/provider/jobManagerFactory'
import {
  RETAINED_JOBS,
  type AssetCollector,
  type JobAccount,
  type JobManager,
  type JobManagerDeps,
  type JobRunner,
  type RemoteJob,
} from '@/services/provider/jobManagerContract'
import { mergeNotes, type PersistedJob } from '@/services/provider/jobStore'
import { memoryFileSystem } from './memoryFs-fixtures'

/** An account bound to `runner`, landing with `collect`, its inputs sent as they are. */
export const accountOf = (
  runner: JobRunner,
  collect: AssetCollector,
  resolveInputs: JobAccount['resolveInputs'] = async body => body,
): JobAccount => ({ runner, collect, resolveInputs })

/** `account` as the key in force, the one no job of an earlier session finds. */
export const activeOnly = (account: JobAccount): JobManagerDeps['accounts'] => ({
  active: () => ({ id: 'a', account }),
  of: () => null,
})

/**
 * What a manager is built with, `overrides` aside: no key, project `p` open, every line of the
 * index written for what landed, nothing kept.
 */
export const managerDeps = (overrides: Partial<JobManagerDeps> = {}): JobManagerDeps => ({
  accounts: { active: () => null, of: () => null },
  project: () => ({ aim: { id: 'p', storage: 'memory' }, name: 'p', files: memoryFileSystem({}) }),
  index: async (_, landed) => [...landed],
  claim: async () => true,
  release: () => undefined,
  persist: async () => undefined,
  concurrency: 2,
  maxRetries: 0,
  onProgress: () => undefined,
  onListChanged: () => undefined,
  record: () => undefined,
  now: () => '2026-11-06T00:00:00.000Z',
  newId: () => 'job_1',
  sleep: async () => undefined,
  ...overrides,
})

/**
 * The job store in memory, from `initial`: `persist` merges each save as its write does
 * (`mergeNotes`), this tab's or another's; `noted` names the jobs its notes hold.
 */
export function noteStore(initial: readonly PersistedJob[] = []): {
  persist: JobManagerDeps['persist']
  noted: () => string[]
} {
  let notes = initial
  return {
    persist: async (unfinished, handled) => void (notes = mergeNotes(notes, unfinished, handled)),
    noted: () => notes.map(note => note.id),
  }
}

/**
 * A long session's manager: `RETAINED_JOBS` finished jobs and, asked for before them, `queued`,
 * waiting behind a job that runs for good — the oldest job left to finish.
 */
export async function crowdedManager(
  overrides: Partial<JobManagerDeps> = {},
): Promise<{ manager: JobManager; queued: Job }> {
  const running: RemoteJob = { jobId: 'r1', status: 'in-progress', assetIds: [] }
  const runner: JobRunner = {
    submit: async () => running,
    poll: async () => running,
    cancel: async () => undefined,
  }
  let ids = 0
  const manager = createJobManager(
    managerDeps({
      accounts: activeOnly(accountOf(runner, async () => [])),
      concurrency: 1,
      // The one slot, held for good by the first job.
      sleep: () => new Promise(() => undefined),
      newId: () => `job_${(ids += 1)}`,
      ...overrides,
    }),
  )
  manager.submit({ id: 'model_x' }, 'Video', {})
  const queued = manager.submit({ id: 'model_x' }, 'Model X', {})
  // Finished after it: notes whose files landed in an earlier session, which take no slot.
  await manager.resume(
    Array.from({ length: RETAINED_JOBS }, (_, index) => ({
      id: `landed_${index}`,
      remoteId: `remote_${index}`,
      targetId: 'model_x',
      label: 'Model X',
      accountId: 'a',
      projectPath: 'p',
      landed: [{ assetId: `asset_${index}`, path: `Models/${index}.glb` }],
      createdAt: '2026-11-06T00:00:00.000Z',
    })),
  )
  await vi.waitFor(() => {
    const finished = manager.list().filter(job => isFinished(job.status))
    if (finished.length < RETAINED_JOBS) throw new Error('Finished jobs evicted, or still landing')
  })
  return { manager, queued }
}
