import { runQuietly } from '@/core/actions/registry'
import { startTask } from '@/stores/tasks'
import type { TaskWatch } from '@shared/domain/taskProgress'
import { isPlainRecord } from '@shared/guards'
import { isFinal, jobById, useCompileStore } from './compileStore'

/**
 * Every long action a person starts shows how far it is, as a row of the status line named after
 * what they asked — « Séparer un modèle · car-2 », never the compile under it — with its share
 * and its stop.
 */

/** Settles once each job of `ids` has ended, telling `watch` their mean share; a stop cancels them. */
function followJobs(ids: readonly string[], watch: TaskWatch): Promise<null> {
  return new Promise(resolve => {
    let unfollow = () => {}
    const end = () => {
      unfollow()
      resolve(null)
    }
    const check = () => {
      const jobs = ids.map(jobById)
      if (jobs.every(job => !job || isFinal(job))) return end()
      const done = jobs.reduce((sum, job) => sum + (!job || isFinal(job) ? 1 : job.ratio), 0)
      watch.onStep?.(done, ids.length)
    }
    unfollow = useCompileStore.subscribe(check)
    watch.signal?.addEventListener(
      'abort',
      () => {
        for (const jobId of ids) void runQuietly('compile.cancel', { jobId })
        end()
      },
      { once: true },
    )
    check()
  })
}

/** A row of the status line named `label` following the compile jobs `ids` until they end. */
export function followInStatusLine(label: string, ids: readonly string[]): void {
  if (ids.length) startTask(label, watch => followJobs(ids, watch))
}

/** The job ids the compiles an edit started name (`compile.rebuild`'s answers, `jobSummary`). */
const jobIdsOf = (compiles: readonly { job: unknown }[]): string[] =>
  compiles.flatMap(({ job }) => (isPlainRecord(job) && typeof job.id === 'string' ? [job.id] : []))

/**
 * `run` — an action that writes a file, then compiles again what it changed (`compiles`) — as one
 * row of the status line named `label`: there at once, at 0 % while it writes, then its compiles'
 * share until they end, with a stop.
 */
export async function withProgress<T extends { compiles: readonly { job: unknown }[] }>(
  label: string,
  run: () => Promise<T>,
): Promise<T> {
  let hand: (ids: readonly string[]) => void = () => {}
  const handed = new Promise<readonly string[]>(resolve => (hand = resolve))
  startTask(label, watch => handed.then(ids => followJobs(ids, watch)))
  try {
    const result = await run()
    hand(jobIdsOf(result.compiles))
    return result
  } catch (error) {
    hand([])
    throw error
  }
}
