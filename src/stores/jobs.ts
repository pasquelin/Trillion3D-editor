import { create } from 'zustand'
import { defined } from '@shared/guards'
import { type Job, type JobProgress, type JobTarget } from '@shared/domain/job'
import { generation } from '@/services/generation'

type JobsState = {
  jobs: Job[]
  /** Starts following the service; answers the way to stop. */
  connect: () => Promise<() => void>
  /** `label` is the model's name, when the caller already holds it. */
  submit: (target: JobTarget, body: Record<string, unknown>, label?: string) => Promise<Job>
  cancel: (jobId: string) => Promise<void>
  apply: (progress: JobProgress) => void
}

const NO_IDS: readonly string[] = []

/**
 * What the last successful generation of a project produced — the paths it wrote there. Another
 * project's paths name nothing here, or another file.
 */
export function latestGenerationIds(
  state: Pick<JobsState, 'jobs'>,
  projectPath: string | null,
): readonly string[] {
  const finished = state.jobs.find(
    job => job.status === 'succeeded' && job.assetIds.length > 0 && job.projectPath === projectPath,
  )
  return finished?.assetIds ?? NO_IDS
}

/**
 * The generations, as AI Desktop Studio's `stores/jobs.ts` replicates them: the whole list when
 * it gains or loses an entry, progress merged in between.
 */
export const useJobs = create<JobsState>()((set, get) => ({
  jobs: [],

  connect: async () => {
    const stopProgress = generation.provider.onProgress(progress => get().apply(progress))
    // A push may land while the first read is in flight; the push is the newer one.
    let pushed = false
    const stopChanges = generation.provider.onJobsChanged(jobs => {
      pushed = true
      set({ jobs: [...jobs] })
    })
    const jobs = await generation.provider.listJobs()
    if (!pushed) set({ jobs })
    return () => {
      stopProgress()
      stopChanges()
    }
  },

  apply: progress =>
    set(state => ({
      jobs: state.jobs.map(job =>
        job.id === progress.id
          ? {
              ...job,
              status: progress.status,
              progress: progress.progress,
              assetIds: progress.assetIds ?? job.assetIds,
              ...defined({
                error: progress.error,
                cost: progress.cost,
                costUnit: progress.costUnit,
                note: progress.note,
                landing: progress.landing,
              }),
            }
          : job,
      ),
    })),

  submit: async (target, body, label) => {
    const job = await generation.provider.generate(target.id, body, label)
    set(state => ({
      jobs: state.jobs.some(one => one.id === job.id) ? state.jobs : [job, ...state.jobs],
    }))
    return job
  },

  cancel: async jobId => {
    await generation.provider.cancelJob(jobId)
  },
}))
