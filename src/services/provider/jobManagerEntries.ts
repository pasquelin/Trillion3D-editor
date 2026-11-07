import type { Job } from '@shared/domain/job'
import type { RemoteLanding } from './collector'
import type { Entry, JobAccount } from './jobManagerContract'

type EntryOptions = {
  job: Pick<Job, 'id' | 'targetId' | 'label' | 'createdAt' | 'projectPath' | 'prompt'>
  account: JobAccount | null
  accountId: string | null
  projectName: string | null
  remoteId: string | null
  claimed: Promise<boolean>
  inputs: Promise<Record<string, unknown>> | null
  /** Its files, landed in a previous session with their lines of the index not written yet. */
  landed: readonly RemoteLanding[] | null
}

/**
 * A job entering the queue, asked for now or picked up from a previous session — one whose files
 * landed already too late for a cancellation.
 */
export function entryOf({ job, ...rest }: EntryOptions): Entry {
  return {
    ...rest,
    job: {
      ...job,
      status: 'queued',
      progress: 0,
      assetIds: [],
      ...(rest.landed === null ? {} : { landing: true }),
    },
    resumes: 0,
    cancelled: false,
    done: false,
  }
}
