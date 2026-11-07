import type Scenario from '@scenario-labs/sdk'
import type { JobRunner, RemoteJob } from './jobManagerContract'
import { URGENT_HEADER } from './rateLimiter'

/** What the endpoint hands back, before the editor has narrowed it. */
type RemoteJobPayload = {
  jobId: string
  status: string
  progress?: number
  cost?: number
  /** Declared by `jobs.retrieve` as well as by a submission — see `costOf`. */
  billing?: { cuCost?: number }
  metadata?: { assetIds?: readonly string[] }
}

/** The assets a job leaves behind, deduplicated: a repeat would be fetched and filed twice. */
function outputsOf(payload: RemoteJobPayload): string[] {
  return [...new Set(payload.metadata?.assetIds ?? [])]
}

/**
 * What the job cost, from whichever of the two places the API says it: `creativeUnitsCost` beside
 * a submission, `billing.cuCost` on the job — where a resumed one can still find it.
 */
const costOf = (payload: RemoteJobPayload): number | undefined => {
  const spent = payload.cost ?? payload.billing?.cuCost
  return spent !== undefined && Number.isFinite(spent) ? spent : undefined
}

const normalized = (payload: RemoteJobPayload): RemoteJob => {
  const cost = costOf(payload)
  return {
    jobId: payload.jobId,
    status: payload.status,
    ...(payload.progress === undefined ? {} : { progress: payload.progress }),
    ...(cost === undefined ? {} : { cost }),
    assetIds: outputsOf(payload),
  }
}

/**
 * Binds the job manager's narrow runner to the Scenario SDK. The client is captured, not resolved
 * per call: a job is submitted, polled and cancelled on one account.
 */
export function runnerOf(client: Scenario): JobRunner {
  return {
    submit: async (target, body): Promise<RemoteJob> => {
      const { job, creativeUnitsCost } = await client.generate.runModel(target.id, { body })
      return normalized(creativeUnitsCost === undefined ? job : { ...job, cost: creativeUnitsCost })
    },

    poll: async jobId => normalized((await client.jobs.retrieve(jobId)).job),

    // Ahead of the queue: the one call whose purpose is to stop spending.
    cancel: async jobId => {
      await client.jobs.triggerAction(
        jobId,
        { action: 'cancel' },
        { headers: { [URGENT_HEADER]: '1' } },
      )
    },
  }
}
